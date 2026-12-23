package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.sql.Connection;
import java.sql.DriverManager;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** System configuration and locking a user (openspec/changes/system-settings). */
@ExtendWith(DropwizardExtensionsSupport.class)
class SystemSettingsTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");
  static final String S = "/api/v1/system-settings";

  @Test
  void settingsAreReadChangedBoundedAndAudited() throws Exception {
    int port = APP.getLocalPort();
    Http admin = Fixtures.admin(port);
    Http.Res r = admin.get(S);
    assertThat(r.body().path("backup").path("enabled").asBoolean()).isTrue();
    assertThat(r.body().path("backup").path("copies").asInt()).isEqualTo(14);
    assertThat(admin.put(S + "/backup", Map.of("enabled", false, "copies", 3)).status()).isEqualTo(200);
    assertThat(admin.get(S).body().path("backup").path("enabled").asBoolean()).isFalse();
    assertThat(admin.put(S + "/backup", Map.of("enabled", true, "copies", 0)).code()).isEqualTo("out_of_range");
    assertThat(admin.put(S + "/backup", Map.of("enabled", true)).code()).isEqualTo("values_required");
    assertThat(admin.put(S + "/session", Map.of("idleMinutes", 4, "absoluteHours", 12)).code()).isEqualTo("out_of_range");
    assertThat(admin.get("/api/v1/audit?area=setting&q=backup").body().get(0).path("detail").asText()).contains("\"copies\":3");
    // the same read with its filters in the body (openspec/changes/opaque-console-links §3), under the same roles
    assertThat(admin.post("/api/v1/audit:search", Map.of("area", "setting", "q", "backup")).body()).isEqualTo(admin.get("/api/v1/audit?area=setting&q=backup").body());
    assertThat(admin.post("/api/v1/audit:search", java.util.List.of(1)).code()).isEqualTo("bad_search");
    assertThat(new Http(port).post("/api/v1/audit:search", Map.of("q", "x")).status()).isEqualTo(401);
    Http steward = Fixtures.user(port, "STEWARD");
    assertThat(steward.post(S + ":search", Map.of()).status()).isEqualTo(403);
    assertThat(steward.get(S).status()).isEqualTo(403);
    assertThat(steward.put(S + "/backup", Map.of("enabled", true, "copies", 3)).status()).isEqualTo(403);
    // an idle session older than the new setting ends
    assertThat(admin.put(S + "/session", Map.of("idleMinutes", 5, "absoluteHours", 8)).status()).isEqualTo(200);
    String id = steward.get("/api/v1/auth/me").body().path("user").path("id").asText();
    try (Connection c = DriverManager.getConnection(URL, TestDb.PG.getUsername(), TestDb.PG.getPassword()); var st = c.createStatement()) {
      st.executeUpdate("UPDATE app_session SET last_seen_at = now() - interval '6 minutes' WHERE user_id = '" + id + "'");
    }
    assertThat(steward.get("/api/v1/auth/me").status()).isEqualTo(401);
  }

  @Test
  void aLockedUserIsOutUntilUnlocked() {
    int port = APP.getLocalPort();
    Http admin = Fixtures.admin(port);
    Http u = Fixtures.user(port, "REQUESTER");
    String id = u.get("/api/v1/auth/me").body().path("user").path("id").asText();
    String name = u.get("/api/v1/auth/me").body().path("user").path("username").asText();
    assertThat(admin.post("/api/v1/users/" + id + "/lock", Map.of("reason", " ")).code()).isEqualTo("reason_required");
    assertThat(admin.post("/api/v1/users/" + id + "/lock", Map.of("reason", "left the project")).status()).isEqualTo(200);
    assertThat(u.get("/api/v1/auth/me").status()).isEqualTo(401);
    String temp = admin.post("/api/v1/users/" + id + "/resetPassword", null).body().path("temporaryPassword").asText();
    assertThat(new Http(port).signIn(name, temp).status()).isEqualTo(401);
    assertThat(admin.post("/api/v1/users/" + id + "/unlock", null).status()).isEqualTo(200);
    assertThat(new Http(port).signIn(name, temp).status()).isEqualTo(200);
    String me = admin.get("/api/v1/auth/me").body().path("user").path("id").asText();
    assertThat(admin.post("/api/v1/users/" + me + "/lock", Map.of("reason", "x")).code()).isEqualTo("own_account");
    assertThat(Fixtures.user(port, "STEWARD").post("/api/v1/users/" + id + "/lock", Map.of("reason", "x")).status()).isEqualTo(403);
  }
}
