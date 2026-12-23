package com.nahdetmisr.repoio.jobs;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class RunLogTest {
  private static final ObjectMapper M = new ObjectMapper();

  @Test
  void aStructuredLogGivesTheErrorAndWhereItHappened() throws Exception {
    RunLog l = RunLog.of(M.readTree("""
        {"content": [
          {"event": "::group::Log message source details", "sources": ["x"]},
          {"timestamp": "2026-12-23T10:00:00Z", "level": "info", "event": "Reading page 1"},
          {"timestamp": "2026-12-23T10:00:02Z", "level": "error", "event": "Task failed with exception", "error_detail": [
            {"exc_type": "RuntimeError", "exc_value": "C4C refused the sign-in", "frames": [
              {"filename": "/dags/pull.py", "lineno": 41, "name": "pull"}, {"filename": "/dags/pull.py", "lineno": 120, "name": "get"}]}]}
        ], "continuation_token": null}"""));
    assertThat(l.error()).isEqualTo(new RunLog.Failure("RuntimeError", "C4C refused the sign-in",
        java.util.List.of("/dags/pull.py:41 pull", "/dags/pull.py:120 get")));
    assertThat(l.lines()).extracting(RunLog.Line::text).containsExactly("Reading page 1", "Task failed with exception");
    assertThat(l.cut()).isFalse();
  }

  @Test
  void aPlainLogIsReadByLineAndKeepsItsEnd() throws Exception {
    String text = IntStream.rangeClosed(1, 1500).mapToObj(i -> "line " + i).collect(Collectors.joining("\n"));
    RunLog l = RunLog.of(M.createObjectNode().put("content", text));
    assertThat(l.lines()).hasSize(RunLog.LINES);
    assertThat(l.lines().get(RunLog.LINES - 1).text()).isEqualTo("line 1500");
    assertThat(l.cut()).isTrue();
    assertThat(l.error()).isNull();
  }

  @Test
  void secretsAreMasked() {
    assertThat(RunLog.clean("password=abc123, user=u")).isEqualTo("password=***, user=u");
    assertThat(RunLog.clean("Authorization: Bearer eyJ.x.y")).isEqualTo("Authorization: ***");
    assertThat(RunLog.clean("{\"token\": \"t-1\"}")).isEqualTo("{\"token\": ***}");
    assertThat(RunLog.clean("GET https://u:p@my1.example.com/x")).isEqualTo("GET https://***@my1.example.com/x");
    assertThat(RunLog.clean("401 for the user name")).isEqualTo("401 for the user name");
  }
}
