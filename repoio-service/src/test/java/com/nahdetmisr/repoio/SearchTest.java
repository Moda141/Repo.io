package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** The top bar's search over the control plane: Arabic spelling, and who finds what (openspec/changes/global-search). */
@ExtendWith(DropwizardExtensionsSupport.class)
class SearchTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");

  static List<String> ids(Http u, String q, String more) {
    Http.Res r = u.get("/api/v1/search?q=" + URLEncoder.encode(q, StandardCharsets.UTF_8) + more);
    assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
    List<String> out = new ArrayList<>();
    r.body().path("hits").forEach(h -> out.add(h.path("type").asText() + ":" + h.path("id").asText()));
    return out;
  }

  @Test
  void eachPersonFindsWhatTheyMayOpen() {
    int port = APP.getLocalPort();
    Fixtures.repositories(port);
    Http steward = Fixtures.user(port, "STEWARD"), requester = Fixtures.user(port, "REQUESTER"), stranger = Fixtures.user(port, "REQUESTER");
    Http.Res t = steward.post("/api/v1/dq/tests", Map.of("domain", "customer", "level", "repository", "column", "name", "check", "notNull", "nameAr", "أسماء المكتبات مكتوبة",
        "nameEn", "Bookshop names are filled in", "params", Map.of(), "threshold", 99, "severity", "flag", "submit", true));
    assertThat(t.status()).as(t.body().toString()).isEqualTo(201);
    String test = "test:DQ-" + t.body().path("id").asLong();
    // the word's beginning, another hamza, taa marbuta or diacritics, and the ID
    for (String q : List.of("اسماء المكتبات", "أَسماء", "bookshop fill", "DQ-" + t.body().path("id").asLong())) {
      assertThat(ids(steward, q, "")).as(q).contains(test);
    }
    assertThat(ids(steward, "names nothing", "")).doesNotContain(test);
    assertThat(ids(requester, "bookshop", "")).isEmpty();
    assertThat(ids(steward, "customer-master", "&type=repository")).containsExactly("repository:customer-master");

    JsonNode cr = requester.post("/api/v1/changeRequests", Map.of("type", "Deactivate", "repository", "customer-master", "masterId", "GR-C-000042", "reason", "closed")).body();
    String request = "request:" + cr.path("crNumber").asText();
    assertThat(ids(requester, "GR-C-000042", "")).containsExactly(request);
    assertThat(ids(stranger, "GR-C-000042", "")).isEmpty();
    assertThat(ids(steward, cr.path("crNumber").asText(), "&domain=customer")).contains(request);
    assertThat(ids(steward, cr.path("crNumber").asText(), "&domain=vendor")).isEmpty();

    // no index here: the rest is answered, and the page is told
    JsonNode all = steward.get("/api/v1/search?q=customer").body();
    assertThat(all.path("goldenAvailable").asBoolean()).isFalse();
    assertThat(all.path("counts").path("repository").asInt()).isPositive();
    assertThat(steward.get("/api/v1/search").body().path("counts").path("repository").asInt()).isEqualTo(4);
    assertThat(steward.get("/api/v1/search?type=secret").code()).isEqualTo("bad_filter");
    assertThat(steward.get("/api/v1/search?q=" + "x".repeat(101)).code()).isEqualTo("too_long");
  }
}
