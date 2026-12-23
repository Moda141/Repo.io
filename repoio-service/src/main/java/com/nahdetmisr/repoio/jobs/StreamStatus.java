package com.nahdetmisr.repoio.jobs;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.jdbi.v3.core.Jdbi;

/** What the mastering job reported about its queries (stream_status, stream_waiting). */
public class StreamStatus {
  /** The job reports every 20 seconds; four missed reports and the stream is taken as stopped. */
  static final Duration SILENT = Duration.ofSeconds(90);

  /** part: ingest (standardise, data quality) or master (match, survivorship); state: running, stopped or failed. */
  public record Part(String part, String state, boolean busy, String startedAt, String reportedAt, String batchAt, Long records, Double rate,
      String lookedAt, long waiting, String error, String errorAt) {}

  public record Waiting(String at, long records) {}

  private final Jdbi jdbi;

  public StreamStatus(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  /** Failed: the job ended on an error and has not reported since. */
  static String state(Instant beat, Instant error, Instant now) {
    if (error != null && !error.isBefore(beat)) {
      return "failed";
    }
    return Duration.between(beat, now).compareTo(SILENT) > 0 ? "stopped" : "running";
  }

  Map<String, List<Part>> byDomain() {
    Map<String, List<Part>> out = new TreeMap<>();
    jdbi.useHandle(h -> h.createQuery("SELECT *, now() AS now FROM stream_status ORDER BY domain, part").map((rs, ctx) -> {
      Instant beat = rs.getTimestamp("beat_at").toInstant();
      Timestamp error = rs.getTimestamp("error_at");
      String state = state(beat, error == null ? null : error.toInstant(), rs.getTimestamp("now").toInstant());
      out.computeIfAbsent(rs.getString("domain"), d -> new ArrayList<>()).add(new Part(rs.getString("part"), state,
          "running".equals(state) && rs.getBoolean("busy"), at(rs, "started_at"), beat.toString(), at(rs, "batch_at"),
          rs.getObject("records", Long.class), rs.getObject("rate", Double.class), at(rs, "looked_at"), rs.getLong("waiting"),
          rs.getString("error"), at(rs, "error_at")));
      return 1;
    }).list());
    return out;
  }

  /** The most records waiting in each 5 minutes of the last hour. */
  Map<String, List<Waiting>> lastHour() {
    Map<String, List<Waiting>> out = new TreeMap<>();
    jdbi.useHandle(h -> h.createQuery("SELECT domain, at, waiting FROM stream_waiting WHERE at > now() - interval '1 hour' ORDER BY at")
        .map((rs, ctx) -> out.computeIfAbsent(rs.getString(1), d -> new ArrayList<>()).add(new Waiting(at(rs, "at"), rs.getLong(3)))).list());
    return out;
  }

  private static String at(ResultSet rs, String column) throws SQLException {
    Timestamp t = rs.getTimestamp(column);
    return t == null ? null : t.toInstant().toString();
  }
}
