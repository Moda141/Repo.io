package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.node.ArrayNode;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Answers of lake reads kept until a table they read changes (openspec/changes/lake-read-cache). An Iceberg table only
 * changes by a new snapshot, so an answer is kept under its query, its parameters and the current snapshot of every
 * table it reads: a new commit gives new keys, and the old answers age out of the LRU. Nothing here guesses a lifetime
 * for the data; only the snapshot lookup itself is reused for a short time (versionTtlMs, default 1 s), so an answer can
 * be at most that much older than the latest commit.
 *
 * <p>Only plain SELECTs of lake tables are kept: never a query that depends on the clock (current_date, now(), …) or a
 * catalog or metadata read (information_schema, a $ table), since a schema change makes no new snapshot. Answers are
 * kept before masking: the resources mask per caller after the read, as without the cache. Bounded by the rows kept;
 * 0 rows turns it off.
 */
final class LakeCache {
  /** The lake namespaces the service reads: raw, staged, matched, golden, quarantine (CLAUDE.md §2). */
  private static final Pattern TABLE = Pattern.compile("\\b(raw|staged|matched|golden|quarantine)\\.(\\w+)\\b");
  private static final Pattern CLOCK = Pattern.compile(
      "(?i)\\b(current_date|current_time|current_timestamp|localtime|localtimestamp|now\\s*\\(|random\\s*\\(|rand\\s*\\(|uuid\\s*\\()");

  private final int maxRows;
  private final long versionTtlNanos;
  private final LinkedHashMap<String, ArrayNode> answers = new LinkedHashMap<>(256, 0.75f, true);
  private long rows;
  private final ConcurrentHashMap<String, Version> versions = new ConcurrentHashMap<>();

  private record Version(CompletableFuture<String> snapshot, long at) {
  }

  /** maxRows bounds the rows of all kept answers together (an answer counts at least one); 0 turns the cache off. */
  LakeCache(int maxRows, long versionTtlMs) {
    this.maxRows = Math.max(0, maxRows);
    this.versionTtlNanos = Math.max(0, versionTtlMs) * 1_000_000L;
  }

  boolean enabled() {
    return maxRows > 0;
  }

  private static int weight(ArrayNode a) {
    return Math.max(1, a.size());
  }

  /** The lake tables a query reads (namespace.table), or none when it must not be kept (clock, no lake table). */
  static Set<String> tables(String sql) {
    Set<String> out = new TreeSet<>();
    String head = sql.stripLeading().toUpperCase(java.util.Locale.ROOT);
    // only plain reads of lake tables: not catalog or metadata reads (a schema change makes no snapshot), not the clock
    if (!(head.startsWith("SELECT") || head.startsWith("WITH")) || sql.contains("$") || sql.contains("information_schema")
        || CLOCK.matcher(sql).find()) {
      return out;
    }
    Matcher m = TABLE.matcher(sql);
    while (m.find()) {
      out.add(m.group(1) + "." + m.group(2));
    }
    return out;
  }

  /**
   * The current snapshot of each table. The tables not looked up within the TTL are looked up together by lookup (one
   * read); a request that needs a table another request is looking up waits for that answer. Null when a lookup failed:
   * the caller then reads without the cache.
   */
  Map<String, String> snapshots(Set<String> tables, Function<Set<String>, Map<String, String>> lookup) {
    long now = System.nanoTime();
    Map<String, Version> use = new TreeMap<>();
    Map<String, Version> mine = new TreeMap<>();
    for (String t : tables) {
      Version v = versions.get(t);
      if (v == null || now - v.at() > versionTtlNanos || v.snapshot().isCompletedExceptionally()) {
        Version fresh = new Version(new CompletableFuture<>(), now);
        boolean won = v == null ? versions.putIfAbsent(t, fresh) == null : versions.replace(t, v, fresh);
        if (won) {
          mine.put(t, fresh);
          v = fresh;
        } else {
          v = versions.get(t);  // another request is looking it up now (or just did): wait for its answer
        }
      }
      use.put(t, v);
    }
    if (!mine.isEmpty()) {
      try {
        Map<String, String> got = lookup.apply(mine.keySet());
        mine.forEach((t, v) -> {
          String snap = got.get(t);
          if (snap == null) {
            v.snapshot().completeExceptionally(new IllegalStateException("no snapshot answer for " + t));
          } else {
            v.snapshot().complete(snap);
          }
        });
      } catch (RuntimeException e) {
        mine.values().forEach(v -> v.snapshot().completeExceptionally(e));
      }
    }
    Map<String, String> out = new TreeMap<>();
    try {
      use.forEach((t, v) -> out.put(t, v.snapshot().join()));
    } catch (RuntimeException e) {
      return null;
    }
    return out;
  }

  static String key(Set<String> json, String sql, Object[] params, Map<String, String> snapshots) {
    StringBuilder b = new StringBuilder(sql).append('\u0000').append(new TreeSet<>(json)).append('\u0000');
    for (Object p : params) {
      b.append(p == null ? "null" : p.getClass().getSimpleName() + ":" + (p.getClass().isArray() ? Arrays.deepToString(new Object[] {p}) : p))
          .append('\u0001');
    }
    return b.append('\u0000').append(snapshots).toString();
  }

  /** A copy of the kept answer, or null. */
  ArrayNode get(String key) {
    synchronized (answers) {
      ArrayNode a = answers.get(key);
      return a == null ? null : a.deepCopy();
    }
  }

  /** Keeps a copy, dropping the least recently used answers past the row bound; an answer larger than it is not kept. */
  void put(String key, ArrayNode answer) {
    if (weight(answer) > maxRows) {
      return;
    }
    synchronized (answers) {
      ArrayNode old = answers.put(key, answer.deepCopy());
      rows += weight(answer) - (old == null ? 0 : weight(old));
      var it = answers.entrySet().iterator();
      while (rows > maxRows && it.hasNext()) {
        rows -= weight(it.next().getValue());
        it.remove();
      }
    }
  }

  int size() {
    synchronized (answers) {
      return answers.size();
    }
  }
}
