package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** The M1 change request flow for customers, against the real service and database. */
@ExtendWith(DropwizardExtensionsSupport.class)
class ChangeRequestFlowTest {
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.dev();
  static final String CR = "/api/v1/changeRequests";
  static Http requester;
  static Http steward;
  static Http requesterSteward;
  static Http otherRequester;

  @BeforeAll
  static void users() {
    int port = APP.getLocalPort();
    Fixtures.repositories(port);
    requester = Fixtures.user(port, "REQUESTER");
    steward = Fixtures.user(port, "STEWARD");
    requesterSteward = Fixtures.user(port, "REQUESTER", "STEWARD");
    otherRequester = Fixtures.user(port, "REQUESTER");
  }

  static JsonNode create(Http who) {
    Http.Res r = who.post(CR, Map.of("type", "Create", "repository", "customer-master", "payload",
        Fixtures.validCustomer(), "reason", "New bookshop"));
    assertThat(r.status()).as(String.valueOf(r.body())).isEqualTo(201);
    return r.body();
  }

  static Map<String, String> ifMatch(JsonNode cr) {
    return Map.of("If-Match", "\"" + cr.path("version").asInt() + "\"");
  }

  @Test
  void createSubmitApprove() {
    Http.Res created = requester.post(CR, Map.of("type", "Create", "repository", "customer-master", "payload",
        Fixtures.validCustomer()));
    assertThat(created.status()).isEqualTo(201);
    assertThat(created.header("ETag").orElseThrow()).isEqualTo("\"1\"");
    JsonNode cr = created.body();
    assertThat(cr.path("crNumber").asText()).matches("CR-\\d{4}-\\d{5,}");
    assertThat(cr.path("state").asText()).isEqualTo("Draft");
    assertThat(cr.path("domain").asText()).isEqualTo("customer");
    assertThat(cr.path("baseVersion").isNull()).isTrue();

    JsonNode submitted = requester.post(CR + "/" + cr.path("id").asText() + "/submit", null, ifMatch(cr)).body();
    assertThat(submitted.path("state").asText()).isEqualTo("Submitted");

    assertThat(steward.get(CR + "?waitingForMe=true").body().toString()).contains(cr.path("id").asText());
    JsonNode approved = steward.post(CR + "/" + cr.path("id").asText() + "/approve",
        Map.of("comment", "Checked"), ifMatch(submitted)).body();
    assertThat(approved.path("state").asText()).isEqualTo("Approved");

    JsonNode history = requester.get(CR + "/" + cr.path("id").asText() + "/history").body();
    assertThat(history.size()).isEqualTo(3);
    assertThat(history.get(0).path("toState").asText()).isEqualTo("Draft");
    assertThat(history.get(2).path("toState").asText()).isEqualTo("Approved");
    assertThat(history.get(2).path("comment").asText()).isEqualTo("Checked");
  }

  @Test
  void invalidPayloadIsRefusedWithFieldErrors() {
    Map<String, Object> bad = new HashMap<>(Fixtures.validCustomer());
    bad.remove("name");
    bad.put("mobile1", "123");
    bad.put("salesAreas", List.of(Map.of("salesOrg", "1000", "distChannel", "10", "division", "01"),
        Map.of("salesOrg", "1000", "distChannel", "10", "division", "01")));
    Http.Res r = requester.post(CR, Map.of("type", "Create", "repository", "customer-master", "payload", bad));
    assertThat(r.status()).isEqualTo(400);
    assertThat(r.code()).isEqualTo("invalid_payload");
    assertThat(r.body().path("errors").toString()).contains("$.name").contains("$.mobile1")
        .contains("$.salesAreas[1]").contains("unique");
  }

  @Test
  void theRequesterNeverDecidesTheirOwnRequest() {
    JsonNode cr = create(requesterSteward);
    JsonNode s = requesterSteward.post(CR + "/" + cr.path("id").asText() + "/submit", null, ifMatch(cr)).body();
    Http.Res self = requesterSteward.post(CR + "/" + cr.path("id").asText() + "/approve", null, ifMatch(s));
    assertThat(self.status()).isEqualTo(403);
    assertThat(self.code()).isEqualTo("own_request");
    Http.Res notSteward = otherRequester.post(CR + "/" + cr.path("id").asText() + "/approve", null, ifMatch(s));
    assertThat(notSteward.status()).isEqualTo(404); // a requester does not see other people's requests
  }

