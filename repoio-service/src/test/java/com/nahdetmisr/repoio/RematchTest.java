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

  private static void sql(String q) throws Exception {
    try (Connection c = DriverManager.getConnection(URL, TestDb.PG.getUsername(), TestDb.PG.getPassword());
        Statement s = c.createStatement()) {
      s.execute(q);
    }
  }

  private static Map<String, Object> attr(String name, String type) {
    return Map.of("name", name, "en", name, "type", type, "sensitivity", "none");
  }
}
