package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Re-matching with a model version (openspec/changes/rematch-with-model): what the service records for the stream. */
@ExtendWith(DropwizardExtensionsSupport.class)
class RematchTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");

  @Test
  void aPreviewIsQueuedOncePerDomainAndAppliedOnlyWithThePublishedVersion() throws Exception {
    int port = APP.getLocalPort();
    Http steward = Fixtures.user(port, "STEWARD");
    Http requester = Fixtures.user(port, "REQUESTER");
    String repoId = steward.post("/api/v1/repositories", Map.of("name", "stores-r", "domain", "employee")).body().path("id").asText();
    String modelId = steward.post("/api/v1/models", Map.of("repositoryId", repoId, "name", "Stores")).body().path("id").asText();
    steward.put("/api/v1/models/" + modelId, Map.of("attributes", List.of(attr("store_name", "name"), attr("store_code", "code"))));

    // nothing to re-match with before the attributes have match roles; requesters never start one
    assertThat(steward.post("/api/v1/models/" + modelId + "/rematch", null).body().path("code").asText()).isEqualTo("no_match_rules");
    steward.put("/api/v1/models/" + modelId, Map.of("match", Map.of("roles", Map.of(
        "store_name", Map.of("role", "similar"), "store_code", Map.of("role", "identifier")))));
    assertThat(requester.post("/api/v1/models/" + modelId + "/rematch", null).status()).isEqualTo(403);
    assertThat(steward.get("/api/v1/models/" + modelId + "/rematch").status()).isEqualTo(204);

    // a draft can be previewed; one run per domain at a time
    Http.Res first = steward.post("/api/v1/models/" + modelId + "/rematch", null);
    assertThat(first.status()).as(first.body().toString()).isEqualTo(202);
    assertThat(first.body().path("status").asText()).isEqualTo("queued");
    assertThat(first.body().path("canApply").asBoolean()).isFalse();
    assertThat(steward.post("/api/v1/models/" + modelId + "/rematch", null).status()).isEqualTo(409);
    String runId = first.body().path("id").asText();
    assertThat(steward.post("/api/v1/rematch/" + runId + "/apply", null).body().path("code").asText()).isEqualTo("not_previewed");
    assertThat(steward.post("/api/v1/rematch/" + runId + "/cancel", null).body().path("status").asText()).isEqualTo("cancelled");

    // the stream finishes a preview of the draft: not applicable until that version is published
    String second = steward.post("/api/v1/models/" + modelId + "/rematch", null).body().path("id").asText();
    sql("UPDATE rematch_run SET status = 'done', finished_at = now(), expires_at = now() + interval '7 days', total_records = 10, "
        + "done_records = 10, summary = '{\"total\": {\"before\": 10, \"after\": 8, \"move\": 2, \"retire\": 2}}' WHERE id = '" + second + "'");
    assertThat(steward.get("/api/v1/models/" + modelId + "/rematch").body().path("summary").path("total").path("after").asInt()).isEqualTo(8);
    assertThat(steward.post("/api/v1/rematch/" + second + "/apply", null).body().path("code").asText()).isEqualTo("not_published");
    assertThat(steward.post("/api/v1/models/" + modelId + "/publish", null).status()).isEqualTo(200);
    Http.Res applied = steward.post("/api/v1/rematch/" + second + "/apply", null);
    assertThat(applied.status()).as(applied.body().toString()).isEqualTo(200);
    assertThat(applied.body().path("status").asText()).isEqualTo("apply_requested");
    assertThat(applied.body().path("appliedBy").asText()).isNotBlank();
    assertThat(steward.post("/api/v1/rematch/" + second + "/apply", null).status()).isEqualTo(409);

    // an expired preview is not applied
    sql("UPDATE rematch_run SET status = 'done', expires_at = now() - interval '1 minute' WHERE id = '" + second + "'");
    assertThat(steward.post("/api/v1/rematch/" + second + "/apply", null).body().path("code").asText()).isEqualTo("not_published");
  }

  @Test
  void aDraftIsTrainedOnceAtATimeAndItsWeightsGoWhenItsRolesChange() throws Exception {
    int port = APP.getLocalPort();
    Http steward = Fixtures.user(port, "STEWARD");
    String repoId = steward.post("/api/v1/repositories", Map.of("name", "stores-t", "domain", "vendor")).body().path("id").asText();
    String modelId = steward.post("/api/v1/models", Map.of("repositoryId", repoId, "name", "Vendors")).body().path("id").asText();
    steward.put("/api/v1/models/" + modelId, Map.of("attributes", List.of(attr("vendor_name", "name"), attr("tax_no", "code"))));
    assertThat(steward.post("/api/v1/models/" + modelId + "/train", null).body().path("code").asText()).isEqualTo("no_match_rules");
    Map<String, Object> roles = Map.of("roles", Map.of("vendor_name", Map.of("role", "similar"), "tax_no", Map.of("role", "identifier")));
    steward.put("/api/v1/models/" + modelId, Map.of("match", roles));
    assertThat(steward.get("/api/v1/models/" + modelId + "/train").status()).isEqualTo(204);
    Http.Res t = steward.post("/api/v1/models/" + modelId + "/train", null);
    assertThat(t.status()).as(t.body().toString()).isEqualTo(202);
    assertThat(t.body().path("status").asText()).isEqualTo("queued");
    assertThat(steward.post("/api/v1/models/" + modelId + "/train", null).status()).isEqualTo(409);

    // the stream saves the weights; an edit that keeps roles and attribute types keeps them, a role change clears them
    sql("UPDATE model_training SET status = 'done' WHERE model_id = '" + modelId + "'");
    sql("UPDATE data_model SET match_weights = '{\"prior\": 0.001}' WHERE id = '" + modelId + "'");
    steward.put("/api/v1/models/" + modelId, Map.of("description", "the vendors", "match", roles));
    assertThat(weights(modelId)).contains("prior");
    steward.put("/api/v1/models/" + modelId, Map.of("match", Map.of("roles", Map.of("vendor_name", Map.of("role", "similar")))));
    assertThat(weights(modelId)).isEqualTo("{}");

    // a published version is not trained: its weights are those it was published with
    steward.put("/api/v1/models/" + modelId, Map.of("match", roles));
    assertThat(steward.post("/api/v1/models/" + modelId + "/publish", null).status()).isEqualTo(200);
    assertThat(steward.post("/api/v1/models/" + modelId + "/train", null).body().path("code").asText()).isEqualTo("not_draft");
  }

  private static String weights(String modelId) throws Exception {
    try (Connection c = DriverManager.getConnection(URL, TestDb.PG.getUsername(), TestDb.PG.getPassword());
        Statement s = c.createStatement(); var rs = s.executeQuery("SELECT match_weights::text FROM data_model WHERE id = '" + modelId + "'")) {
      rs.next();
      return rs.getString(1).replace(" ", "");
    }
  }

  private static void sql(String q) throws Exception {
    try (Connection c = DriverManager.getConnection(URL, TestDb.PG.getUsername(), TestDb.PG.getPassword());
        Statement s = c.createStatement()) {
      s.execute(q);
    }
  }

  @Test
  void oneMoveOfAPreviewIsReadOnlyByItsOwnersWhileThePreviewLasts() throws Exception {
    int port = APP.getLocalPort();
    Http steward = Fixtures.user(port, "STEWARD");
    Http requester = Fixtures.user(port, "REQUESTER");
    String repoId = steward.post("/api/v1/repositories", Map.of("name", "moves-r", "domain", "vendor")).body().path("id").asText();
    String modelId = steward.post("/api/v1/models", Map.of("repositoryId", repoId, "name", "Moves")).body().path("id").asText();
    steward.put("/api/v1/models/" + modelId, Map.of("attributes", List.of(attr("vendor_name", "name"), attr("vendor_code", "code")),
        "match", Map.of("roles", Map.of("vendor_name", Map.of("role", "similar"), "vendor_code", Map.of("role", "identifier")))));
    String runId = steward.post("/api/v1/models/" + modelId + "/rematch", null).body().path("id").asText();
    String move = "/api/v1/rematch/" + runId + "/moves?sourceKey=c4c:V-1&from=GR-V-000001&to=GR-V-000002";

    assertThat(requester.get(move).status()).isEqualTo(403);
    assertThat(steward.get("/api/v1/rematch/" + runId + "/moves?sourceKey=no%20key").body().path("code").asText()).isEqualTo("bad_source_key");
    // a queued or cancelled preview has no shadow tables to read
    assertThat(steward.get(move).body().path("code").asText()).isEqualTo("preview_gone");
    steward.post("/api/v1/rematch/" + runId + "/cancel", null);
    assertThat(steward.get(move).status()).isEqualTo(409);
    assertThat(steward.get("/api/v1/rematch/" + java.util.UUID.randomUUID() + "/moves?sourceKey=c4c:V-1").status()).isEqualTo(404);
  }

  private static Map<String, Object> attr(String name, String type) {
    return Map.of("name", name, "en", name, "type", type, "sensitivity", "none");
  }
}