  @Test
  void rejectNeedsAComment() {
    JsonNode cr = create(requester);
    String id = cr.path("id").asText();
    JsonNode s = requester.post(CR + "/" + id + "/submit", null, ifMatch(cr)).body();
    Http.Res noComment = steward.post(CR + "/" + id + "/reject", Map.of("comment", " "), ifMatch(s));
    assertThat(noComment.status()).isEqualTo(400);
    assertThat(noComment.code()).isEqualTo("comment_required");
    Http.Res rejected = steward.post(CR + "/" + id + "/reject", Map.of("comment", "Duplicate of an existing shop"), ifMatch(s));
    assertThat(rejected.body().path("state").asText()).isEqualTo("Rejected");
    Http.Res again = steward.post(CR + "/" + id + "/approve", null, ifMatch(rejected.body()));
    assertThat(again.status()).isEqualTo(409);
  }

  @Test
  void editsNeedTheCurrentVersionAndOnlyWhileDraft() {
    JsonNode cr = create(requester);
    String id = cr.path("id").asText();
    assertThat(requester.patch(CR + "/" + id, Map.of("priority", "High"), Map.of()).status()).isEqualTo(428);
    JsonNode v2 = requester.patch(CR + "/" + id, Map.of("priority", "High"), ifMatch(cr)).body();
    assertThat(v2.path("version").asInt()).isEqualTo(2);
    Http.Res stale = requester.patch(CR + "/" + id, Map.of("priority", "Low"), ifMatch(cr));
    assertThat(stale.status()).isEqualTo(412);
    Http.Res notMine = otherRequester.patch(CR + "/" + id, Map.of("priority", "Low"), ifMatch(v2));
    assertThat(notMine.status()).isEqualTo(404);
    JsonNode s = requester.post(CR + "/" + id + "/submit", null, ifMatch(v2)).body();
    assertThat(requester.patch(CR + "/" + id, Map.of("priority", "Low"), ifMatch(s)).status()).isEqualTo(409);
    JsonNode w = requester.post(CR + "/" + id + "/withdraw", Map.of("comment", "Not needed"), ifMatch(s)).body();
    assertThat(w.path("state").asText()).isEqualTo("Withdrawn");
  }

  @Test
  void changeAndDeactivateRules() {
    Http.Res change = requester.post(CR, Map.of("type", "Change", "repository", "customer-master",
        "masterId", "GR-C-000184", "payload", Map.of("mobile1", "01112223333")));
    assertThat(change.status()).isEqualTo(201);
    Http.Res noMaster = requester.post(CR, Map.of("type", "Change", "repository", "customer-master",
        "payload", Map.of("mobile1", "01112223333")));
    assertThat(noMaster.code()).isEqualTo("master_id_required");
    Http.Res noReason = requester.post(CR, Map.of("type", "Deactivate", "repository", "customer-master",
        "masterId", "GR-C-000184"));
    assertThat(noReason.code()).isEqualTo("reason_required");
    Http.Res deact = requester.post(CR, Map.of("type", "Deactivate", "repository", "customer-master",
        "masterId", "GR-C-000184", "reason", "Shop closed"));
    assertThat(deact.status()).isEqualTo(201);
  }

  @Test
  void onlyRequestersCreateAndListsAreScoped() {
    Http.Res r = steward.post(CR, Map.of("type", "Create", "repository", "customer-master", "payload",
        Fixtures.validCustomer()));
    assertThat(r.status()).isEqualTo(403);
    JsonNode mine = create(otherRequester);
    JsonNode list = requester.get(CR).body();
    assertThat(list.toString()).doesNotContain(mine.path("id").asText());
    assertThat(steward.get(CR + "?domain=customer").body().toString()).contains(mine.path("id").asText());
    assertThat(requester.get(CR + "?domain=planets").status()).isEqualTo(400);
  }

  @Test
  void goldenReadsNeedTheGoldenStore() {
    // The tests run without Trino: golden reads say so instead of inventing data.
    Http.Res r = requester.get("/api/v1/goldenRecords/customer/GR-C-000184");
    assertThat(r.status()).isEqualTo(503);
    assertThat(requester.get("/api/v1/goldenRecords/customer/not-an-id").status()).isEqualTo(400);
    assertThat(r.raw().headers().firstValue("Content-Type").orElse("")).startsWith("application/problem+json");
  }

