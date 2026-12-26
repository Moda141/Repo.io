package io.repoio.stewardship;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.repoio.entities.Domains;
import io.repoio.modeling.Catalogue;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/** What a steward sees of the two records of a possible duplicate, by the model's sensitivity (ADR-0028). */
class PairSidesTest {
  static final ObjectMapper M = new ObjectMapper();

  static ObjectNode side(String nameClass, String mask, String phoneClass) throws Exception {
    Domains.Domain d = new Domains.Domain("customer", "C", Pattern.compile(".*"), null,
        List.of(new Domains.Field("name", "name", null, nameClass, false, mask)), "name", null);
    JsonNode row = M.readTree("{\"master_id\":\"C1\",\"name\":\"Mona Salem Ali\",\"phone_key\":\"01012345678\",\"quality_score\":0.9}");
    return new PairSides(Map.of("g:C1", row), d,
        List.of(new Catalogue.AttributeDef("mobile", "Mobile", "الموبايل", "phone", phoneClass, null))).of("g:C1");
  }

  @Test
  void aRestrictedNameIsHiddenFromStewardsToo() throws Exception {
    assertThat(side("restricted", null, "confidential").path("name").asText()).doesNotContain("Mona").contains("••••");
    assertThat(side("restricted", "full", "confidential").path("name").asText()).isEqualTo("••••••••");
  }

  @Test
  void anOrdinaryOrConfidentialNameIsShownToThem() throws Exception {
    assertThat(side(null, null, "confidential").path("name").asText()).isEqualTo("Mona Salem Ali");
    assertThat(side("confidential", null, "confidential").path("name").asText()).isEqualTo("Mona Salem Ali");
  }

  @Test
  void aRestrictedPhoneShowsNoDigit() throws Exception {
    assertThat(side(null, null, "restricted").path("phone").asText()).isEqualTo("••••");
    assertThat(side(null, null, "confidential").path("phone").asText()).isEqualTo("0101•••678");
  }

  @Test
  void aRecordThatIsGoneHasNoValues() throws Exception {
    ObjectNode o = new PairSides(Map.of(), new Domains.Domain("customer", "C", Pattern.compile(".*"), null, List.of(), "name", null), List.of()).of("n:erp:1");
    assertThat(o.path("name").isNull()).isTrue();
    assertThat(o.path("sourceKey").asText()).isEqualTo("erp:1");
  }
}
