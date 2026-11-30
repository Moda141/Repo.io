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

    // the catalogue comes from the contract; a requester may read it
    assertThat(steward.get("/api/v1/repositories").body().size()).isZero();  // the platform starts empty
    JsonNode cat = requester.get("/api/v1/domains/store/attributes").body();
    assertThat(cat.path("nameAttribute").asText()).isEqualTo("name");
    assertThat(cat.path("attributes").toString()).contains("\"path\":\"name\"");

    // only stewards and admins create repositories; names are technical
    assertThat(requester.post("/api/v1/repositories", Map.of("name", "stores-x", "domain", "store")).status()).isEqualTo(403);
    assertThat(steward.post("/api/v1/repositories", Map.of("name", "Bad Name", "domain", "store")).status()).isEqualTo(400);
    assertThat(steward.post("/api/v1/repositories", Map.of("name", "stores-x", "domain", "galaxy")).status()).isEqualTo(400);
    Http.Res repo = steward.post("/api/v1/repositories", Map.of("name", "stores-x", "domain", "store", "displayName", "Stores X"));
    assertThat(repo.status()).isEqualTo(201);
    assertThat(repo.body().path("status").asText()).isEqualTo("draft");
    assertThat(steward.post("/api/v1/repositories", Map.of("name", "stores-x", "domain", "store")).status()).isEqualTo(409);
    String repoId = repo.body().path("id").asText();
    assertThat(steward.get("/api/v1/repositories/" + repoId).body().path("name").asText()).isEqualTo("stores-x");

    // a model picks contract attributes only; a draft changes, a published version does not
    assertThat(steward.post("/api/v1/models", Map.of("repositoryId", repoId, "name", "M", "attributes", List.of("name", "shoeSize")))
        .status()).isEqualTo(400);
    Http.Res draft = steward.post("/api/v1/models", Map.of("repositoryId", repoId, "name", "Stores", "attributes", List.of("storeCode")));
    assertThat(draft.status()).isEqualTo(201);
    String modelId = draft.body().path("id").asText();
    assertThat(draft.body().path("version").asInt()).isEqualTo(1);
    Http.Res noName = steward.post("/api/v1/models/" + modelId + "/publish", null);
    assertThat(noName.status()).isEqualTo(400);
    assertThat(noName.body().path("detail").asText()).contains("name attribute");
    assertThat(steward.put("/api/v1/models/" + modelId, Map.of("attributes", List.of("name", "storeCode"), "required", List.of("storeCode"),
        "review", 0.97)).status()).isEqualTo(200);
    assertThat(steward.post("/api/v1/models/" + modelId + "/publish", null).body().path("detail").asText()).contains("below");
    steward.put("/api/v1/models/" + modelId, Map.of("review", 0.8));

    // the flow maps source fields; deploying needs the name mapped
    Http.Res flow = steward.post("/api/v1/flows", Map.of("repositoryId", repoId, "sourceSystem", "excel",
        "mapping", Map.of("storeCode", "Code")));
    assertThat(flow.status()).isEqualTo(201);
    String flowId = flow.body().path("id").asText();
    assertThat(steward.post("/api/v1/flows/" + flowId + "/deploy", null).status()).isEqualTo(400);
    assertThat(steward.put("/api/v1/flows/" + flowId, Map.of("mapping", Map.of("name", "Store name", "storeCode", "Code"))).status())
        .isEqualTo(200);
    assertThat(steward.post("/api/v1/flows/" + flowId + "/deploy", null).body().path("status").asText()).isEqualTo("deployed");

    Http.Res published = steward.post("/api/v1/models/" + modelId + "/publish", null);
    assertThat(published.status()).as(published.body().toString()).isEqualTo(200);
    assertThat(published.body().path("status").asText()).isEqualTo("published");
    JsonNode active = steward.get("/api/v1/repositories/stores-x").body();
    assertThat(active.path("status").asText()).isEqualTo("active");
    assertThat(active.path("modelId").asText()).isEqualTo(modelId);
    assertThat(steward.put("/api/v1/models/" + modelId, Map.of("name", "x")).status()).isEqualTo(409);

    // one receiving repository per domain for now
    Http.Res second = steward.post("/api/v1/repositories", Map.of("name", "stores-y", "domain", "store"));
    Http.Res m2 = steward.post("/api/v1/models", Map.of("repositoryId", second.body().path("id").asText(), "name", "Y",
        "attributes", List.of("name")));
    Http.Res refused = steward.post("/api/v1/models/" + m2.body().path("id").asText() + "/publish", null);
    assertThat(refused.status()).isEqualTo(409);
    assertThat(refused.body().path("code").asText()).isEqualTo("domain_has_receiving_repository");

    // every change is in the audit log
    String audit = Fixtures.admin(port).get("/api/v1/audit?area=setting").body().toString();  // the audit log is for admins
    assertThat(audit).contains("repository:create").contains("model:publish").contains("flow:deploy");
  }
}
