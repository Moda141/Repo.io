package io.repoio.stewardship;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.node.TextNode;
import io.repoio.entities.Domains;
import java.util.List;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/** The name on the quarantine page, by the model's sensitivity (ADR-0028). */
class HeldNameTest {
  static HeldName name(String classification) {
    return HeldName.of(new Domains.Domain("customer", "C", Pattern.compile(".*"), null,
        List.of(new Domains.Field("name", "name", null, classification, false, null)), "name", null));
  }

  @Test
  void aRestrictedNameIsHiddenAndNotSearched() {
    assertThat(name("restricted").shown(new TextNode("Mona Salem Ali")).asText()).doesNotContain("Mona").contains("••••");
    Filter f = name("restricted").search(" Mona ");
    assertThat(f.where()).isEqualTo(" AND lower(source_key) LIKE ?");
    assertThat(f.params()).isEqualTo(List.of("%mona%"));
  }

  @Test
  void anyOtherNameIsShownAndSearched() {
    for (String c : new String[] {null, "none", "confidential"}) {
      assertThat(name(c).shown(new TextNode("Mona Salem Ali")).asText()).isEqualTo("Mona Salem Ali");
      Filter f = name(c).search("Mona");
      assertThat(f.where()).isEqualTo(" AND (lower(coalesce(name, '')) LIKE ? OR lower(source_key) LIKE ?)");
      assertThat(f.params()).isEqualTo(List.of("%mona%", "%mona%"));
    }
  }
}
