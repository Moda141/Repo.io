package com.nahdetmisr.repoio.stewardship;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.entities.Domains;
import java.util.List;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/** Held records in the ontology's groups (openspec/changes/ontology-helicopter-view §10). */
class QuarantineGroupsTest {
  static final ObjectMapper M = new ObjectMapper();
  static final Domains.Domain D = new Domains.Domain("customer", "C", Pattern.compile(".*"), null, List.of(
      new Domains.Field("roleCode", "role_code", null, null, false, null),
      new Domains.Field("stateId", "state_id", null, "public", false, null),
      new Domains.Field("mobile1", "mobile_1", null, "confidential", false, null)), "name", null);

  @Test
  void aGroupIsNeverASensitiveOrUnknownAttribute() {
    assertThatThrownBy(() -> new QuarantineGroups(D, List.of("mobile_1"), null)).isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> new QuarantineGroups(D, null, List.of("mobile_1=010"))).isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> new QuarantineGroups(D, List.of("1; DROP"), null)).isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> new QuarantineGroups(D, List.of("role_code", "state_id", "role_code"), null)).isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> new QuarantineGroups(D, null, List.of("role_code"))).isInstanceOf(ProblemException.class);
  }

  @Test
  void withoutGroupsThePageReadsAsBefore() {
    QuarantineGroups g = new QuarantineGroups(D, null, List.of());
    assertThat(g.grouped()).isFalse();
    assertThat(g.where()).isEmpty();
    assertThat(g.columns()).isEmpty();
  }

  @Test
  void filtersAndCountsByGroupWithValuesAsParameters() throws Exception {
    QuarantineGroups g = new QuarantineGroups(D, List.of("role_code", "stateId"), List.of("role_code=Tea=cher", "state_id="));
    assertThat(g.where()).isEqualTo(" AND coalesce(CAST(\"role_code\" AS varchar), '') = ? AND coalesce(CAST(\"state_id\" AS varchar), '') = ?");
    assertThat(g.values()).containsExactly("Tea=cher", "");
    assertThat(g.countsSql("quarantine.customer", " WHERE status = ?")).contains("GROUP BY 1, 2").contains("LIMIT 2000").doesNotContain("Tea");
    ArrayNode rows = (ArrayNode) M.readTree("[{\"g0\":\"Teacher\",\"g1\":\"\",\"n\":7}]");
    assertThat(g.counts(rows).toString()).isEqualTo("[{\"records\":7,\"keys\":[\"Teacher\",\"\"]}]");
  }
}
