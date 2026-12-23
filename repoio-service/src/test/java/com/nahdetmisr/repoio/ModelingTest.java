package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** The user's journey before data arrives (openspec/changes/model-driven-mastering): repository → model → flow. */
@ExtendWith(DropwizardExtensionsSupport.class)
class ModelingTest {
  // its own empty database: the journey starts from nothing, like a first start
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(TestDb.freshDatabase(), "dev", "admin");

  @Test
  void aStewardCreatesARepositoryAModelAndAFlow() {
    int port = APP.getLocalPort();
    Http steward = Fixtures.user(port, "STEWARD");
    Http requester = Fixtures.user(port, "REQUESTER");

    // suggestions come from the contract; a requester may read them
    assertThat(steward.get("/api/v1/repositories").body().size()).isZero();  // the platform starts empty
    JsonNode cat = requester.get("/api/v1/domains/employee/attributes").body();
    assertThat(cat.path("nameAttribute").asText()).isEqualTo("name");
    assertThat(cat.path("attributes").toString()).contains("\"name\":\"name\"").contains("\"type\":\"name\"");

    // only stewards and admins create repositories; names are technical
    assertThat(requester.post("/api/v1/repositories", Map.of("name", "employees-x", "domain", "employee")).status()).isEqualTo(403);
    assertThat(steward.post("/api/v1/repositories", Map.of("name", "Bad Name", "domain", "employee")).status()).isEqualTo(400);
    assertThat(steward.post("/api/v1/repositories", Map.of("name", "employees-x", "domain", "galaxy")).status()).isEqualTo(400);
    Http.Res repo = steward.post("/api/v1/repositories", Map.of("name", "employees-x", "domain", "employee", "displayName", "Employees X"));
    assertThat(repo.status()).isEqualTo(201);
    assertThat(repo.body().path("status").asText()).isEqualTo("draft");
    assertThat(steward.post("/api/v1/repositories", Map.of("name", "employees-x", "domain", "employee")).status()).isEqualTo(409);
    String repoId = repo.body().path("id").asText();
    assertThat(steward.get("/api/v1/repositories/" + repoId).body().path("name").asText()).isEqualTo("employees-x");

    // a model starts empty; its owner defines each attribute and its sensitivity (ADR-0028)
    Http.Res draft = steward.post("/api/v1/models", Map.of("repositoryId", repoId, "name", "Stores"));
    assertThat(draft.status()).isEqualTo(201);
    assertThat(draft.body().path("attributes").size()).isZero();
    String modelId = draft.body().path("id").asText();
    assertThat(draft.body().path("version").asInt()).isEqualTo(1);
    assertThat(requester.put("/api/v1/models/" + modelId, Map.of("attributes", List.of(attr("store_name", "name", "none")))).status())
        .isEqualTo(403);
    Http.Res bad = steward.put("/api/v1/models/" + modelId, Map.of("attributes", List.of(attr("Store Name", "name", "none"),
        attr("master_id", "code", "none"), attr("tax_no", "money", "secret"))));
    assertThat(bad.status()).isEqualTo(400);
    assertThat(bad.body().path("detail").asText()).contains("Technical name").contains("used by the platform")
        .contains("unknown type").contains("unknown sensitivity");
    assertThat(steward.put("/api/v1/models/" + modelId, Map.of("attributes", List.of(attr("store_code", "code", "none")))).status())
        .isEqualTo(200);
    Http.Res noName = steward.post("/api/v1/models/" + modelId + "/publish", null);
    assertThat(noName.status()).isEqualTo(400);
    assertThat(noName.body().path("detail").asText()).contains("name attribute");
    Http.Res typed = steward.put("/api/v1/models/" + modelId, Map.of("attributes", List.of(attr("store_name", "name", "none"),
        attr("store_code", "code", "none"), Map.of("name", "owner_mobile", "en", "Owner mobile", "ar", "موبايل المالك", "type", "phone",
        "sensitivity", "restricted")), "required", List.of("store_code"), "review", 0.97));
    assertThat(typed.status()).as(typed.body().toString()).isEqualTo(200);
    JsonNode mobile = typed.body().path("attributes").get(2);
    assertThat(mobile.path("mask").asText()).isEqualTo("phone");  // the type's default masking rule
    assertThat(typed.body().path("availableComparisons").toString()).contains("name_norm").contains("store_code");
    assertThat(steward.post("/api/v1/models/" + modelId + "/publish", null).body().path("detail").asText()).contains("below");
    steward.put("/api/v1/models/" + modelId, Map.of("review", 0.8));

    // match rules (openspec/changes/match-rules-in-model): checked at publish, kept through edits that do not send them
    Map<String, Object> badRules = Map.of("segmentBy", "store_code", "roles", Map.of(
        "store_code", Map.of("role", "evidence", "compare", "overlap"),
        "owner_mobile", Map.of("role", "similar")));
    assertThat(steward.put("/api/v1/models/" + modelId, Map.of("match", badRules)).status()).isEqualTo(200);
    String why = steward.post("/api/v1/models/" + modelId + "/publish", null).body().path("detail").asText();
    assertThat(why).contains("separator").contains("needs a name or text attribute");
    Map<String, Object> goodRules = Map.of("segmentBy", "store_code",
        "roles", Map.of("store_name", Map.of("role", "similar"), "owner_mobile", Map.of("role", "identifier"),
            "store_code", Map.of("role", "evidence", "compare", "overlap", "separator", "/")),
        "segments", Map.of("01", Map.of("roles", Map.of("owner_mobile", Map.of("role", "identifier")))),
        "stopwords", Map.of("store_name", List.of("مكتبة", "شركة")));
    JsonNode saved = steward.put("/api/v1/models/" + modelId, Map.of("match", goodRules)).body();
    assertThat(saved.path("match").path("roles").path("store_code").path("separator").asText()).isEqualTo("/");
    assertThat(saved.path("match").path("stopwords").path("store_name").size()).isEqualTo(2);
    assertThat(steward.put("/api/v1/models/" + modelId, Map.of("name", "Stores")).body().path("match").path("segmentBy").asText())
        .isEqualTo("store_code");

    // which source wins (openspec/changes/survivorship-per-attribute): checked at publish, kept through other edits
    Map<String, Object> badWinners = Map.of("attributes", Map.of("owner_mobile", Map.of("rule", "longest")),
        "groups", List.of(Map.of("name", "One", "attributes", List.of("store_code"), "rule", "recent")));
    assertThat(steward.put("/api/v1/models/" + modelId, Map.of("survivorship", badWinners)).status()).isEqualTo(200);
    assertThat(steward.post("/api/v1/models/" + modelId + "/publish", null).body().path("detail").asText())
        .contains("owner_mobile: the rule is").contains("two attributes or more");
    steward.put("/api/v1/models/" + modelId, Map.of("survivorship",
        Map.of("attributes", Map.of("owner_mobile", Map.of("rule", "priority", "sources", List.of("excel"))))));
    assertThat(steward.put("/api/v1/models/" + modelId, Map.of("name", "Stores")).body().path("survivorship").path("attributes")
        .path("owner_mobile").path("sources").get(0).asText()).isEqualTo("excel");

    // the flow maps source fields to the model's attributes; deploying needs the name mapped
    Http.Res flow = steward.post("/api/v1/flows", Map.of("repositoryId", repoId, "sourceSystem", "excel",
        "mapping", Map.of("store_code", "Code")));
    assertThat(flow.status()).isEqualTo(201);
    String flowId = flow.body().path("id").asText();
    assertThat(steward.post("/api/v1/flows/" + flowId + "/deploy", null).body().path("detail").asText()).contains("store_name");
    assertThat(steward.put("/api/v1/flows/" + flowId, Map.of("mapping", Map.of("store_name", "Store name", "store_code", "Code"))).status())
        .isEqualTo(200);
    // filters (p1-trial): checked, saved, and kept through edits that do not send them and through deploy
    assertThat(steward.put("/api/v1/flows/" + flowId, Map.of("filters", List.of(Map.of("col", "Type", "op", "like", "val", "x")))).status())
        .isEqualTo(400);
    Http.Res filtered = steward.put("/api/v1/flows/" + flowId, Map.of("filters", List.of(Map.of("col", "Type", "op", "in", "val", "02, 03"))));
    assertThat(filtered.status()).isEqualTo(200);
    assertThat(steward.put("/api/v1/flows/" + flowId, Map.of("name", "Excel stores")).body().path("filters").get(0).path("val").asText())
        .isEqualTo("02, 03");
    // a source whose flow came after the model is in the model's order at once, last
    assertThat(steward.get("/api/v1/models/" + modelId).body().path("sourcePriority").toString()).isEqualTo("[\"excel\"]");
    JsonNode deployed = steward.post("/api/v1/flows/" + flowId + "/deploy", null).body();
    assertThat(deployed.path("status").asText()).isEqualTo("deployed");
    assertThat(deployed.path("filters").get(0).path("op").asText()).isEqualTo("in");

    assertThat(steward.get("/api/v1/repositories/employees-x/schema").status()).isEqualTo(404);  // nothing published yet
    Http.Res published = steward.post("/api/v1/models/" + modelId + "/publish", null);
    assertThat(published.status()).as(published.body().toString()).isEqualTo(200);
    assertThat(published.body().path("status").asText()).isEqualTo("published");
    JsonNode active = steward.get("/api/v1/repositories/employees-x").body();
    assertThat(active.path("status").asText()).isEqualTo("active");
    assertThat(active.path("modelId").asText()).isEqualTo(modelId);
    assertThat(steward.put("/api/v1/models/" + modelId, Map.of("name", "x")).status()).isEqualTo(409);

    // the repository's contract comes from its model
    JsonNode schema = requester.get("/api/v1/repositories/employees-x/schema").body();
    assertThat(schema.path("required").toString()).isEqualTo("[\"store_name\",\"store_code\"]");
    assertThat(schema.path("properties").path("owner_mobile").path("x-classification").asText()).isEqualTo("restricted");
    assertThat(schema.path("properties").path("owner_mobile").path("x-title-ar").asText()).isEqualTo("موبايل المالك");
    assertThat(schema.path("properties").has("name")).isFalse();  // only the model's attributes

    // version 2 lowers a sensitivity: the publish says so in the audit log
    Http.Res v2 = steward.post("/api/v1/models", Map.of("repositoryId", repoId, "name", "Stores", "review", 0.8,
        "attributes", List.of(attr("store_name", "name", "none"), attr("store_code", "code", "none"),
            Map.of("name", "owner_mobile", "type", "phone", "sensitivity", "confidential"))));
    assertThat(v2.status()).as(v2.body().toString()).isEqualTo(201);
    assertThat(steward.post("/api/v1/models/" + v2.body().path("id").asText() + "/publish", null).status()).isEqualTo(200);

    // one receiving repository per domain for now
    Http.Res second = steward.post("/api/v1/repositories", Map.of("name", "employees-y", "domain", "employee"));
    Http.Res m2 = steward.post("/api/v1/models", Map.of("repositoryId", second.body().path("id").asText(), "name", "Y",
        "attributes", List.of("name")));
    Http.Res refused = steward.post("/api/v1/models/" + m2.body().path("id").asText() + "/publish", null);
    assertThat(refused.status()).isEqualTo(409);
    assertThat(refused.body().path("code").asText()).isEqualTo("domain_has_receiving_repository");

    // source tables: stewards only; nothing ingested in this database yet
    assertThat(requester.get("/api/v1/domains/product/source-tables").status()).isEqualTo(403);
    assertThat(steward.get("/api/v1/domains/product/source-tables").body().size()).isZero();

    // every change is in the audit log
    String audit = Fixtures.admin(port).get("/api/v1/audit?area=setting").body().toString();  // the audit log is for admins
    assertThat(audit).contains("repository:create").contains("model:publish").contains("flow:deploy")
        .contains("owner_mobile restricted → confidential");

    // an older client sends attribute names (or contract paths): each takes the suggestion of the same name
    String oldRepo = steward.post("/api/v1/repositories", Map.of("name", "vendors-old", "domain", "vendor")).body().path("id").asText();
    Http.Res m = steward.post("/api/v1/models", Map.of("repositoryId", oldRepo, "name", "Old", "attributes", List.of("name", "address.stateId")));
    assertThat(m.status()).as(m.body().toString()).isEqualTo(201);
    assertThat(m.body().path("attributes").get(0).path("type").asText()).isEqualTo("name");
    assertThat(m.body().path("attributes").get(1).path("name").asText()).isEqualTo("state_id");
  }

  private static Map<String, Object> attr(String name, String type, String sensitivity) {
    return Map.of("name", name, "en", name, "type", type, "sensitivity", sensitivity);
  }
}
