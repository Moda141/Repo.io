package com.nahdetmisr.repoio.system;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.RepoioConfiguration.SessionSettings;
import com.nahdetmisr.repoio.api.ProblemException;
import java.util.Optional;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/** The settings an Admin changes in System configuration (openspec/changes/system-settings), one JSON object per section. */
public class SystemSettings {
  private static final ObjectMapper M = new ObjectMapper();
  private static final long CACHE_NANOS = 10_000_000_000L;

  /** Session lifetime: ends after idle minutes without a request, or after absolute hours. */
  public record Session(int idleMinutes, int absoluteHours) {
    Session valid() {
      range("Signed out after minutes without use", idleMinutes, 5, 240);
      range("Signed out after hours", absoluteHours, 1, 24);
      return this;
    }
  }

  /** The nightly copies on the platform's server: made or not, and how many are kept. */
  public record Backup(boolean enabled, int copies) {
    Backup valid() {
      range("Copies kept", copies, 1, 14);
      return this;
    }
  }

  /** Data quality tests: the pass rates asked for, which changes a second Data Steward approves (hold or all), the preview's sample. */
  public record DataQuality(double repositoryThreshold, double sourceThreshold, String approvalFor, int previewSample) {
    DataQuality valid() {
      if (repositoryThreshold < 50 || repositoryThreshold > 100 || sourceThreshold < 50 || sourceThreshold > 100) {
        throw ProblemException.badRequest("out_of_range", "Pass rates: from 50 to 100.");
      }
      range("Records tried", previewSample, 100, 10000);
      if (!"hold".equals(approvalFor) && !"all".equals(approvalFor)) {
        throw ProblemException.badRequest("out_of_range", "Approval: for tests that can hold records, or for every test.");
      }
      return this;
    }
  }

  private static final DataQuality DQ = new DataQuality(99, 95, "hold", 1000);

  private final Jdbi jdbi;
  private final Session deployed;
  private volatile Session session;
  private volatile long readAt;

  public SystemSettings(Jdbi jdbi, SessionSettings deployed) {
    this.jdbi = jdbi;
    this.deployed = new Session(deployed.getIdleMinutes(), deployed.getAbsoluteHours());
  }

  /** Read on every request: kept for ten seconds. */
  public Session session() {
    Session s = session;
    if (s == null || System.nanoTime() - readAt > CACHE_NANOS) {
      s = read("session").map(v -> new Session(v.path("idleMinutes").asInt(deployed.idleMinutes()),
          v.path("absoluteHours").asInt(deployed.absoluteHours()))).orElse(deployed);
      session = s;
      readAt = System.nanoTime();
    }
    return s;
  }

  public Backup backup() {
    return read("backup").map(v -> new Backup(v.path("enabled").asBoolean(true), v.path("copies").asInt(14)))
        .orElse(new Backup(true, 14));
  }

  public DataQuality dataQuality() {
    return read("dataQuality").map(v -> new DataQuality(v.path("repositoryThreshold").asDouble(DQ.repositoryThreshold()),
        v.path("sourceThreshold").asDouble(DQ.sourceThreshold()), v.path("approvalFor").asText(DQ.approvalFor()),
        v.path("previewSample").asInt(DQ.previewSample()))).orElse(DQ);
  }

  public void save(DataQuality q, String by) {
    write("dataQuality", dataQuality(), q.valid(), by);
  }

  public void save(Session s, String by) {
    write("session", session(), s.valid(), by);
    session = null;
  }

  public void save(Backup b, String by) {
    write("backup", backup(), b.valid(), by);
  }

  private void write(String section, Object before, Object after, String by) {
    if (before.equals(after)) {
      return;
    }
    jdbi.useTransaction((Handle h) -> {
      h.createUpdate("INSERT INTO system_setting (section, value, updated_by) VALUES (:s, CAST(:v AS jsonb), :by) "
              + "ON CONFLICT (section) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by")
          .bind("s", section).bind("v", json(after)).bind("by", by).execute();
      h.createUpdate("INSERT INTO config_event (kind, target, action, actor, detail) VALUES ('system', :t, 'update', :by, :d)")
          .bind("t", section).bind("by", by).bind("d", json(before) + " → " + json(after)).execute();
    });
  }

  private Optional<JsonNode> read(String section) {
    return jdbi.withHandle(h -> h.createQuery("SELECT value::text FROM system_setting WHERE section = :s")
        .bind("s", section).mapTo(String.class).findOne()).map(t -> {
          try {
            return M.readTree(t);
          } catch (java.io.IOException e) {
            throw new IllegalStateException("setting " + section + " is not JSON", e);
          }
        });
  }

  private static String json(Object o) {
    try {
      return M.writeValueAsString(o);
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    }
  }

  static void range(String what, int v, int min, int max) {
    if (v < min || v > max) {
      throw ProblemException.badRequest("out_of_range", what + ": from " + min + " to " + max + ".");
    }
  }
}
