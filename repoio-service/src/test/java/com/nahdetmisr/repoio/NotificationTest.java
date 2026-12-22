package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Comments on requests and who is told what (openspec/changes/request-comments-notifications). */
@ExtendWith(DropwizardExtensionsSupport.class)
class NotificationTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");
  static final String N = "/api/v1/notifications", CR = "/api/v1/changeRequests/";

  static List<String> kinds(Http u, String group) {
    List<String> out = new java.util.ArrayList<>();
    for (JsonNode x : u.get(N).body()) {
      if (x.path("group").asText().equals(group)) {
        out.add(x.path("kind").asText());
      }
    }
    return out;
  }

  @Test
  void eachPersonSeesTheirOwnTray() {
    int port = APP.getLocalPort();
    Fixtures.repositories(port);
    Http requester = Fixtures.user(port, "REQUESTER"), steward = Fixtures.user(port, "STEWARD"), other = Fixtures.user(port, "STEWARD"),
        stranger = Fixtures.user(port, "REQUESTER");
    Http.Res made = requester.post("/api/v1/changeRequests", Map.of("type", "Deactivate", "repository", "customer-master",
        "masterId", "GR-C-000001", "reason", "closed"));
    assertThat(made.status()).as(made.body().toString()).isEqualTo(201);
    String id = made.body().path("id").asText();
    assertThat(kinds(steward, "needs")).isEmpty();
    assertThat(requester.post(CR + id + "/submit", null, Map.of("If-Match", "\"1\"")).status()).isEqualTo(200);
    assertThat(kinds(steward, "needs")).containsExactly("request");
    assertThat(kinds(other, "needs")).containsExactly("request");
    assertThat(kinds(requester, "needs")).isEmpty();

    assertThat(steward.post(CR + id + "/comments", Map.of("body", " ")).code()).isEqualTo("bad_comment");
    assertThat(steward.post(CR + id + "/comments", Map.of("body", "since when?")).status()).isEqualTo(201);
    assertThat(stranger.get(CR + id + "/comments").status()).isEqualTo(404);
    assertThat(stranger.post(CR + id + "/comments", Map.of("body", "x")).status()).isEqualTo(404);
    assertThat(stranger.get(N).body()).isEmpty();
    assertThat(kinds(steward, "talk")).isEmpty();
    JsonNode told = requester.get(N).body();
    assertThat(told).hasSize(1);
    assertThat(told.get(0).path("about").asText()).isEqualTo("since when?");
    assertThat(told.get(0).path("unread").asBoolean()).isTrue();
    assertThat(requester.post(N + "/read", Map.of("key", told.get(0).path("key").asText())).status()).isEqualTo(204);
    assertThat(requester.get(N).body().get(0).path("unread").asBoolean()).isFalse();
    requester.post(CR + id + "/comments", Map.of("body", "since June"));
    assertThat(kinds(steward, "talk")).containsExactly("comment");
    assertThat(kinds(other, "talk")).isEmpty();

    // decided by one steward: gone from both trays, and the requester is told
    assertThat(steward.post(CR + id + "/approve", null, Map.of("If-Match", "\"2\"")).status()).isEqualTo(200);
    assertThat(kinds(other, "needs")).isEmpty();
    assertThat(kinds(requester, "talk")).containsExactlyInAnyOrder("approved", "comment");
    assertThat(requester.post(N + "/read", Map.of()).status()).isEqualTo(204);
    requester.get(N).body().forEach(x -> assertThat(x.path("unread").asBoolean()).isFalse());
  }

  @Test
  void listsAndTemplatesWaitForTheirReviewer() {
    int port = APP.getLocalPort();
    Fixtures.repositories(port);
    Http author = Fixtures.user(port, "STEWARD"), backup = Fixtures.user(port, "STEWARD");
    String code = RefDataTest.list(author, backup, Map.of());
    author.upload("/api/v1/refdata/lists/" + code + "/upload?commit=true&file=v.csv", "code,name_ar,name_en\n01,\u0627,A\n".getBytes(StandardCharsets.UTF_8), "text/csv");
    assertThat(kinds(backup, "needs")).containsExactly("list");
    assertThat(kinds(author, "needs")).isEmpty();
    String batch = author.get("/api/v1/refdata/lists/" + code).body().path("list").path("open").path("id").asText();
    assertThat(backup.post("/api/v1/refdata/lists/" + code + "/batches/" + batch + "/approve", Map.of()).status()).isEqualTo(200);
    assertThat(kinds(backup, "needs")).isEmpty();
    assertThat(kinds(author, "talk")).containsExactly("listApproved");

    String t = "/api/v1/request-templates/" + author.post("/api/v1/request-templates", Map.of("domain", "customer", "type", "create",
        "body", RequestTemplateTest.body(List.of(Map.of("path", "name"))))).body().path("template").path("id").asText();
    assertThat(author.post(t + "/submit", null).status()).isEqualTo(200);
    assertThat(kinds(backup, "needs")).containsExactly("template");
    backup.post(t + "/reject", Map.of("note", "add the phone"));
    assertThat(kinds(author, "talk")).contains("sentBack");
    author.post(t + "/submit", null);
    backup.post(t + "/approve", null);
    assertThat(kinds(author, "needs")).containsExactly("publish");
  }
}
