package com.nahdetmisr.repoio.dq;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.ProblemException;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

/** Runs a test on sample values: which positions fail. */
public interface DqEvaluator {
  record Outcome(int checked, List<Integer> failed) {}

  Outcome evaluate(Map<String, Object> test, List<Map<String, String>> rows);

  /** The stream's own checks (repoio-runs, Great Expectations), inside the platform's network. */
  final class Http implements DqEvaluator {
    private static final ObjectMapper M = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(5)).build();
    private final String url;

    public Http(String url) {
      this.url = url == null ? "" : url.trim().replaceAll("/+$", "");
    }

    @Override
    public Outcome evaluate(Map<String, Object> test, List<Map<String, String>> rows) {
      if (url.isEmpty()) {
        throw unavailable();
      }
      try {
        HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(url + "/evaluate")).timeout(Duration.ofSeconds(60))
            .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(M.writeValueAsString(Map.of("test", test, "rows", rows)))).build(),
            HttpResponse.BodyHandlers.ofString());
        JsonNode b = M.readTree(r.body());
        if (r.statusCode() == 400) {
          throw DqDefinition.bad(b.path("error").asText());
        }
        if (r.statusCode() != 200) {
          throw unavailable();
        }
        return new Outcome(b.path("checked").asInt(), M.convertValue(b.path("failed"), M.getTypeFactory().constructCollectionType(List.class, Integer.class)));
      } catch (IOException e) {
        throw unavailable();
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        throw unavailable();
      }
    }

    private static ProblemException unavailable() {
      return new ProblemException(503, "preview_unavailable", "The service that tries tests does not answer now. The test can still be saved.");
    }
  }
}
