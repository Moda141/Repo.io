package com.nahdetmisr.repoio.search;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.modeling.Catalogue.AttributeDef;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;

/** What is asked of the search projection, and what of its answer a person sees. */
class GoldenSearchTest {
  private static final ObjectMapper M = new ObjectMapper();
  private final List<JsonNode> asked = new ArrayList<>();
  private final List<List<String>> domains = new ArrayList<>();

  private static AttributeDef a(String name, String type, String sensitivity) {
    return new AttributeDef(name, name, name, type, sensitivity, "phone".equals(type) ? "phone" : "full");
  }

  private GoldenSearch search(String answer) {
    return new GoldenSearch((d, b) -> {
      domains.add(d);
      asked.add(b);
      try {
        return answer == null ? Optional.empty() : Optional.of(M.readTree(answer));
      } catch (java.io.IOException e) {
        throw new IllegalStateException(e);
      }
    }, d -> "customer".equals(d) ? List.of(a("name", "name", "none"), a("mobile", "phone", "confidential"))
        : "employee".equals(d) ? List.of(a("name", "name", "confidential")) : List.of());
  }

  @Test
  void aPhoneIsAskedForByItsDigitsAndOnlyByThoseWhoMayReadIt() {
    for (String p : List.of("+20 100 123 4567", "0020-100-1234567", "٠١٠٠١٢٣٤٥٦٧", "01001234567")) {
      assertThat(GoldenSearch.digits(p)).as(p).isEqualTo("01001234567");
    }
    assertThat(GoldenSearch.body("0100 123 4567", null, 5, true).toString()).contains("\"phones\":{\"value\":\"01001234567\"}", "\"phonesEnd\":{\"value\":\"76543210010\"}");
    assertThat(GoldenSearch.body("0100 123 4567", null, 5, false).toString()).doesNotContain("phones");
    assertThat(GoldenSearch.body("school 1234567", null, 5, true).toString()).doesNotContain("phones");
  }

  @Test
  void anAnswerIsMaskedAndTheRecordOfAnIdComesFirst() {
    GoldenSearch.Found f = search("""
        {"hits":{"total":{"value":2},"max_score":100,"hits":[
          {"_index":"golden-customer-20261222","_score":100,"matched_queries":["id"],"_source":{"name":"مكتبة","masterId":"GR-C-000001","sourceKeys":["c4c:1"],
            "phones":["01001234567"],"place":"Cairo","status":"Active","quality":91.5,"changedAt":"2026-12-22T10:00:00+00:00"}},
          {"_index":"golden-customer-20261222","_score":4,"matched_queries":["name"],"_source":{"name":"مكتبة 2","masterId":"GR-C-000002","status":"Deactivated"}}]}}""")
        .find("GR-C-000001", GoldenSearch.all(), "c4c", 5, true);
    assertThat(domains).containsExactly(List.of("customer", "employee"));
    assertThat(asked.get(0).toString()).contains("\"sourceKeys\":{\"value\":\"c4c:\"}");
    assertThat(f.total()).isEqualTo(2);
    assertThat(f.hits().get(0).score()).isEqualTo(100);
    assertThat(f.hits().get(0).domain()).isEqualTo("customer");
    assertThat(f.hits().get(0).phones().get(0)).contains("•").doesNotContain("1234");
    assertThat(f.hits().get(1).score()).isLessThan(20);
  }

  @Test
  void namesThatAreSensitiveAreNotSearchedForARequester() {
    assertThat(search("{}").find("x", GoldenSearch.all(), null, 5, false).available()).isTrue();
    assertThat(domains).containsExactly(List.of("customer"));
    assertThat(search(null).find("x", GoldenSearch.all(), null, 5, true).available()).isFalse();
  }
}
