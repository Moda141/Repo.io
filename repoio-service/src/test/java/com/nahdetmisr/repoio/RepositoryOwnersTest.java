package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** A repository's owners are picked from the platform's real users. */
@ExtendWith(DropwizardExtensionsSupport.class)
class RepositoryOwnersTest {
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(TestDb.freshDatabase(), "dev", "admin");

  @Test
  void ownersComeFromTheUserDirectory() {
    int port = APP.getLocalPort();
    Http steward = Fixtures.user(port, "STEWARD");
    assertThat(Fixtures.user(port, "REQUESTER").get("/api/v1/users/directory").status()).as("it says who people are").isEqualTo(200);
    assertThat(Fixtures.user(port, "REQUESTER").get("/api/v1/users").status()).as("the users themselves stay with the administrators").isEqualTo(403);
    Http.Res dir = steward.get("/api/v1/users/directory");
    assertThat(dir.status()).isEqualTo(200);
    assertThat(dir.body().toString()).contains("\"username\":\"admin\"").doesNotContain("passwordHash");

    assertThat(steward.post("/api/v1/repositories", Map.of("name", "c-owned", "domain", "customer", "owners", List.of("nobody-here")))
        .body().path("code").asText()).isEqualTo("unknown_owner");
    Http.Res r = steward.post("/api/v1/repositories", Map.of("name", "c-owned", "domain", "customer", "owners", List.of("admin")));
    assertThat(r.status()).as(r.body().toString()).isEqualTo(201);
    assertThat(r.body().path("owners").toString()).isEqualTo("[\"admin\"]");
    // nobody picked: the creator owns it
    assertThat(steward.post("/api/v1/repositories", Map.of("name", "c-mine", "domain", "customer")).body().path("owners").size()).isEqualTo(1);
  }
}
