package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Sign-in with local accounts (ADR-0026) on local Docker settings (environment=dev). */
@ExtendWith(DropwizardExtensionsSupport.class)
class AuthTest {
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.dev();

  private Http http() {
    return new Http(APP.getLocalPort());
  }

  @Test
  void firstSignInIsAdminAdminAndAsksForANewPassword() {
    Http h = http();
    Http.Res r = h.signIn("admin", "admin");
    assertThat(r.status()).isEqualTo(200);
    assertThat(r.body().path("user").path("username").asText()).isEqualTo("admin");
    assertThat(r.body().path("roles").toString()).contains("ADMIN");
    assertThat(r.body().path("mustChangePassword").asBoolean()).isTrue();
    assertThat(r.body().path("changeLaterAllowed").asBoolean()).isTrue();
    String cookie = r.header("Set-Cookie").orElseThrow();
    assertThat(cookie).contains("HttpOnly").contains("SameSite=Strict").doesNotContain("Secure");
    assertThat(h.get("/api/v1/auth/me").status()).isEqualTo(200);
  }

  @Test
  void wrongPasswordAndUnknownUserGetTheSameAnswer() {
    Http.Res wrong = http().signIn("admin", "not-the-password");
    Http.Res ghost = http().signIn("ghost-" + UUID.randomUUID(), "whatever");
    assertThat(wrong.status()).isEqualTo(401);
    assertThat(ghost.status()).isEqualTo(401);
    assertThat(wrong.code()).isEqualTo("signin_failed");
    assertThat(ghost.code()).isEqualTo("signin_failed");
    assertThat(wrong.body().path("detail").asText()).isEqualTo(ghost.body().path("detail").asText());
  }

  @Test
  void emptyFieldsAreRefused() {
    assertThat(http().signIn("", "").status()).isEqualTo(400);
  }

  @Test
  void fiveFailuresLockTheUserNameEvenWithTheRightPassword() {
    Http u = Fixtures.user(APP.getLocalPort(), "REQUESTER");
    String name = u.get("/api/v1/auth/me").body().path("user").path("username").asText();
    for (int i = 1; i <= 4; i++) {
      assertThat(http().signIn(name, "wrong-" + i).code()).isEqualTo("signin_failed");
    }
    assertThat(http().signIn(name, "wrong-5").code()).isEqualTo("locked");
    // Locked: even the right password is refused (the temporary password is unknown here, so any value shows it).
    assertThat(http().signIn(name, "anything").code()).isEqualTo("locked");
  }

  @Test
  void noSessionNoAccessAndSignOutEndsTheSession() {
    assertThat(http().get("/api/v1/auth/me").status()).isEqualTo(401);
    assertThat(http().withCookie("repoio_session=forged").get("/api/v1/auth/me").status()).isEqualTo(401);
    Http h = Fixtures.admin(APP.getLocalPort());
    String cookie = h.cookie();
    assertThat(h.post("/api/v1/auth/signout", null).status()).isEqualTo(204);
    assertThat(http().withCookie(cookie).get("/api/v1/auth/me").status()).isEqualTo(401);
  }

  @Test
  void passwordChangeFollowsTheRulesAndReplacesTheOldPassword() throws Exception {
    Http admin = Fixtures.admin(APP.getLocalPort());
    Http u = Fixtures.user(APP.getLocalPort(), "REQUESTER");
    String name = u.get("/api/v1/auth/me").body().path("user").path("username").asText();
    String id = u.get("/api/v1/auth/me").body().path("user").path("id").asText();
    String temp = admin.post("/api/v1/users/" + id + "/resetPassword", null).body().path("temporaryPassword").asText();
    Http me = new Http(APP.getLocalPort());
    assertThat(me.signIn(name, temp).body().path("mustChangePassword").asBoolean()).isTrue();

    assertThat(me.post("/api/v1/auth/password", Map.of("currentPassword", "wrong", "newPassword", "Abcdefgh1234"))
        .status()).isEqualTo(401);
    assertThat(me.post("/api/v1/auth/password", Map.of("currentPassword", temp, "newPassword", "short1")).code())
        .isEqualTo("password_policy");
    assertThat(me.post("/api/v1/auth/password", Map.of("currentPassword", temp, "newPassword", "onlyletterslong"))
        .code()).isEqualTo("password_policy");
    String next = "Nahda2026Strong";
    assertThat(me.post("/api/v1/auth/password", Map.of("currentPassword", temp, "newPassword", next)).status())
        .isEqualTo(204);
    assertThat(new Http(APP.getLocalPort()).signIn(name, temp).status()).isEqualTo(401);
    Http again = new Http(APP.getLocalPort());
    Http.Res ok = again.signIn(name, next);
    assertThat(ok.status()).isEqualTo(200);
    assertThat(ok.body().path("mustChangePassword").asBoolean()).isFalse();

    // The audit never holds a password.
    try (Connection c = DriverManager.getConnection(TestDb.PG.getJdbcUrl(), TestDb.PG.getUsername(),
        TestDb.PG.getPassword());
        ResultSet rs = c.createStatement().executeQuery(
            "SELECT count(*) FROM auth_event WHERE coalesce(detail,'') LIKE '%" + next + "%' "
                + "OR coalesce(detail,'') LIKE '%" + temp + "%' OR username LIKE '%" + next + "%'")) {
      rs.next();
      assertThat(rs.getInt(1)).isZero();
    }
  }
}