  @Test
  void repositoriesAndSchema() {
    JsonNode repos = requester.get("/api/v1/repositories?domain=customer").body();
    assertThat(repos.get(0).path("name").asText()).isEqualTo("customer-master");
    assertThat(requester.get("/api/v1/repositories/nope").status()).isEqualTo(404);
    JsonNode schema = requester.get("/api/v1/schemas/customer").body();
    assertThat(schema.path("$id").asText()).isEqualTo("https://repoio.io/schemas/entity/customer.json");
    JsonNode report = requester.post("/api/v1/customers/validate?partial=true", Map.of("email", "bad")).body();
    assertThat(report.path("valid").asBoolean()).isFalse();
    assertThat(report.path("notes").get(0).asText()).contains("reference data");
  }

  @Test
  void everyDomainTakesRequests() {
    Map<String, Map<String, Object>> payloads = Map.of(
        "vendor-master", Map.of("name", "Al Ahram Paper Mills", "taxNumber", "123456789",
            "banks", List.of(Map.of("bankKey", "NBE", "accountNumber", "1001"))),
        "product-master", Map.of("title", "Arabic Grammar — Grade 4", "isbn", "9789771234567"),
        "author-master", Map.of("name", "Ahmed Khaled Tawfik"),
        "employee-master", Map.of("name", "Mona Saleh", "employeeId", "E-1042"),
        "store-master", Map.of("name", "Nahdet Misr Bookshop Heliopolis", "storeCode", "ST-07"));
    for (Map.Entry<String, Map<String, Object>> e : payloads.entrySet()) {
      Http.Res r = requester.post(CR, Map.of("type", "Create", "repository", e.getKey(), "payload", e.getValue()));
      assertThat(r.status()).as(e.getKey() + " " + r.body()).isEqualTo(201);
      assertThat(r.body().path("domain").asText()).isEqualTo(e.getKey().replace("-master", ""));
    }
    Http.Res bad = requester.post(CR, Map.of("type", "Create", "repository", "product-master",
        "payload", Map.of("title", "x", "isbn", "12")));
    assertThat(bad.status()).isEqualTo(400);
    assertThat(bad.body().toString()).contains("$.isbn");
    Http.Res wrongId = requester.post(CR, Map.of("type", "Change", "repository", "vendor-master",
        "masterId", "GR-C-000184", "payload", Map.of("email", "ap@example.com")));
    assertThat(wrongId.status()).isEqualTo(400);
    assertThat(wrongId.body().toString()).contains("GR-V-");
    Http.Res ok = requester.post(CR, Map.of("type", "Change", "repository", "vendor-master",
        "masterId", "GR-V-000184", "payload", Map.of("email", "ap@ahram-paper.com")));
    assertThat(ok.status()).as(String.valueOf(ok.body())).isEqualTo(201);
  }

  @Test
  void domainContracts() {
    JsonNode list = requester.get("/api/v1/domains").body();
    assertThat(list.size()).isEqualTo(6);
    assertThat(requester.get("/api/v1/repositories?domain=store").body().get(0).path("name").asText())
        .isEqualTo("store-master");
    assertThat(requester.get("/api/v1/schemas/vendor").body().path("$id").asText())
        .isEqualTo("https://repoio.io/schemas/entity/vendor.json");
    assertThat(requester.get("/api/v1/schemas/planets").status()).isEqualTo(404);
    JsonNode resolved = requester.get("/api/v1/schemas/customer?resolved=true").body();
    assertThat(resolved.at("/properties/salesAreas/items/properties/division").isObject()).isTrue();
    assertThat(resolved.at("/properties/address/properties/city").isObject()).isTrue();
    assertThat(resolved.toString()).doesNotContain("../type/");
    JsonNode report = requester.post("/api/v1/entities/employee/validate", Map.of("nameEn", "Mona")).body();
    assertThat(report.path("valid").asBoolean()).isFalse();
    assertThat(requester.get("/api/v1/goldenRecords/vendor/GR-V-000001").status()).isEqualTo(503);
    assertThat(requester.get("/api/v1/goldenRecords/vendor/GR-C-000001").status()).isEqualTo(400);
    assertThat(requester.get("/api/v1/goldenRecords/planets").status()).isEqualTo(404);
  }
}
