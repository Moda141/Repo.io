package com.nahdetmisr.repoio.golden;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

/** The lake read cache keeps an answer only while the tables it read are at the same snapshot (lake-read-cache). */
class LakeCacheTest {
  private static final ObjectMapper M = new ObjectMapper();

  @Test
  void findsTheLakeTablesAQueryReads() {
    assertThat(LakeCache.tables("SELECT s.name FROM staged.customer s LEFT JOIN golden.customer_xref x ON x.source_key = s.source_key"))
        .containsExactly("golden.customer_xref", "staged.customer");
    assertThat(LakeCache.tables("SELECT count(*) AS n FROM matched.customer_pairs WHERE status = ?")).containsExactly("matched.customer_pairs");
  }

  @Test
  void neverKeepsClockMetadataOrNonLakeReads() {
    assertThat(LakeCache.tables("SELECT CASE WHEN date_diff('day', CAST(created_at AS date), current_date) <= 1 THEN 'new' END "
        + "FROM matched.customer_pairs")).isEmpty();
    assertThat(LakeCache.tables("SELECT column_name FROM information_schema.columns WHERE table_schema = 'golden'")).isEmpty();
    assertThat(LakeCache.tables("SELECT snapshot_id FROM golden.\"customer$refs\"")).isEmpty();
    assertThat(LakeCache.tables("SELECT 1")).isEmpty();
    assertThat(LakeCache.tables("DESCRIBE golden.customer")).isEmpty();
  }

  @Test
  void aNewSnapshotOrOtherParametersGiveAnotherKey() {
    String sql = "SELECT * FROM golden.customer WHERE status = ?";
    String a = LakeCache.key(Set.of(), sql, new Object[] {"Active"}, Map.of("golden.customer", "1"));
    assertThat(LakeCache.key(Set.of(), sql, new Object[] {"Active"}, Map.of("golden.customer", "1"))).isEqualTo(a);
    assertThat(LakeCache.key(Set.of(), sql, new Object[] {"Active"}, Map.of("golden.customer", "2"))).isNotEqualTo(a);
    assertThat(LakeCache.key(Set.of(), sql, new Object[] {"Absent"}, Map.of("golden.customer", "1"))).isNotEqualTo(a);
    assertThat(LakeCache.key(Set.of(), sql, new Object[] {1L}, Map.of())).isNotEqualTo(LakeCache.key(Set.of(), sql, new Object[] {"1"}, Map.of()));
  }

  @Test
  void looksUpTheMissingTablesTogetherAndReusesThemWithinTheTtl() {
    LakeCache c = new LakeCache(10, 60_000);
    AtomicInteger reads = new AtomicInteger();
    List<Set<String>> asked = new ArrayList<>();
    var lookup = (java.util.function.Function<Set<String>, Map<String, String>>) t -> {
      reads.incrementAndGet();
      asked.add(t);
      Map<String, String> m = new java.util.TreeMap<>();
      t.forEach(x -> m.put(x, "7"));
      return m;
    };
    assertThat(c.snapshots(Set.of("golden.customer", "staged.customer"), lookup))
        .containsEntry("golden.customer", "7").containsEntry("staged.customer", "7");
    assertThat(c.snapshots(Set.of("golden.customer"), lookup)).containsEntry("golden.customer", "7");
    assertThat(reads.get()).isEqualTo(1);
    assertThat(asked.get(0)).containsExactlyInAnyOrder("golden.customer", "staged.customer");
  }

  @Test
  void aSnapshotIsLookedUpAgainAfterTheTtl() throws Exception {
    LakeCache c = new LakeCache(10, 0);
    AtomicInteger n = new AtomicInteger();
    var lookup = (java.util.function.Function<Set<String>, Map<String, String>>) t -> Map.of("golden.customer", String.valueOf(n.incrementAndGet()));
    assertThat(c.snapshots(Set.of("golden.customer"), lookup)).containsEntry("golden.customer", "1");
    Thread.sleep(2);
    assertThat(c.snapshots(Set.of("golden.customer"), lookup)).containsEntry("golden.customer", "2");
  }

  @Test
  void aFailedLookupMeansReadingWithoutTheCacheAndIsTriedAgain() {
    LakeCache c = new LakeCache(10, 60_000);
    assertThat(c.snapshots(Set.of("golden.customer"), t -> { throw new IllegalStateException("trino down"); })).isNull();
    assertThat(c.snapshots(Set.of("golden.customer"), t -> Map.of())).isNull();
    assertThat(c.snapshots(Set.of("golden.customer"), t -> Map.of("golden.customer", "3"))).containsEntry("golden.customer", "3");
  }

  @Test
  void keepsCopies() {
    LakeCache c = new LakeCache(10, 1000);
    ArrayNode a = M.createArrayNode();
    a.addObject().put("n", 1);
    c.put("a", a);
    a.addObject().put("n", 2);  // the caller changing its answer does not change the kept one
    c.get("a").addObject().put("n", 3);  // nor does changing what it got back
    assertThat(c.get("a")).hasSize(1);
    assertThat(new LakeCache(0, 1000).enabled()).isFalse();
  }

  @Test
  void keepsAtMostTheGivenRowsDroppingTheLeastRecentlyUsed() {
    LakeCache c = new LakeCache(5, 1000);
    c.put("a", rows(2));
    c.put("b", rows(2));
    c.get("a");  // a is now more recent than b
    c.put("c", rows(2));  // 6 rows: b goes
    assertThat(c.get("b")).isNull();
    assertThat(c.get("a")).hasSize(2);
    assertThat(c.get("c")).hasSize(2);
    c.put("big", rows(6));  // larger than the bound: not kept, nothing dropped for it
    assertThat(c.get("big")).isNull();
    assertThat(c.size()).isEqualTo(2);
    c.put("empty", M.createArrayNode());  // an empty answer counts one row: 5 rows, nothing goes
    assertThat(c.get("empty")).isEmpty();
    assertThat(c.size()).isEqualTo(3);
    c.put("d", rows(1));  // 6 rows: a, the least recently used, goes
    assertThat(c.get("a")).isNull();
    assertThat(c.size()).isEqualTo(3);
  }

  private static ArrayNode rows(int n) {
    ArrayNode a = M.createArrayNode();
    for (int i = 0; i < n; i++) {
      a.addObject().put("n", i);
    }
    return a;
  }
}
