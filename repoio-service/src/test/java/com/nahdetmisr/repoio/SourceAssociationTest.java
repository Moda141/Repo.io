package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Links between source tables (openspec/changes/source-table-model-view): who saves them, and what is refused. */
@ExtendWith(DropwizardExtensionsSupport.class)
class SourceAssociationTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");
  static final String PATH = "/api/v1/source-associations";

  @Test
  void aLinkIsSavedOnceShowsOnBothTablesAndIsAudited() throws Exception {
    int port = APP.getLocalPort();
    Http steward = Fixtures.user(port, "STEWARD");
    Http requester = Fixtures.user(port, "REQUESTER");
    sql("INSERT INTO source_field (domain, source_system, field, sample) VALUES ('customer', 'c4c', 'OwnerID', '100482'), "
        + "('customer', 'c4c', 'OwnerName', 'Mona'), ('employee', 'excel', 'EmployeeCode', '100482'), ('employee', 'excel', 'FullName', 'Mona')");
    Map<String, Object> link = link("employee", pair("OwnerID", "EmployeeCode", "exact"));

    assertThat(requester.get(PATH + "?domain=customer&source=c4c").status()).isEqualTo(403);
    assertThat(requester.post(PATH, link).status()).isEqualTo(403);
    Http.Res made = steward.post(PATH, link);
    assertThat(made.status()).as(made.body().toString()).isEqualTo(201);
    String id = made.body().path("id").asText();
    assertThat(made.body().path("pairs").get(0).path("to").asText()).isEqualTo("EmployeeCode");

    // both tables show it; the same two tables are not linked twice, from either side
    assertThat(steward.get(PATH + "?domain=customer&source=c4c").body()).hasSize(1);
    assertThat(steward.get(PATH).body()).hasSize(1);
    assertThat(requester.get(PATH).status()).isEqualTo(403);
    assertThat(steward.get(PATH + "?domain=customer").body().path("code").asText()).isEqualTo("bad_tables");
    assertThat(steward.get(PATH + "?domain=employee&source=excel").body().get(0).path("id").asText()).isEqualTo(id);
    assertThat(steward.post(PATH, link).body().path("code").asText()).isEqualTo("already_linked");
    assertThat(steward.post(PATH, Map.of("from", Map.of("domain", "employee", "source", "excel"), "to",
        Map.of("domain", "customer", "source", "c4c"), "relation", "one_to_many", "pairs", List.of(pair("EmployeeCode", "OwnerID", "exact"))))
        .body().path("code").asText()).isEqualTo("already_linked");

    // the columns it brings (§6): the other table's by default, without the one it links on; a chosen list is kept as it is
    assertThat(steward.get(PATH + "?domain=customer&source=c4c").body().get(0).path("bring").toString()).isEqualTo("[\"FullName\"]");
    Map<String, Object> chosen = new java.util.HashMap<>(link);
    chosen.put("bring", List.of("Nope"));
    assertThat(steward.put(PATH + "/" + id, chosen).body().path("code").asText()).isEqualTo("unknown_column");
    chosen.put("bring", List.of());
    assertThat(steward.put(PATH + "/" + id, chosen).status()).isEqualTo(200);
    assertThat(steward.get(PATH).body().get(0).path("bring")).isEmpty();
    assertThat(requester.get(PATH + "/columns?domain=customer&source=c4c").status()).isEqualTo(403);
    assertThat(steward.get(PATH + "/columns?domain=customer&source=c4c").status()).isEqualTo(503);

    // what ingest has not seen is refused
    assertThat(steward.post(PATH, link("vendor", pair("OwnerID", "Code", "exact"))).body().path("code").asText()).isEqualTo("unknown_table");
    assertThat(steward.post(PATH, link("employee", pair("OwnerID", "Nope", "exact"))).body().path("code").asText()).isEqualTo("unknown_column");

    Http.Res changed = steward.put(PATH + "/" + id, Map.of("from", link.get("from"), "to", link.get("to"), "relation", "one_to_one",
        "pairs", List.of(pair("OwnerID", "EmployeeCode", "exact"), Map.of("from", "OwnerName", "to", "FullName", "compare", "fuzzy", "minSimilarity", 90))));
    assertThat(changed.status()).as(changed.body().toString()).isEqualTo(200);
    assertThat(changed.body().path("pairs")).hasSize(2);
    assertThat(changed.body().path("relation").asText()).isEqualTo("one_to_one");

    // no lake in this test: a suggestion says so instead of answering empty
    assertThat(steward.get(PATH + "/suggestions?domain=customer&source=c4c").status()).isEqualTo(503);

    assertThat(count("SELECT count(*) FROM config_event WHERE kind = 'source'")).isEqualTo(3);
    assertThat(steward.delete(PATH + "/" + id).status()).isEqualTo(204);
    assertThat(steward.delete(PATH + "/" + id).status()).isEqualTo(404);
    assertThat(count("SELECT count(*) FROM config_event WHERE kind = 'source'")).isEqualTo(4);
    assertThat(steward.get(PATH + "?domain=customer&source=c4c").body()).isEmpty();
  }

  private static Map<String, Object> link(String toDomain, Map<String, Object> pair) {
    return Map.of("from", Map.of("domain", "customer", "source", "c4c"), "to", Map.of("domain", toDomain, "source", "excel"),
        "relation", "many_to_one", "pairs", List.of(pair));
  }

  private static Map<String, Object> pair(String from, String to, String compare) {
    return Map.of("from", from, "to", to, "compare", compare);
  }

  private static void sql(String q) throws Exception {
    try (Connection c = DriverManager.getConnection(URL, TestDb.PG.getUsername(), TestDb.PG.getPassword()); Statement s = c.createStatement()) {
      s.execute(q);
    }
  }

  private static int count(String q) throws Exception {
    try (Connection c = DriverManager.getConnection(URL, TestDb.PG.getUsername(), TestDb.PG.getPassword());
        Statement s = c.createStatement(); var rs = s.executeQuery(q)) {
      rs.next();
      return rs.getInt(1);
    }
  }
}
