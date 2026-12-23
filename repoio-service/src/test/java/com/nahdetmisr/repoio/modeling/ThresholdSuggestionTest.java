package com.nahdetmisr.repoio.modeling;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

/** The least-cost thresholds on decided pairs (openspec/changes/threshold-suggestion). */
class ThresholdSuggestionTest {
  /** Sure under 0.70 and from 0.96; mixed between. */
  private static final String MIXED = "[[60,1,30],[80,10,10],[90,18,2],[96,40,0]]";

  private static JsonNode suggest(String scored, double wrongMerge, double review, double auto) throws Exception {
    return new ThresholdSuggestion(new ObjectMapper().readTree(scored), wrongMerge, 5).suggest(review, auto);
  }

  @Test
  void theLeastCostPairIsSuggestedAndTiesStayNearTheCurrentOnes() throws Exception {
    JsonNode r = suggest(MIXED, 10, 0.75, 0.95);
    assertThat(r.path("state").asText()).isEqualTo("ok");
    // 0.60 apart: 1 missed (5) against 31 reviews; 0.80 and 0.90 to review: 40; 0.96 merges alone
    assertThat(r.path("suggested").path("cost").asDouble()).isEqualTo(45);
    assertThat(r.path("suggested").path("review").asDouble()).isEqualTo(0.75);
    assertThat(r.path("suggested").path("autoMerge").asDouble()).isEqualTo(0.95);
    assertThat(r.path("suggested")).isEqualTo(r.path("current"));
  }

  @Test
  void aCheapWrongMergeLowersTheAutoMergeThreshold() throws Exception {
    // two wrong merges at 0.90 cost 2 × 1 × 5 = 10, less than its 20 reviews
    JsonNode s = suggest(MIXED, 1, 0.75, 0.95).path("suggested");
    assertThat(s.path("autoMerge").asDouble()).isEqualTo(0.9);
    assertThat(s.path("wrongMerges").asInt()).isEqualTo(2);
    assertThat(s.path("reviews").asInt()).isEqualTo(20);
  }

  @Test
  void withoutEnoughDecisionsOrWithAPoorLikelihoodNothingIsSuggested() throws Exception {
    assertThat(suggest("[[90,3,1]]", 10, 0.8, 0.95).path("state").asText()).isEqualTo("few_decisions");
    assertThat(suggest("[[90,95,5]]", 10, 0.8, 0.95).path("state").asText()).isEqualTo("few_decisions");
    JsonNode poor = suggest("[[90,10,90]]", 10, 0.8, 0.95);
    assertThat(poor.path("state").asText()).isEqualTo("poor_likelihood");
    assertThat(poor.path("gap").asDouble()).isEqualTo(0.8);
    assertThat(poor.has("suggested")).isFalse();
    assertThat(suggest("[[10,10,90]]", 10, 0.8, 0.95).path("state").asText()).isEqualTo("no_evidence_in_range");
  }
}
