package com.nahdetmisr.repoio.dq;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.ProblemException;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/** The data quality tests, their versions, runs and results in the control plane (V29). */
public class DqTestStore {
  private static final ObjectMapper M = new ObjectMapper();
  private static final int LIST_RUNS = 14, PAGE_RUNS = 30;

  /** One version. status: draft, inReview, approved or superseded; approver null when no approval was needed. */
  public record Version(int version, String nameAr, String nameEn, Map<String, Object> params, BigDecimal threshold, String severity, String reason,
      String status, String author, String approver, String note, int revision, OffsetDateTime updatedAt) {}

  /** One result; passRate null: nothing to check, or an error. */
  public record Result(long run, String kind, OffsetDateTime at, int version, long checked, long failed, BigDecimal passRate, String error) {}

  /** live: the version that runs; open: the one being written or waiting; results: oldest first; running: a run waits or works. */
  public record Test(long id, String domain, String level, String source, String column, String check, boolean paused, boolean running, String createdBy,
      OffsetDateTime createdAt, Version live, Version open, List<Result> results, List<Version> versions) {}

  /** What a person writes, checked. */
  record Content(String nameAr, String nameEn, Map<String, Object> params, BigDecimal threshold, String severity, String reason) {}

  record Target(String domain, String level, String source, String column, String check) {}

  private final Jdbi jdbi;

