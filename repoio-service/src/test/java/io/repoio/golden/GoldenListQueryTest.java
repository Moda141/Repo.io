package io.repoio.golden;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.repoio.api.ProblemException;
import io.repoio.entities.Domains;
import io.repoio.modeling.Catalogue;
import java.util.List;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/** The list's "eq" filter (openspec/changes/ontology-helicopter-view): an empty value opens the group with no value. */
class GoldenListQueryTest {
  static final Domains.Domain CUSTOMER = new Domains.Domain("customer", "C", Pattern.compile(".*"), null, List.of(
      new Domains.Field("stateId", "state_id", "address", null, false, null)), "name", null);

  static GoldenListQuery eq(String e) {
    return new GoldenListQuery(CUSTOMER, null, null, List.of(), null, List.of(e), List.of(), null, List.of(), GoldenListQuery.Searchable.ALL);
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

  static GoldenListQuery.Searchable may(String name, String phone, boolean privileged) {
    Domains.Domain d = new Domains.Domain("customer", "C", Pattern.compile(".*"), null,
        List.of(new Domains.Field("name", "name", null, name, false, null)), "name", null);
    return GoldenListQuery.Searchable.of(d, List.of(new Catalogue.AttributeDef("name", null, null, "name", name, null),
        new Catalogue.AttributeDef("mobile", null, null, "phone", phone, "phone")), privileged);
  }

  static GoldenListQuery.Where search(String q, GoldenListQuery.Searchable may) {
    return new GoldenListQuery(CUSTOMER, q, null, List.of(), null, List.of(), List.of(), null, List.of(), may).where(null);
  }

  @Test
  void aCallerSearchesOnlyByWhatTheyMayRead() {
    assertThat(may("none", "none", false)).isEqualTo(new GoldenListQuery.Searchable(true, true));
    assertThat(may("none", "confidential", false)).isEqualTo(new GoldenListQuery.Searchable(true, false));
    assertThat(may("none", "confidential", true)).isEqualTo(new GoldenListQuery.Searchable(true, true));
    assertThat(may("confidential", "restricted", true)).isEqualTo(new GoldenListQuery.Searchable(true, false));
    assertThat(may("confidential", "none", false)).isEqualTo(new GoldenListQuery.Searchable(false, true));

    assertThat(search("0100123", new GoldenListQuery.Searchable(true, false)).sql()).doesNotContain("phone_key").contains("lower(name)");
    assertThat(search("0100123", GoldenListQuery.Searchable.ALL).sql()).contains("phone_key");
    GoldenListQuery.Where none = search("0100123", new GoldenListQuery.Searchable(false, false));
    assertThat(none.sql()).isEqualTo(" WHERE (master_id = ?)");
    assertThat(none.params()).containsExactly("0100123");
  }

  @Test
  void aSensitiveNameIsNoFilter() {
    assertThatThrownBy(() -> new GoldenListQuery(CUSTOMER, null, null, List.of(), null, List.of(), List.of("name~ahm"), null, List.of(),
        new GoldenListQuery.Searchable(false, false)).where(null)).isInstanceOf(ProblemException.class);
  }
}
