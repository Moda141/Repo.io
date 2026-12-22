package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** A template from its first draft to a request made from it (openspec/changes/request-templates). */
@ExtendWith(DropwizardExtensionsSupport.class)
class RequestTemplateTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");
  static final String T = "/api/v1/request-templates";

  static Map<String, Object> body(List<Map<String, Object>> fields) {
    return Map.of("en", "New customer", "ar", "عميل جديد", "target", "c4c", "sections", List.of(Map.of("id", "s1", "en", "Data", "ar", "البيانات", "fields", fields)),
        "settings", Map.of("matchCheck", true, "matchFields", List.of("name")),
        "customFields", List.of(Map.of("key", "source_note", "en", "Note", "ar", "ملاحظة", "type", "text")));
  }

  @Test
  void fromDraftToRequest() {
    int port = APP.getLocalPort();
    Fixtures.repositories(port);
    Http author = Fixtures.user(port, "STEWARD"), reviewer = Fixtures.user(port, "STEWARD"), requester = Fixtures.user(port, "REQUESTER");
    // nothing ships
    assertThat(author.get(T).body()).isEmpty();

    Http.Res made = author.post(T, Map.of("domain", "customer", "type", "create", "body", body(List.of(Map.of("path", "ghost")))));
    assertThat(made.status()).as(made.body().toString()).isEqualTo(201);
    String id = made.body().path("template").path("id").asText();
    assertThat(id).isEqualTo("TPL_CUSTOMER_CREATE");
    assertThat(made.body().path("problems").toString()).contains("ghost", "missingRequired");
    assertThat(author.post(T + "/" + id + "/submit", null).code()).isEqualTo("template_problems");
    assertThat(requester.get(T).body()).isEmpty();
    assertThat(requester.get(T + "/" + id).status()).isEqualTo(404);

    Map<String, Object> good = body(List.of(Map.of("path", "name"), Map.of("path", "c:source_note", "required", true)));
    assertThat(author.put(T + "/" + id + "/draft", Map.of("revision", 1, "body", good)).body().path("problems")).isEmpty();
    assertThat(author.put(T + "/" + id + "/draft", Map.of("revision", 1, "body", good)).code()).isEqualTo("stale_version");
    assertThat(author.post(T + "/" + id + "/submit", null).status()).isEqualTo(200);
    assertThat(author.post(T + "/" + id + "/approve", null).code()).isEqualTo("own_template");
    assertThat(reviewer.post(T + "/" + id + "/reject", Map.of("note", "")).code()).isEqualTo("note_required");
    assertThat(author.post(T + "/" + id + "/publish", null).code()).isEqualTo("wrong_state");
    assertThat(reviewer.post(T + "/" + id + "/approve", null).status()).isEqualTo(200);
    assertThat(author.post(T + "/" + id + "/publish", null).body().path("template").path("published").path("version").asInt()).isEqualTo(1);

    JsonNode seen = requester.get(T).body();
    assertThat(seen).hasSize(1);
    assertThat(seen.get(0).path("open").isNull()).isTrue();
    assertThat(requester.post(T + "/" + id + "/check", Map.of("payload", Map.of(), "custom", Map.of())).body().path("errors")).hasSize(2);

    // a request is checked against the published version, in the model's names, without the domain contract's sales areas
    Map<String, Object> cr = new java.util.HashMap<>(Map.of("type", "Create", "repository", "customer-master", "template", id,
        "payload", Map.of("name", "مكتبة الشروق"), "custom", Map.of()));
    assertThat(requester.post("/api/v1/changeRequests", cr).code()).isEqualTo("invalid_payload");
    cr.put("custom", Map.of("source_note", "met at the fair"));
    Http.Res r = requester.post("/api/v1/changeRequests", cr);
    assertThat(r.status()).as(r.body().toString()).isEqualTo(201);
    assertThat(r.body().path("templateVersion").asInt()).isEqualTo(1);
    assertThat(r.body().path("custom").path("source_note").asText()).isEqualTo("met at the fair");
    assertThat(requester.post("/api/v1/changeRequests/" + r.body().path("id").asText() + "/submit", null, Map.of("If-Match", "\"1\"")).status()).isEqualTo(200);
    cr.put("type", "Change");
    cr.put("masterId", "GR-C-000001");
    assertThat(requester.post("/api/v1/changeRequests", cr).code()).isEqualTo("template_mismatch");

    // the next version leaves the published one in place; an archived template takes no new requests
    assertThat(reviewer.post(T + "/" + id + "/draft", null).body().path("template").path("open").path("version").asInt()).isEqualTo(2);
    assertThat(author.delete(T + "/" + id + "/draft").status()).isEqualTo(204);
    assertThat(author.get(T + "/" + id).body().path("template").path("requests").asInt()).isEqualTo(1);
    assertThat(author.put(T + "/" + id + "/archived", true).status()).isEqualTo(200);
    assertThat(requester.get(T).body()).isEmpty();
    cr.put("type", "Create");
    cr.remove("masterId");
    assertThat(requester.post("/api/v1/changeRequests", cr).code()).isEqualTo("template_not_published");
    assertThat(requester.post(T, Map.of("domain", "customer", "type", "create", "body", good)).status()).isEqualTo(403);
    assertThat(author.post(T, Map.of("domain", "customer", "type", "sensitive", "body", good)).code()).isEqualTo("unknown_type");
  }
}