  public DqTestStore(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  /** Every test with its last results: three reads, whatever the number of tests. */
  public List<Test> all() {
    return jdbi.withHandle(h -> read(h, null, LIST_RUNS));
  }

  /** One test with its versions and more results. */
  public Optional<Test> get(long id) {
    return jdbi.withHandle(h -> read(h, id, PAGE_RUNS)).stream().findFirst();
  }

  private static List<Test> read(Handle h, Long id, int runs) {
    Map<Long, List<Version>> versions = new LinkedHashMap<>();
    h.createQuery("SELECT * FROM dq_test_version WHERE (CAST(:i AS bigint) IS NOT NULL AND test = :i) OR (CAST(:i AS bigint) IS NULL AND status <> 'superseded') "
        + "ORDER BY test, version DESC").bind("i", id).map((rs, c) -> versions.computeIfAbsent(rs.getLong("test"), k -> new ArrayList<>()).add(version(rs))).list();
    Map<Long, List<Result>> results = new LinkedHashMap<>();
    h.createQuery("SELECT * FROM (SELECT r.*, n.kind, row_number() OVER (PARTITION BY r.test ORDER BY r.at DESC) AS k FROM dq_result r JOIN dq_run n ON n.id = r.run "
            + "WHERE CAST(:i AS bigint) IS NULL OR r.test = :i) x WHERE k <= :n ORDER BY test, at").bind("i", id).bind("n", runs)
        .map((rs, c) -> results.computeIfAbsent(rs.getLong("test"), k -> new ArrayList<>()).add(new Result(rs.getLong("run"), rs.getString("kind"),
            rs.getObject("at", OffsetDateTime.class), rs.getInt("version"), rs.getLong("checked"), rs.getLong("failed"), rs.getBigDecimal("pass_rate"),
            rs.getString("error")))).list();
    return h.createQuery("SELECT t.*, EXISTS (SELECT 1 FROM dq_run r WHERE r.status IN ('queued', 'running') AND r.domain = t.domain "
            + "AND t.live_version IS NOT NULL AND NOT t.paused AND (r.tests IS NULL OR t.id = ANY(r.tests))) AS running FROM dq_test t "
            + "WHERE CAST(:i AS bigint) IS NULL OR t.id = :i ORDER BY t.id").bind("i", id)
        .map((rs, c) -> {
          long k = rs.getLong("id");
          int live = rs.getInt("live_version");
          List<Version> v = versions.getOrDefault(k, List.of());
          return new Test(k, rs.getString("domain"), rs.getString("level"), rs.getString("source_system"), rs.getString("column_name"), rs.getString("check_type"),
              rs.getBoolean("paused"), rs.getBoolean("running"), rs.getString("created_by"), rs.getObject("created_at", OffsetDateTime.class),
              v.stream().filter(x -> x.version() == live).findFirst().orElse(null),
              v.stream().filter(x -> "draft".equals(x.status()) || "inReview".equals(x.status())).findFirst().orElse(null),
              results.getOrDefault(k, List.of()), id == null ? null : v);
        }).list();
  }

  /** A new test as a draft, waiting for approval, or live. */
  long create(Target t, Content n, String status, String by) {
    return jdbi.inTransaction(h -> {
      long id = h.createQuery("INSERT INTO dq_test (domain, level, source_system, column_name, check_type, created_by) VALUES (:d, :l, :s, :c, :k, :by) RETURNING id")
          .bind("d", t.domain()).bind("l", t.level()).bind("s", t.source()).bind("c", t.column()).bind("k", t.check()).bind("by", by).mapTo(Long.class).one();
      write(h, id, 1, n, status, by);
      return id;
    });
  }

  /** Changes the open version of its author, or starts the next one from the live version; revision: of the open version loaded, null for none. */
  void save(Test t, Integer revision, Content n, String status, String by) {
    jdbi.useTransaction(h -> {
      Version open = t.open();
      if (open == null ? revision != null : revision == null || revision != open.revision()) {
        throw stale();
      }
      if (open != null && h.createUpdate("DELETE FROM dq_test_version WHERE test = :i AND version = :v AND revision = :r AND status IN ('draft', 'inReview')")
          .bind("i", t.id()).bind("v", open.version()).bind("r", open.revision()).execute() == 0) {
        throw stale();
      }
      int version = open != null ? open.version() : h.createQuery("SELECT coalesce(max(version), 0) + 1 FROM dq_test_version WHERE test = :i").bind("i", t.id()).mapTo(Integer.class).one();
      write(h, t.id(), version, n, status, by);
      h.createUpdate("UPDATE dq_test_version SET revision = :r WHERE test = :i AND version = :v").bind("r", open == null ? 1 : open.revision() + 1)
          .bind("i", t.id()).bind("v", version).execute();
    });
  }

  private static void write(Handle h, long id, int version, Content n, String status, String by) {
    try {
      h.createUpdate("INSERT INTO dq_test_version (test, version, name_ar, name_en, params, threshold, severity, reason, status, author) "
              + "VALUES (:i, :v, :ar, :en, CAST(:p AS jsonb), :th, :s, :r, :st, :by)")
          .bind("i", id).bind("v", version).bind("ar", n.nameAr()).bind("en", n.nameEn()).bind("p", json(n.params())).bind("th", n.threshold())
          .bind("s", n.severity()).bind("r", n.reason()).bind("st", "approved".equals(status) ? "draft" : status).bind("by", by).execute();
    } catch (org.jdbi.v3.core.statement.UnableToExecuteStatementException e) {
      if (e.getCause() instanceof SQLException s && "23505".equals(s.getSQLState())) {
        throw stale();
      }
      throw e;
    }
    if ("approved".equals(status)) {
      live(h, id, version, null);
      audit(h, by, id, "activate", "v" + version + " " + n.nameEn());
    } else {
      audit(h, by, id, "inReview".equals(status) ? "submit" : "save", "v" + version + " " + n.nameEn());
    }
  }

  /** The version runs from now on, and is measured once so the page has a result. */
  private static void live(Handle h, long id, int version, String approver) {
    h.createUpdate("UPDATE dq_test_version SET status = 'superseded' WHERE test = :i AND status = 'approved'").bind("i", id).execute();
    h.createUpdate("UPDATE dq_test_version SET status = 'approved', approver = :a, note = NULL, updated_at = now() WHERE test = :i AND version = :v")
        .bind("a", approver).bind("i", id).bind("v", version).execute();
    h.createUpdate("UPDATE dq_test SET live_version = :v WHERE id = :i").bind("v", version).bind("i", id).execute();
    h.createUpdate("INSERT INTO dq_run (domain, tests, kind) SELECT domain, ARRAY[id], 'activated' FROM dq_test WHERE id = :i AND NOT paused").bind("i", id).execute();
  }

  void decide(Test t, int revision, boolean approve, String note, String by) {
    jdbi.useTransaction(h -> {
      // the row the decision was made on, and still waiting
      if (h.createUpdate("UPDATE dq_test_version SET status = 'draft', note = :n, revision = revision + 1, updated_at = now() "
          + "WHERE test = :i AND version = :v AND revision = :r AND status = 'inReview'").bind("n", note).bind("i", t.id()).bind("v", t.open().version())
          .bind("r", revision).execute() == 0) {
        throw stale();
      }
      if (approve) {
        live(h, t.id(), t.open().version(), by);
      }
      audit(h, by, t.id(), approve ? "approve" : "reject", "v" + t.open().version() + (note == null ? "" : " " + note));
    });
  }

  void pause(long id, boolean paused, String by) {
    jdbi.useTransaction(h -> {
      if (h.createUpdate("UPDATE dq_test SET paused = :p WHERE id = :i AND paused <> :p").bind("p", paused).bind("i", id).execute() == 1) {
        audit(h, by, id, paused ? "pause" : "resume", null);
      }
    });
  }

  /** A test that never ran goes; of a live one, only the version being written. */
  void discard(Test t, String by) {
    jdbi.useTransaction(h -> {
      h.createUpdate("DELETE FROM dq_test_version WHERE test = :i AND status IN ('draft', 'inReview')").bind("i", t.id()).execute();
      h.createUpdate("DELETE FROM dq_test WHERE id = :i AND live_version IS NULL").bind("i", t.id()).execute();
      audit(h, by, t.id(), "delete", t.open() == null ? null : "v" + t.open().version() + " " + t.open().nameEn());
    });
  }

  /** Queues the tests of one domain, unless a run that waits already has them all. */
  void run(String domain, List<Long> ids, String by) {
    jdbi.useTransaction(h -> h.createUpdate("INSERT INTO dq_run (domain, tests, kind, requested_by) SELECT :d, :t, 'manual', :by WHERE NOT EXISTS "
            + "(SELECT 1 FROM dq_run WHERE domain = :d AND status = 'queued' AND (tests IS NULL OR tests @> :t))")
        .bind("d", domain).bindArray("t", Long.class, ids).bind("by", by).execute());
  }

  /** The source keys the last result kept, and when it was. */
  Optional<List<String>> failingKeys(long id) {
    return jdbi.withHandle(h -> h.createQuery("SELECT failing_keys FROM dq_result WHERE test = :i ORDER BY at DESC LIMIT 1").bind("i", id)
        .map((rs, c) -> List.of((String[]) rs.getArray(1).getArray())).findOne());
  }

  boolean sourceField(String domain, String source, String field) {
    return jdbi.withHandle(h -> h.createQuery("SELECT EXISTS (SELECT 1 FROM source_field WHERE domain = :d AND source_system = :s AND (:f = '' OR field = :f))")
        .bind("d", domain).bind("s", source).bind("f", field).mapTo(Boolean.class).one());
  }

  private static void audit(Handle h, String by, long id, String action, String detail) {
    h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'dqtest', :t, :x, :d)")
        .bind("a", by).bind("t", "DQ-" + id).bind("x", action).bind("d", detail).execute();
  }

  private static ProblemException stale() {
    return new ProblemException(412, "stale_version", "Someone else changed this test since you opened it. Reload it.");
  }

  private static Version version(ResultSet rs) throws SQLException {
    try {
      return new Version(rs.getInt("version"), rs.getString("name_ar"), rs.getString("name_en"),
          M.readValue(rs.getString("params"), new TypeReference<LinkedHashMap<String, Object>>() {}), rs.getBigDecimal("threshold"), rs.getString("severity"),
          rs.getString("reason"), rs.getString("status"), rs.getString("author"), rs.getString("approver"), rs.getString("note"), rs.getInt("revision"),
          rs.getObject("updated_at", OffsetDateTime.class));
    } catch (java.io.IOException e) {
      throw new IllegalStateException("the settings of a test are not JSON", e);
    }
  }

  private static String json(Object o) {
    try {
      return M.writeValueAsString(o);
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    }
  }
}
