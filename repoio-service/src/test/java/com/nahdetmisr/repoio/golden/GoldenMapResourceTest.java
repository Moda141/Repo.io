package com.nahdetmisr.repoio.golden;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import org.junit.jupiter.api.Test;

/** The helicopter view's places from the summary rows (openspec/changes/ontology-helicopter-view). */
class GoldenMapResourceTest {
  static final ObjectMapper M = new ObjectMapper();

  @Test
  void joinsEachPlacesCountsAndSplitsACityFromItsGovernorate() {
    ArrayNode rows = M.createArrayNode();
    rows.add(SummaryTest.row("place1", "CAI", 3, 83.3, null));
    rows.add(SummaryTest.row("placeLow1", "CAI", 1, null, null));
    rows.add(SummaryTest.row("placeShared1", "CAI", 2, null, null));
    rows.add(SummaryTest.row("place2", "CAI\u001fNasr City", 2, 82.5, null));
    rows.add(SummaryTest.row("shared", "G1", 1, 2.0, null));
    rows.add(SummaryTest.row("sharedAt", "G1\u001fCAI\u001fNasr City", 1, null, null));
    ArrayNode places = GoldenMapResource.places(rows);
    assertThat(places).hasSize(2);
    JsonNode cai = places.get(0);
    assertThat(cai.path("level").asInt()).isEqualTo(1);
    assertThat(cai.path("key").asText()).isEqualTo("CAI");
    assertThat(cai.path("parent").isNull()).isTrue();
    assertThat(cai.path("records").asLong()).isEqualTo(3);
    assertThat(cai.path("low").asLong()).isEqualTo(1);
    assertThat(cai.path("shared").asLong()).isEqualTo(2);
    assertThat(cai.path("avgQuality").asDouble()).isEqualTo(83.3);
    JsonNode city = places.get(1);
    assertThat(city.path("level").asInt()).isEqualTo(2);
    assertThat(city.path("key").asText()).isEqualTo("Nasr City");
    assertThat(city.path("parent").asText()).isEqualTo("CAI");
    assertThat(city.path("low").asLong()).isZero();
    // where each record sharing a value is: its place travels with its group
    JsonNode g1 = GoldenMapResource.shared(rows).path("G1");
    assertThat(g1.size()).isEqualTo(4);
    assertThat(g1.get(2).asText()).isEqualTo("CAI");
    assertThat(g1.get(3).asText()).isEqualTo("Nasr City");
  }
}
