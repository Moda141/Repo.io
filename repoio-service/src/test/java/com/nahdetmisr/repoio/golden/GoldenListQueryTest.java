package com.nahdetmisr.repoio.golden;

import static org.assertj.core.api.Assertions.assertThat;

import com.nahdetmisr.repoio.entities.Domains;
import java.util.List;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/** The list's "eq" filter (openspec/changes/ontology-helicopter-view): an empty value opens the group with no value. */
class GoldenListQueryTest {
  static final Domains.Domain CUSTOMER = new Domains.Domain("customer", "C", Pattern.compile(".*"), null, List.of(
      new Domains.Field("stateId", "state_id", "address", null, false, null)), "name", null);

  static GoldenListQuery eq(String e) {
    return new GoldenListQuery(CUSTOMER, null, null, List.of(), null, List.of(e), List.of(), null, List.of());
  }

  @Test
  void anEmptyValueMatchesNullOrEmpty() {
    GoldenListQuery.Where w = eq("state_id=").where(null);
    assertThat(w.sql()).contains("(state_id IS NULL OR CAST(state_id AS varchar) = '')");
    assertThat(w.params()).isEmpty();
  }

  @Test
  void aValueIsBoundAsAParameter() {
    GoldenListQuery.Where w = eq("stateId=CAI").where(null);
    assertThat(w.sql()).contains("CAST(state_id AS varchar) = ?");
    assertThat(w.params()).containsExactly("CAI");
  }
}
