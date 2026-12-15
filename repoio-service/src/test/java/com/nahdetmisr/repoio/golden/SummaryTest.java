package com.nahdetmisr.repoio.golden;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

/** The domain summary as the service reads it (openspec/changes/console-read-path §3). */
class SummaryTest {
  static final ObjectMapper M = new ObjectMapper();

  static ObjectNode row(String kind, String k, long n, Double v, String at) {
    ObjectNode r = M.createObjectNode().put("kind", kind).put("k", k).put("n", n).put("built", "2026-12-15 15:00:00.000000");
    if (v == null) {
      r.putNull("v");
    } else {
      r.put("v", v);
    }
    if (at == null) {
      r.putNull("at");
    } else {
      r.put("at", at);
    }
    return r;
  }

  @Test
  void readsTheCountsAndTheNewestCutoff() {
    ArrayNode rows = M.createArrayNode();
    rows.add(row("total", "", 880, null, null));
    rows.add(row("status", "Active", 870, null, null));
    rows.add(row("quality", "high", 600, null, null));
    rows.add(row("source", "c4c", 850, null, null));
    rows.add(row("stats", "", 880, 91.5, "2026-12-15 14:00:00.000000"));
    rows.add(row("openPairs", "", 7, null, null));
    rows.add(row("newest", "C2", 2, null, "2026-12-15 13:00:00.000000"));
    rows.add(row("newest", "C1", 1, null, "2026-12-15 14:00:00.000000"));
    Summary s = Summary.of(rows);
    assertThat(s.total).isEqualTo(880);
    assertThat(s.status("Active")).isEqualTo(870);
    assertThat(s.status("Absent")).isZero();
    assertThat(s.quality).containsEntry("high", 600L);
    assertThat(s.source).containsEntry("c4c", 850L);
    assertThat(s.avgQuality).isEqualTo(91.5);
    assertThat(s.lastChange).isEqualTo("2026-12-15 14:00:00.000000");
    assertThat(s.openPairs).isEqualTo(7);
    assertThat(s.builtAt).isEqualTo("2026-12-15 15:00:00.000000");
    // the cutoff is the change time of the last listed record, whatever order the rows come in
    assertThat(s.newest).isEqualTo(2);
    assertThat(s.cutoff).isEqualTo("2026-12-15 13:00:00.000000");
    assertThat(s.covers(0, 2)).isTrue();
    assertThat(s.covers(1, 2)).isFalse();  // past the newest it lists: the table is read
  }

  @Test
  void allRecordsListedCoverEveryPage() {
    ArrayNode rows = M.createArrayNode();
    rows.add(row("total", "", 1, null, null));
    rows.add(row("newest", "C1", 1, null, "2026-12-15 14:00:00.000000"));
    assertThat(Summary.of(rows).covers(0, 50)).isTrue();
  }

  @Test
  void noSummaryOrARecordWithoutAChangeTimeReadsTheTable() {
    assertThat(Summary.of(M.createArrayNode())).isNull();
    ArrayNode rows = M.createArrayNode();
    rows.add(row("total", "", 2, null, null));
    rows.add(row("newest", "C1", 1, null, "2026-12-15 14:00:00.000000"));
    rows.add(row("newest", "C2", 2, null, null));
    assertThat(Summary.of(rows).covers(0, 50)).isFalse();
  }
}
