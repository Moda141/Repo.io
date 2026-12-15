package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * A domain's summary, golden.&lt;d&gt;_summary, rebuilt by the stream whenever a table it counts changes
 * (openspec/changes/console-read-path §3): the golden records list without filters and the statistics read it instead of
 * every record. Counts only, never attribute values.
 */
final class Summary {
  long total;
  final Map<String, Long> status = new LinkedHashMap<>();
  final Map<String, Long> quality = new LinkedHashMap<>();
  final Map<String, Long> source = new LinkedHashMap<>();
  Double avgQuality;
  String lastChange;
  long raw;
  long quarantined;
  long pairs;
  long openPairs;
  /** How many of the newest records it lists, and the change time of the last of them (null: one has no change time). */
  long newest;
  String cutoff;
  boolean cutoffKnown = true;
  String builtAt;

  /** The summary from its rows, or null when the stream has not built it yet (no total row). */
  static Summary of(ArrayNode rows) {
    Summary s = new Summary();
    boolean any = false;
    long last = 0;
    for (JsonNode r : rows) {
      String kind = r.path("kind").asText();
      String k = r.path("k").asText("");
      long n = r.path("n").asLong(0);
      if (s.builtAt == null && r.hasNonNull("built")) {
        s.builtAt = r.path("built").asText();
      }
      switch (kind) {
        case "total" -> { s.total = n; any = true; }
        case "status" -> s.status.put(k, n);
        case "quality" -> s.quality.put(k, n);
        case "source" -> s.source.put(k, n);
        case "stats" -> {
          s.avgQuality = r.hasNonNull("v") ? r.path("v").asDouble() : null;
          s.lastChange = r.hasNonNull("at") ? r.path("at").asText() : null;
        }
        case "raw" -> s.raw = n;
        case "quarantined" -> s.quarantined = n;
        case "pairs" -> s.pairs = n;
        case "openPairs" -> s.openPairs = n;
        case "newest" -> {
          s.newest++;
          if (!r.hasNonNull("at")) {
            s.cutoffKnown = false;
          } else if (n >= last) {
            last = n;
            s.cutoff = r.path("at").asText();
          }
        }
        default -> { }
      }
    }
    return any ? s : null;
  }

  long status(String name) {
    return status.getOrDefault(name, 0L);
  }

  /**
   * Whether a page of the list without filters lies within the newest records it lists: then every record on it
   * changed at or after the cutoff, since a later change only moves a record up.
   */
  boolean covers(int offset, int limit) {
    return cutoffKnown && cutoff != null && (offset + limit <= newest || newest >= total);
  }
}
