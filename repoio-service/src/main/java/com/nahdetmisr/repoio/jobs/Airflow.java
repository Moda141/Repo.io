package com.nahdetmisr.repoio.jobs;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.entities.Domains;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.regex.Pattern;

/** Calls to Airflow's API. Its address and API user come from the environment (Key Vault in production). */
public class Airflow {
  /** ADR-0005: &lt;domain&gt;__&lt;repository&gt;__&lt;kind&gt;__&lt;name&gt; */
  static final Pattern DAG = Pattern.compile("^([a-z]+)__[a-z0-9-]{1,60}__[a-z]{1,20}__[a-z0-9_]{1,80}$");
  private static final ObjectMapper M = new ObjectMapper();

  private final String url;
  private final String user;
  private final String password;
  // HTTP/1.1: on a plain http:// address the default client asks to upgrade to HTTP/2, which Airflow's server refuses
  // ("Invalid HTTP request received")
  private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
      .connectTimeout(Duration.ofSeconds(10)).build();

  public Airflow(String url, String user, String password) {
    this.url = url == null ? "" : url.trim().replaceAll("/+$", "");
    this.user = user == null ? "" : user;
    this.password = password == null ? "" : password;
  }

  /** Only Repo.io DAGs: &lt;domain&gt;__&lt;repository&gt;__&lt;kind&gt;__&lt;name&gt; with a domain of the enum. */
  static void repoioDag(String dagId) {
    var m = DAG.matcher(dagId == null ? "" : dagId);
    if (!m.matches() || !Domains.NAMES.contains(m.group(1))) {
      throw ProblemException.badRequest("not_a_repoio_dag", "Only Repo.io jobs are served here: " + dagId);
    }
  }

  void configured() {
    if (url.isEmpty()) {
      throw new ProblemException(503, "airflow_not_configured", "Airflow is not configured for this service (REPOIO_AIRFLOW_API_URL).");
    }
  }

  /** A JWT from Airflow's auth endpoint (with every user an admin on local Docker, any credentials do). */
  String token() {
    ObjectNode login = M.createObjectNode().put("username", user).put("password", password);
    return call("POST", "/auth/token", login, null).path("access_token").asText();
  }

  JsonNode call(String method, String path, JsonNode body, String token) {
    HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(url + path)).timeout(Duration.ofSeconds(30))
        .header("Accept", "application/json")
        .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body.toString()));
    if (body != null) {
      b.header("Content-Type", "application/json");
    }
    if (token != null) {
      b.header("Authorization", "Bearer " + token);
    }
    HttpResponse<String> r;
    long t0 = System.nanoTime();
    try {
      r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
    } catch (IOException e) {
      throw new ProblemException(503, "airflow_unreachable", "Airflow did not answer at " + url + ": " + e.getMessage());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ProblemException(503, "airflow_unreachable", "Interrupted while calling Airflow.");
    } finally {
      com.nahdetmisr.repoio.api.Timing.airflow(System.nanoTime() - t0);  // Server-Timing (performance-baseline)
    }
    if (r.statusCode() == 404) {
      throw ProblemException.notFound("Airflow has no job " + path.replaceAll(".*/dags/([^/?]+).*", "$1") + ".");
    }
    if (r.statusCode() == 401 || r.statusCode() == 403) {
      throw new ProblemException(503, "airflow_refused", "Airflow refused the service's API user (REPOIO_AIRFLOW_USER).");
    }
    if (r.statusCode() >= 300) {
      throw new ProblemException(502, "airflow_error", "Airflow answered " + r.statusCode() + ": " + abbreviate(r.body()));
    }
    try {
      return r.body() == null || r.body().isBlank() ? M.createObjectNode() : M.readTree(r.body());
    } catch (IOException e) {
      throw new ProblemException(502, "airflow_error", "Airflow sent an unreadable answer.");
    }
  }

  private static String abbreviate(String s) {
    return s == null ? "" : s.length() > 300 ? s.substring(0, 300) + "…" : s;
  }
}
