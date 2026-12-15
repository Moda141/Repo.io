package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Saved list views (openspec/changes/saved-list-views): private to their owner, replaced by name, bounded. */
@ExtendWith(DropwizardExtensionsSupport.class)
class ViewTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");

  @Test
  void aViewIsTheOwnersOnly() {
    int port = APP.getLocalPort();
    Http steward = Fixtures.user(port, "STEWARD");
    Http requester = Fixtures.user(port, "REQUESTER");
    Map<String, Object> state = Map.of("tab", "mine", "f", Map.of("status", "review"));
    Http.Res made = steward.post("/api/v1/ui-views", Map.of("page", "openRequests", "name", "My reviews", "state", state));
    assertThat(made.status()).as(made.body().toString()).isEqualTo(200);
    String id = made.body().path("id").asText();
    assertThat(made.body().path("state").path("f").path("status").asText()).isEqualTo("review");
    // the same name on the same page replaces it
    Http.Res again = steward.post("/api/v1/ui-views", Map.of("page", "openRequests", "name", "My reviews", "state", Map.of("tab", "all")));
    assertThat(again.body().path("id").asText()).isEqualTo(id);
    assertThat(steward.get("/api/v1/ui-views?page=openRequests").body()).hasSize(1);
    assertThat(steward.get("/api/v1/ui-views?page=openRequests").body().get(0).path("state").path("tab").asText()).isEqualTo("all");
    // another page, another list
    assertThat(steward.get("/api/v1/ui-views?page=goldenRecords").body()).isEmpty();
    // another user sees none of them and cannot delete them
    assertThat(requester.get("/api/v1/ui-views?page=openRequests").body()).isEmpty();
    assertThat(requester.delete("/api/v1/ui-views/" + id).status()).isEqualTo(404);
    // the owner deletes it
    assertThat(steward.delete("/api/v1/ui-views/" + id).status()).isEqualTo(204);
    assertThat(steward.get("/api/v1/ui-views?page=openRequests").body()).isEmpty();
    // signed out: nothing
    assertThat(new Http(port).get("/api/v1/ui-views?page=openRequests").status()).isEqualTo(401);
  }

  @Test
  void aViewIsBounded() {
    Http steward = Fixtures.user(APP.getLocalPort(), "STEWARD");
    assertThat(steward.post("/api/v1/ui-views", Map.of("page", "../x", "name", "a", "state", Map.of())).status()).isEqualTo(400);
    assertThat(steward.post("/api/v1/ui-views", Map.of("page", "jobRuns", "name", " ", "state", Map.of())).status()).isEqualTo(400);
    assertThat(steward.post("/api/v1/ui-views", Map.of("page", "jobRuns", "name", "x".repeat(61), "state", Map.of())).status()).isEqualTo(400);
    assertThat(steward.post("/api/v1/ui-views", Map.of("page", "jobRuns", "name", "a", "state", "text")).status()).isEqualTo(400);
    assertThat(steward.post("/api/v1/ui-views", Map.of("page", "jobRuns", "name", "a", "state", Map.of("q", "x".repeat(9000)))).status()).isEqualTo(400);
    assertThat(steward.get("/api/v1/ui-views").status()).isEqualTo(400);
    for (int i = 0; i < 50; i++) {
      assertThat(steward.post("/api/v1/ui-views", Map.of("page", "jobRuns", "name", "v" + i, "state", Map.of())).status()).isEqualTo(200);
    }
    assertThat(steward.post("/api/v1/ui-views", Map.of("page", "jobRuns", "name", "one more", "state", Map.of())).status()).isEqualTo(409);
    // replacing one of the fifty is still allowed
    assertThat(steward.post("/api/v1/ui-views", Map.of("page", "jobRuns", "name", "v3", "state", Map.of("q", "x"))).status()).isEqualTo(200);
  }
}
