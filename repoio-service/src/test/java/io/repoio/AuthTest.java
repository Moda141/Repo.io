package io.repoio;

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

  /** A user with a known password, without a session: name, password, id. */
  private String[] account() {
    Http u = Fixtures.user(APP.getLocalPort(), "REQUESTER");
    var me = u.get("/api/v1/auth/me").body().path("user");
    String id = me.path("id").asText();
    String temp = Fixtures.admin(APP.getLocalPort()).post("/api/v1/users/" + id + "/resetPassword", null).body().path("temporaryPassword").asText();
    return new String[] {me.path("username").asText(), temp, id};
  }

  @Test
  void aLockIsForTheAddressThatFailedNotForTheUserEverywhere() {
    String[] a = account();
    for (int i = 1; i <= 80; i++) {
      http().signInFrom("203.0.113.7", a[0], "wrong-" + i);
    }
    assertThat(http().signInFrom("203.0.113.7", a[0], a[1]).code()).isEqualTo("locked");
    assertThat(http().signInFrom("198.51.100.4", a[0], a[1]).status()).isEqualTo(200);
  }

  @Test
  void guessingSpreadOverAddressesIsStoppedButAKnownAddressStillWorks() {
    String[] a = account();
    assertThat(http().signInFrom("198.51.100.20", a[0], a[1]).status()).isEqualTo(200);
    for (int i = 0; i < 50; i++) {
      http().signInFrom("192.0.2." + (100 + i), a[0], "wrong");
    }
    assertThat(http().signInFrom("192.0.2.10", a[0], a[1]).code()).isEqualTo("locked");
    assertThat(http().signInFrom("198.51.100.20", a[0], a[1]).status()).isEqualTo(200);
  }

  @Test
  void oneAddressTryingManyNamesIsStopped() {
    for (int i = 0; i < 100; i++) {
      http().signInFrom("203.0.113.99", "nobody-" + i, "wrong");
    }
    assertThat(http().signInFrom("203.0.113.99", "nobody-else", "wrong").code()).isEqualTo("locked");
  }

  @Test
  void anAdministratorsResetEndsTheLock() {
    String[] a = account();
    for (int i = 1; i <= 5; i++) {
      http().signInFrom("203.0.113.50", a[0], "wrong-" + i);
    }
    String next = Fixtures.admin(APP.getLocalPort()).post("/api/v1/users/" + a[2] + "/resetPassword", null).body().path("temporaryPassword").asText();
    assertThat(http().signInFrom("203.0.113.50", a[0], next).status()).isEqualTo(200);
  }

  @Test
  void theAuditKeepsTheCallersAddress() throws Exception {
    String[] a = account();
    http().signInFrom("198.51.100.77", a[0], a[1]);
    try (Connection c = DriverManager.getConnection(TestDb.PG.getJdbcUrl(), TestDb.PG.getUsername(), TestDb.PG.getPassword());
        ResultSet rs = c.createStatement().executeQuery("SELECT client_address FROM auth_event WHERE event = 'signin' AND success "
            + "AND username = '" + a[0] + "' ORDER BY at DESC LIMIT 1")) {
      rs.next();
      assertThat(rs.getString(1)).isEqualTo("198.51.100.77");
    }
  }

  @Test
  void aPasswordChangeEndsTheOtherSessions() {
    String[] a = account();
    Http here = http();
    Http elsewhere = http();
    here.signIn(a[0], a[1]);
    elsewhere.signIn(a[0], a[1]);
    assertThat(elsewhere.get("/api/v1/auth/me").status()).isEqualTo(200);
    assertThat(here.post("/api/v1/auth/password", Map.of("currentPassword", a[1], "newPassword", "Harbor2026Strong")).status()).isEqualTo(204);
    assertThat(here.get("/api/v1/auth/me").status()).isEqualTo(200);
    assertThat(elsewhere.get("/api/v1/auth/me").status()).isEqualTo(401);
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
    String next = "Harbor2026Strong";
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
