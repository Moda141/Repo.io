package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;

/**
 * Reads golden records of every domain from Apache Iceberg through Trino (data plane, CLAUDE.md §2). Read-only: only the mastering
 * job writes golden tables (ADR-0020).
 */
public class GoldenStore {
  private static final ObjectMapper M = new ObjectMapper();
  /**
   * Threads for the queries one request runs side by side (performance-baseline, step 3): a screen's page, its total and
   * its filter-card counts are independent reads, so the request waits for the slowest instead of their sum. Bounded, so
   * a burst of requests queues here instead of flooding Trino (REPOIO_TRINO_PARALLEL, default 32).
   */
  private static final java.util.concurrent.ExecutorService POOL = java.util.concurrent.Executors.newFixedThreadPool(
      parallelism(), r -> {
        Thread t = new Thread(r, "repoio-trino");
        t.setDaemon(true);
        return t;
      });
  private final String url;

  public GoldenStore(String url) {
    this.url = url == null ? "" : url;
  }

  public boolean configured() {
    return !url.isBlank();
  }

  private Connection connect() throws SQLException {
    if (!configured()) {
      throw new ProblemException(503, "golden_store_unavailable",
          "Golden records are read from Iceberg through Trino, which is not configured here (REPOIO_TRINO_URL).");
    }
    Properties p = new Properties();
    p.setProperty("user", "repoio-service");
    return DriverManager.getConnection(url, p);
  }

  static int parallelism() {
    try {
      return Math.max(1, Integer.parseInt(System.getenv().getOrDefault("REPOIO_TRINO_PARALLEL", "32").trim()));
    } catch (NumberFormatException e) {
      return 32;
    }
  }

  /** Starts a read-only query on the shared pool; {@link #get} waits for it. Counted to the calling request's Server-Timing. */
  public java.util.concurrent.CompletableFuture<ArrayNode> async(String sql, Object... params) {
    return async(java.util.Set.of("source_keys", "dq_failures"), sql, params);
  }

  public java.util.concurrent.CompletableFuture<ArrayNode> async(java.util.Set<String> json, String sql, Object... params) {
    com.nahdetmisr.repoio.api.Timing t = com.nahdetmisr.repoio.api.Timing.current();
    return java.util.concurrent.CompletableFuture.supplyAsync(
        () -> com.nahdetmisr.repoio.api.Timing.within(t, () -> query(json, sql, params)), POOL);
  }

  /** The result of an async query; its error (e.g. the store did not answer) is thrown as if the query had run here. */
  public static ArrayNode get(java.util.concurrent.CompletableFuture<ArrayNode> f) {
    try {
      return f.join();
    } catch (java.util.concurrent.CompletionException e) {
      if (e.getCause() instanceof RuntimeException r) {
        throw r;
      }
      throw e;
    }
  }

  public ArrayNode query(String sql, Object... params) {
    return query(java.util.Set.of("source_keys", "dq_failures"), sql, params);
  }

  /** Runs a read-only query; the columns named in json hold JSON text (arrays) and come back parsed. */
  public ArrayNode query(java.util.Set<String> json, String sql, Object... params) {
    long t0 = System.nanoTime();
    try {
      return run(json, sql, params);
    } finally {
      com.nahdetmisr.repoio.api.Timing.trino(System.nanoTime() - t0);  // Server-Timing (performance-baseline)
    }
  }

  private ArrayNode run(java.util.Set<String> json, String sql, Object... params) {
    try (Connection c = connect(); PreparedStatement ps = c.prepareStatement(sql)) {
      for (int i = 0; i < params.length; i++) {
        ps.setObject(i + 1, params[i]);
      }
      try (ResultSet rs = ps.executeQuery()) {
        ResultSetMetaData md = rs.getMetaData();
        ArrayNode out = M.createArrayNode();
        while (rs.next()) {
          ObjectNode o = out.addObject();
          for (int i = 1; i <= md.getColumnCount(); i++) {
            String name = md.getColumnLabel(i);
            Object v = rs.getObject(i);
            if (v == null) {
              o.putNull(name);
            } else if (v instanceof Number n) {
              o.put(name, n.doubleValue() % 1 == 0 && !(v instanceof Double) ? n.longValue() : n.doubleValue());
            } else if (json.contains(name)) {
              o.set(name, parse(v.toString()));
            } else {
              o.put(name, v.toString());
            }
          }
        }
        return out;
      }
    } catch (SQLException e) {
      String msg = e.getMessage() == null ? "" : e.getMessage();
      if (msg.contains("does not exist") || msg.contains("not found")) {
        return M.createArrayNode(); // no golden table yet: nothing mastered so far
      }
      throw new ProblemException(503, "golden_store_error", "The golden store did not answer: " + msg);
    }
  }

  private static JsonNode parse(String s) {
    try {
      return M.readTree(s);
    } catch (Exception e) {
      return M.getNodeFactory().textNode(s);
    }
  }

  public static List<Object> params(Object... p) {
    return new ArrayList<>(List.of(p));
  }
}
