package com.nahdetmisr.repoio.golden;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.entities.Domains;
import java.util.List;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/** The helicopter view grouped the way the user chose (openspec/changes/ontology-helicopter-view §5). */
class GoldenMapQueryTest {
  static final ObjectMapper M = new ObjectMapper();
  static final Domains.Domain PRODUCT = new Domains.Domain("product", "P", Pattern.compile(".*"), null, List.of(
      new Domains.Field("productType", "product_type", null, null, false, null),
      new Domains.Field("subject", "subject", null, "public", false, null),
      new Domains.Field("isbn", "isbn", null, "confidential", false, null),
      new Domains.Field("authorIds", "author_ids", null, null, true, null)), "title", null);

  @Test
  void groupsOnlyOnSingleValuedAttributesThatAreNotSensitive() {
    assertThat(GoldenMapQuery.groupable(PRODUCT, "productType")).isNotNull();
    assertThat(GoldenMapQuery.groupable(PRODUCT, "subject")).isNotNull();
    assertThat(GoldenMapQuery.groupable(PRODUCT, "isbn")).isNull();
    assertThat(GoldenMapQuery.groupable(PRODUCT, "authorIds")).isNull();
    // a sensitive attribute may still find shared values: only master IDs and counts come back
    assertThat(GoldenMapQuery.shareable(PRODUCT, "isbn")).isNotNull();
    assertThat(GoldenMapQuery.shareable(PRODUCT, "authorIds")).isNull();
    assertThatThrownBy(() -> new GoldenMapQuery(PRODUCT, List.of("isbn"), null)).isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> new GoldenMapQuery(PRODUCT, List.of("productType", "subject", "productType"), null))
        .isInstanceOf(ProblemException.class);
  }

  @Test
  void countsEveryLevelInOneScanAndNeverSelectsTheSharedValue() {
    GoldenMapQuery q = new GoldenMapQuery(PRODUCT, List.of("product_type", "subject"), "isbn");
    String sql = q.groupsSql();
    assertThat(sql).contains("GROUPING SETS ((), (k1), (k1, k2))").contains("FROM golden.product")
        .contains("status <> 'Deactivated'").contains("BETWEEN 2 AND 50");
    assertThat(sql.substring(sql.indexOf(" SELECT grouping(k1, k2)"))).doesNotContain("sv");
    assertThat(q.sharedListSql()).startsWith("WITH a AS").contains("SELECT s.master_id, s.grp, s.size, a.k1, a.k2").doesNotContain("SELECT sv")
        .contains("coalesce(CAST(product_type AS varchar), '') AS k1");
    assertThat(new GoldenMapQuery(PRODUCT, List.of(), null).groupsSql()).contains("GROUPING SETS (())").contains("3 AS g")
        .doesNotContain("sh AS").doesNotContain("grouping(");
    assertThat(new GoldenMapQuery(PRODUCT, List.of("subject"), null).groupsSql()).contains("GROUPING SETS ((), (k1))")
        .contains("grouping(k1) * 2 + 1 AS g").doesNotContain("grouping(k1, k2)");
  }

  @Test
  void readsTheGroupingIdIntoLevels() {
    ArrayNode rows = M.createArrayNode();
    rows.addObject().put("g", 3).put("k1", "").put("k2", "").put("n", 4).put("v", 77.5).put("low", 2).put("high", 1)
        .put("unscored", 0).put("shared", 2);
    rows.addObject().put("g", 1).put("k1", "book").put("k2", "").put("n", 3).put("v", 80.0).put("low", 1).put("high", 1)
        .put("unscored", 0).put("shared", 2);
    rows.addObject().put("g", 0).put("k1", "book").put("k2", "Math").put("n", 2).putNull("v").put("low", 0).put("high", 0)
        .put("unscored", 2).put("shared", 0);
    ArrayNode p = GoldenMapQuery.places(rows);
    assertThat(p).hasSize(3);
    assertThat(p.get(0).path("level").asInt()).isZero();
    assertThat(p.get(1).path("level").asInt()).isEqualTo(1);
    assertThat(p.get(1).path("key").asText()).isEqualTo("book");
    JsonNode math = p.get(2);
    assertThat(math.path("level").asInt()).isEqualTo(2);
    assertThat(math.path("key").asText()).isEqualTo("Math");
    assertThat(math.path("parent").asText()).isEqualTo("book");
    assertThat(math.path("avgQuality").isNull()).isTrue();
    assertThat(math.path("unscored").asLong()).isEqualTo(2);
  }
}
