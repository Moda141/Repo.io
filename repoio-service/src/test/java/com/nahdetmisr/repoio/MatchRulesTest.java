package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.nahdetmisr.repoio.modeling.Catalogue;
import com.nahdetmisr.repoio.modeling.MatchRules;
import com.nahdetmisr.repoio.modeling.MatchRules.Role;
import com.nahdetmisr.repoio.modeling.MatchRules.Segment;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The same checks as repoio_stream.rules.plan (openspec/changes/match-rules-in-model). */
class MatchRulesTest {
  private static final List<Catalogue.AttributeDef> DEFS = List.of(
      new Catalogue.AttributeDef("full_name", "Name", "الاسم", "name", "none", null),
      new Catalogue.AttributeDef("mobile1", "Mobile", "موبايل", "phone", "restricted", "phone"),
      new Catalogue.AttributeDef("state", "State", "المحافظة", "code", "none", null),
      new Catalogue.AttributeDef("stage", "Stage", "المرحلة", "text", "none", null),
      new Catalogue.AttributeDef("account_type", "Account type", "نوع الحساب", "code", "none", null));

  @Test
  void noRulesKeepTheDomainConfiguration() {
    assertThat(MatchRules.empty().problems(DEFS)).isEmpty();
  }

  @Test
  void theRulesRoundTripAsJsonWithNothingExtra() throws Exception {
    com.fasterxml.jackson.databind.ObjectMapper m = new com.fasterxml.jackson.databind.ObjectMapper();
    String json = m.writeValueAsString(MatchRules.empty());
    assertThat(json).doesNotContain("empty");
    assertThat(m.readValue(json, MatchRules.class).isEmpty()).isTrue();
    MatchRules r = new MatchRules("account_type", Map.of("mobile1", new Role("identifier", null, null)), null, null);
    assertThat(m.readValue(m.writeValueAsString(r), MatchRules.class)).isEqualTo(r);
  }

  @Test
  void theGatesRoundTripAndAreChecked() throws Exception {
    // openspec/changes/match-rules-in-model §5
    com.fasterxml.jackson.databind.ObjectMapper m = new com.fasterxml.jackson.databind.ObjectMapper();
    MatchRules ok = new MatchRules(null, Map.of("full_name", new Role("similar", null, null, 96.0),
        "mobile1", new Role("identifier", null, null)), null, null, true);
    assertThat(m.readValue(m.writeValueAsString(ok), MatchRules.class)).isEqualTo(ok);
    assertThat(m.writeValueAsString(ok)).contains("\"minSimilarity\":96.0").contains("\"holdFindings\":true");
    assertThat(ok.problems(DEFS)).isEmpty();
    MatchRules bad = new MatchRules(null, Map.of("full_name", new Role("similar", null, null, 120.0),
        "mobile1", new Role("identifier", null, null, 90.0)), null, null, null);
    assertThat(String.join(" ", bad.problems(DEFS)))
        .contains("full_name: the minimum similarity is a percentage from 50 to 100")
        .contains("mobile1 has a minimum similarity, which is for similar-text attributes only");
  }

  @Test
  void goodRulesPass() {
    MatchRules m = new MatchRules("account_type",
        Map.of("full_name", new Role("similar", null, null), "mobile1", new Role("identifier", null, null),
            "state", new Role("agree", "exact", null), "stage", new Role("evidence", "overlap", "-")),
        Map.of("Z04", new Segment(Map.of("full_name", new Role("similar", null, null)))),
        Map.of("full_name", List.of("محمد", "احمد")));
    assertThat(m.problems(DEFS)).isEmpty();
  }

  @Test
  void eachMistakeIsNamed() {
    MatchRules m = new MatchRules("region",
        Map.of("state", new Role("agree", "overlap", null), "stage", new Role("evidence", "soundex", null),
            "ghost", new Role("identifier", null, null), "account_type", new Role("similar", null, null)),
        Map.of("Z04", new Segment(Map.of("state", new Role("agree", null, null)))),
        Map.of("state", List.of("x")));
    assertThat(String.join(" ", m.problems(DEFS)))
        .contains("region, which is not an attribute")
        .contains("state compares by overlap and needs the separator")
        .contains("unknown comparison 'soundex'")
        .contains("ghost is not an attribute")
        .contains("account_type is compared by similarity, which needs a name or text attribute")
        .contains("Segment Z04 matches on at least one identifier or similar-text attribute")
        .contains("Stopwords are for similar-text attributes: state");
  }
}
