package com.nahdetmisr.repoio.jobs;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * A task's log as Airflow answers it, read into lines and the error it ended on (openspec/changes/run-error-details).
 * Airflow sends structured lines (event, level, error_detail); a plain text log is read line by line.
 */
record RunLog(Failure error, List<Line> lines, boolean cut) {
  static final int LINES = 1000, LONGEST = 4000;
  private static final Pattern SECRET = Pattern.compile(
      "(?i)(\"?(?:password|passwd|secret|token|api[_-]?key|authorization)\"?\\s*[:=]\\s*)(?:(?:bearer|basic)\\s+)?(?:\"[^\"]*\"|'[^']*'|[^\\s,;}&]+)");
  private static final Pattern USER_IN_URL = Pattern.compile("(://)[^/\\s:@]+:[^/\\s@]+@");

  record Line(String at, String level, String text) {}

  /** What the task ended on: its class, its message, and where it happened, the innermost call last. */
  record Failure(String type, String message, List<String> trace) {}

  static RunLog of(JsonNode answer) {
    List<Line> all = new ArrayList<>();
    Failure error = null;
    JsonNode content = answer.path("content");
    if (content.isTextual()) {
      content.asText().lines().forEach(l -> all.add(new Line(null, null, clean(l))));
    }
    for (JsonNode c : content) {
      if (c.isTextual()) {
        c.asText().lines().forEach(l -> all.add(new Line(null, null, clean(l))));
        continue;
      }
      Failure f = failure(c.path("error_detail"));
      error = f == null ? error : f;
      String text = c.path("event").asText("");
      if (!text.isBlank() && !text.startsWith("::")) {  // ::group:: only folds lines in Airflow's own page
        all.add(new Line(c.path("timestamp").asText(null), c.path("level").asText(null), clean(text)));
      }
    }
    int from = Math.max(0, all.size() - LINES);
    return new RunLog(error, List.copyOf(all.subList(from, all.size())), from > 0);
  }

  /** error_detail holds the chain of errors, what was raised first: that is the one to show. */
  private static Failure failure(JsonNode chain) {
    if (!chain.isArray() || chain.isEmpty()) {
      return null;
    }
    JsonNode e = chain.get(0);
    List<String> trace = new ArrayList<>();
    e.path("frames").forEach(f -> trace.add(f.path("filename").asText("?") + ":" + f.path("lineno").asText("?") + " " + f.path("name").asText("")));
    return new Failure(e.path("exc_type").asText("Error"), clean(e.path("exc_value").asText("")), trace);
  }

  static String clean(String s) {
    String t = USER_IN_URL.matcher(SECRET.matcher(s).replaceAll("$1***")).replaceAll("$1***@");
    return t.length() > LONGEST ? t.substring(0, LONGEST) + "…" : t;
  }
}
