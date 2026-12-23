package com.nahdetmisr.repoio.stewardship;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nahdetmisr.repoio.AppTestBase;
import com.nahdetmisr.repoio.Fixtures;
import com.nahdetmisr.repoio.Http;
import com.nahdetmisr.repoio.RepoioConfiguration;
import com.nahdetmisr.repoio.TestDb;
import com.nahdetmisr.repoio.api.ProblemException;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.util.List;
import org.jdbi.v3.core.Jdbi;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Who reviews which pair, on a real Postgres (openspec/changes/pair-assignment). */
@ExtendWith(DropwizardExtensionsSupport.class)
class PairAssignmentsTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");

  private static String name(Http u) {
    return u.get("/api/v1/auth/me").body().path("user").path("username").asText();
  }

  private static String tray(Http u) {
    return u.get("/api/v1/notifications").body().toString();
  }

  @Test
  void theFirstPersonKeepsTheSlaAndTheTrayTellsWhoeverIsGivenAPair() {
    int port = APP.getLocalPort();
    Http first = Fixtures.user(port, "STEWARD"), second = Fixtures.user(port, "STEWARD"), requester = Fixtures.user(port, "REQUESTER");
    PairAssignments pairs = new PairAssignments(Jdbi.create(URL, TestDb.PG.getUsername(), TestDb.PG.getPassword()));
    pairs.assign("customer", List.of("P-1", "P-2"), name(first), null, name(first));
    assertThat(tray(first)).doesNotContain("\"pair\"");  // taken, not given
    pairs.assign("customer", List.of("P-1"), name(second), "you know the school", name(first));
    PairAssignments.Assignment a = pairs.of("customer", List.of("P-1", "P-9")).get("P-1");
    assertThat(List.of(a.assignee(), a.owner(), a.note())).containsExactly(name(second), name(first), "you know the school");
    assertThat(tray(second)).contains("\"kind\":\"pair\"").contains("\"subject\":\"1\"");
    assertThat(pairs.pairsOf("customer", name(first))).containsExactly("P-2");
    assertThat(pairs.pairsOf("customer", null)).containsExactlyInAnyOrder("P-1", "P-2");
    assertThat(pairs.pairsOf("vendor", null)).isEmpty();
    assertThatThrownBy(() -> pairs.assign("customer", List.of("P-3"), name(requester), null, name(first))).isInstanceOf(ProblemException.class);
    pairs.done("customer", "P-1");
    assertThat(tray(second)).doesNotContain("\"kind\":\"pair\"");
    pairs.assign("customer", List.of("P-2"), null, null, name(first));
    assertThat(pairs.pairsOf("customer", null)).isEmpty();
    assertThat(Fixtures.admin(port).get("/api/v1/audit?area=setting&q=customer").body().toString()).contains("pair:assign", "pair:unassign");
  }
}
