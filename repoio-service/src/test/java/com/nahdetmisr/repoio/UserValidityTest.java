package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** The days a user may sign in (openspec/changes/user-validity). */
@ExtendWith(DropwizardExtensionsSupport.class)
class UserValidityTest {
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(TestDb.freshDatabase(), "dev", "admin");  // the only administrator is ours
  private static final LocalDate TODAY = LocalDate.now(ZoneId.of("Africa/Cairo"));

  private final Http admin = Fixtures.admin(APP.getLocalPort());

  private Http.Res set(String id, LocalDate from, LocalDate to) {
    Map<String, String> days = new HashMap<>();
    days.put("validFrom", from == null ? null : from.toString());
    days.put("validTo", to == null ? null : to.toString());
    return admin.put("/api/v1/users/" + id + "/validity", days);
  }

  private static JsonNode me(Http h) {
    return h.get("/api/v1/auth/me").body().path("user");
  }

  @Test
  void outsideTheirDaysAUserIsOutAndASessionEnds() {
    Http u = Fixtures.user(APP.getLocalPort(), "STEWARD");
    String id = me(u).path("id").asText(), name = me(u).path("username").asText();
    assertThat(set(id, TODAY, TODAY).body().path("validTo").asText()).isEqualTo(TODAY.toString());
    assertThat(u.get("/api/v1/auth/me").status()).as("both days are included").isEqualTo(200);
    assertThat(admin.get("/api/v1/users/directory").body().toString()).contains(name);

    assertThat(set(id, null, TODAY.minusDays(1)).status()).isEqualTo(200);
    assertThat(u.get("/api/v1/auth/me").status()).isEqualTo(401);
    String temp = admin.post("/api/v1/users/" + id + "/resetPassword", null).body().path("temporaryPassword").asText();
    assertThat(new Http(APP.getLocalPort()).signIn(name, temp).code()).as("answered as a wrong password").isEqualTo("signin_failed");
    assertThat(admin.get("/api/v1/users/directory").body().toString()).doesNotContain(name);

    assertThat(set(id, null, null).status()).isEqualTo(200);
    assertThat(new Http(APP.getLocalPort()).signIn(name, temp).status()).isEqualTo(200);
    assertThat(admin.get("/api/v1/users/directory").body().toString()).contains(name);
    assertThat(admin.get("/api/v1/users/" + id + "/history").body().toString()).contains("validity").contains("any day to no end");
  }

  @Test
  void beforeTheFirstDayAUserWaits() {
    Http u = Fixtures.user(APP.getLocalPort(), "REQUESTER");
    assertThat(set(me(u).path("id").asText(), TODAY.plusDays(1), null).status()).isEqualTo(200);
    assertThat(u.get("/api/v1/auth/me").status()).isEqualTo(401);
  }

  @Test
  void someoneCanAlwaysAdministerThePlatform() {
    assertThat(set(me(admin).path("id").asText(), null, TODAY.plusDays(9)).code()).isEqualTo("own_account");
    Http other = Fixtures.user(APP.getLocalPort(), "ADMIN");
    assertThat(set(me(other).path("id").asText(), null, TODAY.plusDays(9)).status()).as("the first administrator has no last day").isEqualTo(200);
    // the one with a last day cannot give one to the only administrator without
    Http.Res r = other.put("/api/v1/users/" + me(admin).path("id").asText() + "/validity", Map.of("validTo", TODAY.plusDays(30).toString()));
    assertThat(r.code()).isEqualTo("last_admin_guard");
  }

  @Test
  void daysAreCheckedAndOnlyAnAdministratorSetsThem() {
    Http u = Fixtures.user(APP.getLocalPort(), "STEWARD");
    String id = me(u).path("id").asText();
    assertThat(set(id, TODAY, TODAY.minusDays(1)).code()).isEqualTo("bad_validity");
    assertThat(admin.put("/api/v1/users/" + id + "/validity", Map.of("validTo", "31/12/2026")).code()).isEqualTo("bad_validity");
    assertThat(u.put("/api/v1/users/" + id + "/validity", Map.of()).status()).isEqualTo(403);
  }
}
