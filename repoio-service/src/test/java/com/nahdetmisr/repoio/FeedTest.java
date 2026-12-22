package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Announcements and Feeds: who sees what (openspec/changes/feeds-announcements). */
@ExtendWith(DropwizardExtensionsSupport.class)
class FeedTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");
  static final String F = "/api/v1/feeds", A = "/api/v1/announcements";

  static List<String> keys(Http u, String query) {
    List<String> out = new ArrayList<>();
    u.get(F + query).body().path("items").forEach(x -> out.add(x.path("key").asText()));
    return out;
  }

  static List<String> kinds(Http u) {
    List<String> out = new ArrayList<>();
    u.get("/api/v1/notifications").body().forEach(x -> out.add(x.path("kind").asText()));
    return out;
  }

  static Map<String, Object> announcement(OffsetDateTime from, OffsetDateTime until, boolean publish) {
    Map<String, Object> m = new HashMap<>(Map.of("type", "info", "titleEn", "Hello", "titleAr", "مرحبا", "audience", "all", "pinned", true, "publish", publish));
    if (from != null) {
      m.put("from", from.toString());
    }
    if (until != null) {
      m.put("until", until.toString());
    }
    return m;
  }

  @Test
  void anAnnouncementReachesItsAudienceInItsWindow() {
    int port = APP.getLocalPort();
    Http admin = Fixtures.admin(port), steward = Fixtures.user(port, "STEWARD"), requester = Fixtures.user(port, "REQUESTER");
    OffsetDateTime now = OffsetDateTime.now();
    assertThat(steward.get(A).status()).isEqualTo(403);
    assertThat(steward.post(A, announcement(now, null, true)).status()).isEqualTo(403);
    assertThat(admin.post(A, announcement(null, null, true)).code()).isEqualTo("bad_window");
    assertThat(admin.post(A, announcement(now, now.minusHours(1), false)).code()).isEqualTo("bad_window");

    Http.Res draft = admin.post(A, announcement(null, null, false));
    assertThat(draft.status()).as(draft.body().toString()).isEqualTo(201);
    long id = draft.body().path("id").asLong();
    assertThat(admin.post(A, announcement(now.plusDays(1), null, true)).body().path("state").asText()).isEqualTo("scheduled");
    assertThat(requester.get(A + "/current").body()).isEmpty();

    Map<String, Object> m = announcement(now.minusMinutes(1), now.plusDays(1), true);
    m.put("audience", "role");
    m.put("role", "STEWARD");
    m.put("revision", 1);
    assertThat(admin.put(A + "/" + id, m).body().path("state").asText()).isEqualTo("live");
    assertThat(admin.put(A + "/" + id, m).code()).isEqualTo("stale_version");
    assertThat(steward.get(A + "/current").body()).hasSize(1);
    assertThat(requester.get(A + "/current").body()).isEmpty();
    assertThat(admin.get(A + "/reach?role=STEWARD").body().path("users").asInt()).isPositive();
    assertThat(admin.delete(A + "/" + id).code()).isEqualTo("not_draft");
    assertThat(admin.post(A + "/" + id + "/retire", null).body().path("state").asText()).isEqualTo("retired");
    assertThat(steward.get(A + "/current").body()).isEmpty();
    m.put("audience", "domain");
    assertThat(admin.post(A, m).code()).isEqualTo("domain_grants_later");
  }

  @Test
  void theStreamShowsEachPersonTheirOwn() {
    int port = APP.getLocalPort();
    Fixtures.repositories(port);
    Http requester = Fixtures.user(port, "REQUESTER"), stranger = Fixtures.user(port, "REQUESTER"), steward = Fixtures.user(port, "STEWARD"),
        other = Fixtures.user(port, "STEWARD");
    JsonNode cr = requester.post("/api/v1/changeRequests", Map.of("type", "Deactivate", "repository", "customer-master",
        "masterId", "GR-C-000007", "reason", "closed")).body();
    requester.post("/api/v1/changeRequests/" + cr.path("id").asText() + "/submit", null, Map.of("If-Match", "\"1\""));
    String q = "?q=" + cr.path("crNumber").asText();
    assertThat(keys(requester, q)).hasSize(1);
    assertThat(keys(steward, q)).hasSize(1);
    String event = keys(steward, q).get(0);
    assertThat(keys(stranger, q)).isEmpty();
    assertThat(keys(stranger, "?item=" + event)).isEmpty();
    assertThat(keys(steward, q + "&domain=vendor")).isEmpty();
    assertThat(steward.get(F + "?only=everything").code()).isEqualTo("bad_filter");

    // a post with a mention, a comment, a like: each to the right tray, the mention once
    assertThat(requester.post(F + "/posts", Map.of("domain", "customer", "body", "x")).status()).isEqualTo(403);
    Http.Res post = steward.post(F + "/posts", Map.of("domain", "customer", "body", "Please look, @" + RefDataTest.name(other) + "."));
    assertThat(post.status()).as(post.body().toString()).isEqualTo(201);
    String key = post.body().path("key").asText();
    assertThat(kinds(other)).containsOnlyOnce("feedMention");
    assertThat(steward.get(F + "?item=" + key).body().path("people")).hasSize(1);
    assertThat(other.post(F + "/comments", Map.of("item", key, "body", "done")).status()).isEqualTo(201);
    JsonNode liked = other.put(F + "/likes", Map.of("item", key, "liked", true)).body();
    assertThat(liked.path("likes")).hasSize(1);
    assertThat(kinds(steward)).contains("feedComment", "feedLike");
    long comment = liked.path("comments").get(0).path("id").asLong();
    assertThat(steward.put(F + "/likes", Map.of("item", "comment:" + comment, "liked", true)).body().path("comments").get(0).path("likes")).hasSize(1);
    assertThat(steward.delete(F + "/comments/" + comment).code()).isEqualTo("not_author");
    assertThat(other.post(F + "/comments", Map.of("item", "post:999999", "body", "x")).status()).isEqualTo(404);

    // what is kept per person
    assertThat(steward.put(F + "/preferences", Map.of("domains", List.of("customer"), "records", List.of("GR-C-000007"), "saved", List.of(key))).status()).isEqualTo(204);
    assertThat(keys(steward, "?only=saved")).containsExactly(key);
    assertThat(keys(steward, "?only=following")).contains(event);
    assertThat(keys(other, "?only=saved")).isEmpty();
    assertThat(steward.post(F + "/visited", null).status()).isEqualTo(204);
    other.post(F + "/posts", Map.of("domain", "vendor", "body", "new"));
    assertThat(steward.get(F).body().path("unread").get(0).path("domain").asText()).isEqualTo("vendor");

    // the older page starts where the first one ended
    JsonNode first = steward.get(F).body().path("items").get(0);
    assertThat(keys(steward, "?before=" + java.net.URLEncoder.encode(first.path("at").asText(), java.nio.charset.StandardCharsets.UTF_8)
        + "&beforeKey=" + first.path("key").asText())).doesNotContain(first.path("key").asText()).contains(key);

    // deleting keeps the thread, with its text gone
    assertThat(steward.delete(F + "/posts/" + key.substring(5)).status()).isEqualTo(204);
    JsonNode gone = other.get(F + "?item=" + key).body().path("items").get(0);
    assertThat(gone.path("deleted").asBoolean()).isTrue();
    assertThat(gone.path("body").isNull()).isTrue();
    assertThat(kinds(other)).doesNotContain("feedMention");
    assertThat(Fixtures.admin(port).get("/api/v1/audit?area=setting&q=" + key).body().toString()).contains("feed:post", "feed:delete").doesNotContain("Please look");
  }
}
