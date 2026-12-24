package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** The cycle of a user (openspec/changes/user-lifecycle). */
@ExtendWith(DropwizardExtensionsSupport.class)
class UserLifecycleTest {
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.dev();
  private static final String SYSTEM = "00000000-0000-0000-0000-00000000c0de";  // V2

  private final Http admin = Fixtures.admin(APP.getLocalPort());

  private JsonNode create() {
    String t = UUID.randomUUID().toString().substring(0, 8);
    Http.Res r = admin.post("/api/v1/users", Map.of("employee_id", "L-" + t, "name_en", "Test " + t, "email", "life." + t + "@example.com"));
    assertThat(r.status()).isEqualTo(201);
    return r.body().path("user");
  }

  @Test
  void thePlatformsOwnAccountIsNoUser() {
    assertThat(admin.get("/api/v1/users").body().toString()).doesNotContain("repoio-system");
    assertThat(admin.post("/api/v1/users/" + SYSTEM + "/unlock", null).status()).isEqualTo(404);
    assertThat(admin.post("/api/v1/users/" + SYSTEM + "/resetPassword", null).status()).isEqualTo(404);
    assertThat(admin.put("/api/v1/users/" + SYSTEM + "/roles", Map.of("roles", List.of("ADMIN"))).status()).isEqualTo(404);
    assertThat(admin.put("/api/v1/users/" + SYSTEM, Map.of("name_en", "X")).status()).isEqualTo(404);
  }

  @Test
  void aProfileIsCorrectedAndAudited() {
    JsonNode u = create();
    String path = "/api/v1/users/" + u.path("id").asText();
    Http.Res r = admin.put(path, Map.of("name_ar", "اسم جديد", "mobile", "01001110001", "email", "other@example.com", "employee_id", "Z"));
    assertThat(r.status()).isEqualTo(200);
    assertThat(r.body().path("displayNameAr").asText()).isEqualTo("اسم جديد");
    assertThat(r.body().path("displayName").asText()).as("left out, so kept").isEqualTo(u.path("displayName").asText());
    assertThat(r.body().path("email").asText()).isEqualTo(u.path("email").asText());
    assertThat(r.body().path("employeeId").asText()).isEqualTo(u.path("employeeId").asText());
    String history = admin.get(path + "/history").body().toString();
    assertThat(history).contains("profile").contains("mobile, name_ar").doesNotContain("01001110001");
  }

  @Test
  void aStewardSeesColleaguesWithoutTheirPrivateDetails() {
    JsonNode u = create();
    String path = "/api/v1/users/" + u.path("id").asText(), name = u.path("username").asText();
    admin.put(path, Map.of("mobile", "01001110001"));
    assertThat(admin.post(path + "/lock", Map.of("reason", "left the team")).status()).isEqualTo(200);
    Http steward = Fixtures.user(APP.getLocalPort(), "STEWARD");
    assertThat(steward.get("/api/v1/users/directory").body().toString()).as("not to be picked").doesNotContain(name);
    String all = steward.get("/api/v1/users/directory?all=true").body().toString();
    assertThat(all).contains(name).contains("\"active\":false").doesNotContain("01001110001").doesNotContain("left the team").doesNotContain("repoio-system");
  }

  @Test
  void aBadProfileIsRefused() {
    String path = "/api/v1/users/" + create().path("id").asText();
    assertThat(admin.put(path, Map.of("name_en", "")).status()).as("no name left").isEqualTo(400);
    assertThat(admin.put(path, Map.of("mobile", "abc")).body().path("errors").get(0).path("messageAr").asText()).isNotBlank();
    assertThat(Fixtures.user(APP.getLocalPort(), "STEWARD").put(path, Map.of("name_en", "X")).status()).isEqualTo(403);
  }
}
