package com.nahdetmisr.repoio.golden;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.List;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.Test;

/** The five checks of a golden record's stars (openspec/changes/record-rating). */
class RecordRatingTest {
  private static final Instant AT = Instant.parse("2026-12-23T15:00:00Z");

  private static JsonNode rate(String row, boolean open) throws Exception {
    return RecordRating.of(new ObjectMapper().readTree(row), open, AT);
  }

  private static List<String> met(JsonNode r) {
    return StreamSupport.stream(r.path("factors").spliterator(), false).filter(f -> f.path("met").asBoolean())
        .map(f -> f.path("key").asText()).toList();
  }

  @Test
  void everyCheckAtItsLimitGivesFiveStars() throws Exception {
    JsonNode r = rate("{\"quality_score\":85,\"source_agreement\":0.8,\"source_keys\":[\"sap:1\",\"c4c:2\"],\"fresh\":true}", false);
    assertThat(r.path("stars").asInt()).isEqualTo(5);
    assertThat(r.path("score").asInt()).isEqualTo(100);
    assertThat(r.path("computedAt").asText()).isEqualTo("2026-12-23T15:00:00Z");
  }

  @Test
  void oneSystemIsConfirmedByNothingAndAStewardIsNotASource() throws Exception {
    JsonNode r = rate("{\"quality_score\":100,\"source_agreement\":null,\"source_keys\":[\"sap:1\",\"sap:2\",\"steward:CR-1\"],\"fresh\":true}", false);
    assertThat(met(r)).containsExactly("quality", "fresh", "clear");
    assertThat(r.path("score").asInt()).isEqualTo(60);
  }

  @Test
  void belowTheLimitsAndSomethingOpenGivesNoStar() throws Exception {
    JsonNode r = rate("{\"quality_score\":84.9,\"source_agreement\":0.79,\"source_keys\":[\"sap:1\"],\"fresh\":false}", true);
    assertThat(r.path("stars").asInt()).isZero();
    assertThat(met(rate("{\"quality_score\":null,\"source_keys\":null}", false))).containsExactly("clear");
  }
}
