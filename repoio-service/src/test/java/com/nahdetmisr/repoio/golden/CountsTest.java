package com.nahdetmisr.repoio.golden;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.List;
import org.junit.jupiter.api.Test;

/** A screen's totals and cards from one read (performance-baseline, step 3). */
class CountsTest {
  private static final ObjectMapper M = new ObjectMapper();

  private static Counts pairs() {
    Counts c = new Counts("matched.customer_pairs", " WHERE status = ?", List.of("open"));
    c.flag("band", "b IN (?)", "hi");
    c.flag("src", "src IN (?)", "a");
    c.count("total", List.of("band", "src"));
    c.card("byBand", "b", List.of(), List.of("src"), 3);
    c.card("bySrc", "src", List.of(), List.of("band"), 1);
    return c;
  }

  @Test
  void oneReadWithAFlagPerFilterAndAGroupingSetPerCard() {
    StringBuilder q = new StringBuilder();
    Object[] p = pairs().sql(q);
    assertThat(q.toString())
        .contains("coalesce((b IN (?)), false) AS f0", "coalesce((src IN (?)), false) AS f1", "FROM matched.customer_pairs WHERE status = ?")
        .contains("count_if(f0 AND f1) AS n0", "count_if(f1) AS n1", "count_if(f0) AS n2")
        .contains("GROUP BY GROUPING SETS ((), (k0), (k1))", "grouping(k0, k1) AS gs", "WHERE gs = 3 OR (rk > 0 AND rn <= 3)")
        .contains("CASE gs WHEN 1 THEN n1 WHEN 2 THEN n2 ELSE 1 END");
    assertThat(p).containsExactly("hi", "a", "open");  // keys, then flags, then the common WHERE, in the SQL's order
    assertThat(LakeCache.tables(q.toString())).containsExactly("matched.customer_pairs");  // the read stays cacheable
  }

  @Test
  void splitsTheAnswerPerCountLargestFirstWithinTheLimitAndWithoutEmptyKeys() {
    ArrayNode rows = M.createArrayNode();
    row(rows, 3, null, null, 1, 2, 2);
    row(rows, 1, "lo", null, 0, 1, 0);
    row(rows, 1, "hi", null, 1, 1, 1);
    row(rows, 1, "mid", null, 0, 0, 0);
    row(rows, 2, null, "a", 1, 2, 1);
    row(rows, 2, null, "b", 0, 0, 3);
    Counts.Answer a = pairs().answer(rows);
    assertThat(a.number("total")).isEqualTo(1);
    assertThat(a.card("byBand")).containsExactly(java.util.Map.entry("hi", 1L), java.util.Map.entry("lo", 1L));
    assertThat(a.card("bySrc")).containsExactly(java.util.Map.entry("b", 3L));  // limit 1: the largest
    assertThat(pairs().answer(M.createArrayNode()).number("total")).isZero();  // no table yet
  }

  @Test
  void anAggregateAndNoCards() {
    Counts c = new Counts("quarantine.customer", "", List.of());
    c.count("total", List.of());
    c.aggregate("oldest", "CAST(min(CASE WHEN {c} THEN received_at END) AS varchar)", List.of());
    StringBuilder q = new StringBuilder();
    c.sql(q);
    assertThat(q.toString()).startsWith("SELECT -1 AS gs, count_if(true) AS n0, CAST(min(CASE WHEN true THEN received_at END) AS varchar) AS n1 FROM (");
    ArrayNode rows = M.createArrayNode();
    rows.addObject().put("gs", -1).put("n0", 4).put("n1", "2026-12-01 10:00:00");
    assertThat(c.answer(rows).text("oldest")).isEqualTo("2026-12-01 10:00:00");
    assertThatThrownBy(() -> new Counts("t", "", List.of()).count("x", List.of("nope")).sql(new StringBuilder()))
        .isInstanceOf(IllegalArgumentException.class);
  }

  private static void row(ArrayNode rows, int gs, String k0, String k1, long n0, long n1, long n2) {
    ObjectNode r = rows.addObject();
    r.put("gs", gs);
    if (k0 == null) {
      r.putNull("k0");
    } else {
      r.put("k0", k0);
    }
    if (k1 == null) {
      r.putNull("k1");
    } else {
      r.put("k1", k1);
    }
    r.put("n0", n0).put("n1", n1).put("n2", n2);
  }
}
