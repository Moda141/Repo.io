package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Opaque console links (ADR-0032): a key stands for a route, any signed-in user reads it, and it expires. */
@ExtendWith(DropwizardExtensionsSupport.class)
class AppStateTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");
  static final String K1 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", K2 = "ZZZZZZZZZZZZZZZZZZZZZZZZZ2", K3 = "AAAAAAAAAAAAAAAAAAAAAAAAA3";

  @Test
  void aKeyStandsForARouteSharedAndKeptPerUser() throws Exception {
    int port = APP.getLocalPort();
    Http steward = Fixtures.user(port, "STEWARD");
    Http requester = Fixtures.user(port, "REQUESTER");
    String route = "golden-records/customer-master/GR-C-000184";
    Http.Res made = steward.post("/api/v1/app-states", Map.of("key", K1, "hash", route));
    assertThat(made.status()).as(made.body().toString()).isEqualTo(200);
    assertThat(made.body().path("key").asText()).isEqualTo(K1);
    // the key in the address bar is the stored one: a second key for the same route is stored too
    assertThat(steward.post("/api/v1/app-states", Map.of("key", K2, "hash", route)).body().path("key").asText()).isEqualTo(K2);
    assertThat(steward.get("/api/v1/app-states/" + K2).body().path("hash").asText()).isEqualTo(route);
    // any signed-in user opens a shared key; what the page shows is authorised by its own calls
    assertThat(requester.get("/api/v1/app-states/" + K1).body().path("hash").asText()).isEqualTo(route);
    // a key taken by another route is refused, so the console proposes another
    assertThat(requester.post("/api/v1/app-states", Map.of("key", K1, "hash", "requests/cr/12")).status()).isEqualTo(409);
    // not a console route, not a key
    assertThat(steward.post("/api/v1/app-states", Map.of("key", K3, "hash", "https://evil.example/x")).status()).isEqualTo(400);
    assertThat(steward.post("/api/v1/app-states", Map.of("key", "short", "hash", route)).status()).isEqualTo(400);
    assertThat(steward.get("/api/v1/app-states/NOTAKEY").status()).isEqualTo(404);
    // an expired key is gone
    sql("UPDATE ui_app_state SET expires_at = now() - interval '1 minute' WHERE key = '" + K1 + "'");
    assertThat(steward.get("/api/v1/app-states/" + K1).status()).isEqualTo(404);
    // signed out: nothing
    assertThat(new Http(port).get("/api/v1/app-states/" + K1).status()).isEqualTo(401);
  }

  private static void sql(String q) throws Exception {
    try (Connection c = DriverManager.getConnection(URL, TestDb.PG.getUsername(), TestDb.PG.getPassword());
        Statement s = c.createStatement()) {
      s.execute(q);
    }
  }
}
