package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.nio.file.Path;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** The menu offers the pages whose APIs answer the person. */
@ExtendWith(DropwizardExtensionsSupport.class)
class NavigationTest {
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(TestDb.freshDatabase(), "dev", "admin");
  static final String N = "/api/v1/navigation";

  private static Set<String> set(JsonNode list) {
    Set<String> out = new TreeSet<>();
    list.forEach(x -> out.add(x.asText()));
    return out;
  }

  private static void leaves(JsonNode items, Set<String> out) {
    items.forEach(n -> {
      if (n.has("items")) {
        leaves(n.path("items"), out);
      } else {
        out.add(n.path("key").asText());
      }
    });
  }

  @Test
  void eachRoleSeesItsPagesAndEveryPageOfTheMenuIsKnown() throws Exception {
    int port = APP.getLocalPort();
    Set<String> requester = set(Fixtures.user(port, "REQUESTER").get(N).body()), steward = set(Fixtures.user(port, "STEWARD").get(N).body()),
        admin = set(Fixtures.admin(port).get(N).body());
    assertThat(requester).contains("home", "templatesCatalog", "goldenCustomers").doesNotContain("matchDetection", "modelsRules", "users");
    assertThat(steward).containsAll(requester).contains("matchDetection", "modelsRules").doesNotContain("users", "auditLog");
    assertThat(admin).containsAll(steward).contains("users", "auditLog");
    assertThat(new Http(port).get(N).status()).isEqualTo(401);
    Set<String> menu = new TreeSet<>();
    leaves(new ObjectMapper().readTree(Path.of("../repoio-ui/console/webapp/model/navigation.json").toFile()).path("items"), menu);
    assertThat(admin).isEqualTo(menu);
  }

  @Test
  void anAdministratorPreviewsWhatTheMenuOfARoleShows() throws Exception {
    int port = APP.getLocalPort();
    Http admin = Fixtures.admin(port), requester = Fixtures.user(port, "REQUESTER"), steward = Fixtures.user(port, "STEWARD");
    assertThat(set(admin.get(N + "?role=REQUESTER").body())).isNotEmpty().isEqualTo(set(requester.get(N).body()));
    assertThat(set(admin.get(N + "?role=STEWARD&role=REQUESTER").body())).isEqualTo(set(steward.get(N).body()));
    assertThat(set(admin.get(N + "?role=ADMIN").body())).isEqualTo(set(admin.get(N).body()));
    assertThat(admin.get(N + "?role=NOBODY").status()).isEqualTo(400);
    assertThat(steward.get(N + "?role=ADMIN").status()).isEqualTo(403);
  }
}
