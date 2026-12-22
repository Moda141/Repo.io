package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.sql.DriverManager;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Data quality tests: who writes, who approves, and what runs meanwhile (openspec/changes/data-quality-tests-m3). */
@ExtendWith(DropwizardExtensionsSupport.class)
class DqTestFlowTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");
  static final String D = "/api/v1/dq", T = D + "/tests";

  static Map<String, Object> test(String severity, double threshold, boolean submit) {
    return new HashMap<>(Map.of("domain", "customer", "level", "repository", "column", "name", "check", "length", "nameAr", "طول الاسم", "nameEn", "Name length",
        "params", Map.of("min", 2, "max", 200), "threshold", threshold, "severity", severity, "submit", submit));
  }

  static List<String> kinds(Http u) {
    List<String> out = new ArrayList<>();
    u.get("/api/v1/notifications").body().forEach(x -> out.add(x.path("kind").asText()));
    return out;
  }

  static int sql(String q) throws Exception {
    try (var c = DriverManager.getConnection(URL, TestDb.PG.getUsername(), TestDb.PG.getPassword()); var st = c.createStatement(); var rs = st.executeQuery(q)) {
      rs.next();
      return rs.getInt(1);
    }
  }

  @Test
  void whatCanHoldRecordsWaitsForAnotherSteward() throws Exception {
    int port = APP.getLocalPort();
    Fixtures.repositories(port);
    Http author = Fixtures.user(port, "STEWARD"), other = Fixtures.user(port, "STEWARD"), requester = Fixtures.user(port, "REQUESTER");
    assertThat(requester.get(T).status()).isEqualTo(403);
    assertThat(Fixtures.admin(port).post(T, test("flag", 99, true)).status()).isEqualTo(403);
    assertThat(author.get(T).body().path("settings").path("repositoryThreshold").asDouble()).isEqualTo(99);

    // flag at the platform's threshold: live at once, and measured once
    Http.Res flag = author.post(T, test("flag", 99, true));
    assertThat(flag.status()).as(flag.body().toString()).isEqualTo(201);
    assertThat(flag.body().path("live").path("version").asInt()).isEqualTo(1);
    assertThat(flag.body().path("live").path("approver").isNull()).isTrue();
    assertThat(flag.body().path("running").asBoolean()).isTrue();
    long id = flag.body().path("id").asLong();
    assertThat(sql("SELECT count(*) FROM dq_run WHERE kind = 'activated' AND " + id + " = ANY(tests)")).isEqualTo(1);

    // now it should hold: the live version goes on while the next one waits
    Map<String, Object> hold = test("quarantine", 99, true);
    JsonNode waiting = author.put(T + "/" + id, hold).body();
    assertThat(waiting.path("live").path("severity").asText()).isEqualTo("flag");
    assertThat(waiting.path("open").path("status").asText()).isEqualTo("inReview");
    int rev = waiting.path("open").path("revision").asInt();
    assertThat(kinds(other)).contains("dqTest");
    assertThat(author.get("/api/v1/notifications").body().toString()).doesNotContain("\"dqTest:" + id + ":");  // never asked to approve their own
    assertThat(author.post(T + "/" + id + "/approve", Map.of("revision", rev)).code()).isEqualTo("own_work");
    assertThat(other.put(T + "/" + id, hold).code()).isEqualTo("not_author");
    assertThat(other.post(T + "/" + id + "/reject", Map.of("revision", rev)).code()).isEqualTo("note_required");
    JsonNode back = other.post(T + "/" + id + "/reject", Map.of("revision", rev, "note", "Too short")).body();
    assertThat(back.path("open").path("status").asText()).isEqualTo("draft");
    assertThat(kinds(author)).contains("dqTestBack");
    assertThat(author.put(T + "/" + id, hold).code()).isEqualTo("stale_version");
    hold.put("revision", back.path("open").path("revision").asInt());
    int again = author.put(T + "/" + id, hold).body().path("open").path("revision").asInt();
    assertThat(other.post(T + "/" + id + "/approve", Map.of("revision", rev)).code()).isEqualTo("stale_version");
    JsonNode live = other.post(T + "/" + id + "/approve", Map.of("revision", again)).body();
    assertThat(live.path("live").path("severity").asText()).isEqualTo("quarantine");
    assertThat(live.path("live").path("version").asInt()).isEqualTo(2);
    assertThat(live.path("open").isNull()).isTrue();
    assertThat(live.path("versions")).hasSize(2);
    assertThat(kinds(author)).contains("dqTestLive");

    // pause, run, delete
    assertThat(author.delete(T + "/" + id).code()).isEqualTo("live_test");
    assertThat(author.post(D + "/runs", Map.of("tests", List.of(id))).status()).isEqualTo(202);
    assertThat(author.post(T + "/" + id + "/pause", null).body().path("paused").asBoolean()).isTrue();
    assertThat(author.post(D + "/runs", Map.of("tests", List.of(id))).code()).isEqualTo("not_active");
    assertThat(author.post(T + "/" + id + "/resume", null).body().path("paused").asBoolean()).isFalse();
    assertThat(Fixtures.admin(port).get("/api/v1/audit?area=setting&q=DQ-" + id).body().toString()).contains("approve");
  }

  @Test
  void aDraftIsRefusedWhatItCannotDo() {
    int port = APP.getLocalPort();
    Fixtures.repositories(port);
    Http s = Fixtures.user(port, "STEWARD");
    assertThat(s.post(T, test("flag", 90, true)).code()).isEqualTo("reason_required");
    Map<String, Object> below = test("flag", 90, true);
    below.put("reason", "first months");
    assertThat(s.post(T, below).body().path("open").path("status").asText()).isEqualTo("inReview");
    Map<String, Object> bad = test("flag", 99, false);
    bad.put("column", "not_there");
    assertThat(s.post(T, bad).code()).isEqualTo("bad_test");
    bad = test("quarantine", 99, false);
    bad.put("check", "unique");
    assertThat(s.post(T, bad).code()).isEqualTo("warn_only");
    bad = test("warn", 95, false);
    bad.put("level", "source");
    bad.put("source", "c4c");
    assertThat(s.post(T, bad).code()).isEqualTo("bad_test");  // no table of that source yet
    long id = s.post(T, test("quarantine", 99, false)).body().path("id").asLong();
    assertThat(s.get(T + "/" + id).body().path("live").isNull()).isTrue();
    assertThat(s.delete(T + "/" + id).status()).isEqualTo(204);
    assertThat(s.get(T + "/" + id).status()).isEqualTo(404);
    // no evaluator is configured in tests: the preview says so and nothing is saved
    assertThat(s.post(T + "/preview", test("flag", 99, false)).status()).isEqualTo(503);

    Http admin = Fixtures.admin(port);
    String q = "/api/v1/system-settings/dataQuality";
    assertThat(admin.put(q, Map.of("repositoryThreshold", 40, "sourceThreshold", 95, "approvalFor", "hold", "previewSample", 1000)).code()).isEqualTo("out_of_range");
    assertThat(admin.put(q, Map.of("repositoryThreshold", 99)).code()).isEqualTo("values_required");
    assertThat(s.put(q, Map.of("repositoryThreshold", 99, "sourceThreshold", 95, "approvalFor", "all", "previewSample", 1000)).status()).isEqualTo(403);
  }
}
