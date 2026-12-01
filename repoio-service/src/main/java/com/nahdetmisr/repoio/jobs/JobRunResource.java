package com.nahdetmisr.repoio.jobs;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.entities.Domains;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.regex.Pattern;
import org.jdbi.v3.core.Jdbi;

/**
 * Starts a Repo.io pull DAG in Airflow from the console (openspec/changes/console-run-now). Stewards and admins only;
 * each run is audited. The Airflow address and API user come from the environment (Key Vault in production).
 */
@Path("/api/v1/jobs")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class JobRunResource {
  /** ADR-0005: &lt;domain&gt;__&lt;repository&gt;__&lt;kind&gt;__&lt;name&gt; */
  private static final Pattern DAG = Pattern.compile("^([a-z]+)__[a-z0-9-]{1,60}__[a-z]{1,20}__[a-z0-9_]{1,80}$");
  private static final ObjectMapper M = new ObjectMapper();

  public record RunInput(Integer maxRecords, Boolean turnOn) {}

  public record Run(String dagId, String dagRunId, Integer maxRecords, boolean turnedOn) {}

  private final Jdbi jdbi;
  private final String airflow;
  private final String user;
  private final String password;
  // HTTP/1.1: on a plain http:// address the default client asks to upgrade to HTTP/2, which Airflow's server refuses
  // ("Invalid HTTP request received")
  private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
      .connectTimeout(Duration.ofSeconds(10)).build();

  public JobRunResource(Jdbi jdbi, String airflowUrl, String user, String password) {
    this.jdbi = jdbi;
    this.airflow = airflowUrl == null ? "" : airflowUrl.trim().replaceAll("/+$", "");
    this.user = user == null ? "" : user;
    this.password = password == null ? "" : password;
  }

  @POST
  @Path("/{dagId}/runs")
  public Response run(@PathParam("dagId") String dagId, RunInput in, @Context SecurityContext sc) {
    var m = DAG.matcher(dagId == null ? "" : dagId);
    if (!m.matches() || !Domains.NAMES.contains(m.group(1))) {
      throw ProblemException.badRequest("not_a_repoio_dag", "Only Repo.io jobs can be started here: " + dagId);
    }
    Integer max = in == null ? null : in.maxRecords();
    if (max != null && max < 0) {
      throw ProblemException.badRequest("bad_max_records", "The number of records cannot be negative.");
    }
    boolean turnOn = in != null && Boolean.TRUE.equals(in.turnOn());
    if (airflow.isEmpty()) {
      throw new ProblemException(503, "airflow_not_configured", "Airflow is not configured for this service (REPOIO_AIRFLOW_API_URL).");
    }
    String token = token();
    String dagPath = "/api/v2/dags/" + URLEncoder.encode(dagId, StandardCharsets.UTF_8);
    JsonNode dag = call("GET", dagPath, null, token);
    boolean wasPaused = dag.path("is_paused").asBoolean(false);
    if (wasPaused && !turnOn) {
      throw ProblemException.conflict("dag_paused", "The job is turned off in Airflow. Turning it on also starts its schedule ("
          + dag.path("timetable_description").asText("its schedule") + ").");
    }
    if (wasPaused) {
      call("PATCH", dagPath + "?update_mask=is_paused", M.createObjectNode().put("is_paused", false), token);
    }
    ObjectNode body = M.createObjectNode();
    body.putNull("logical_date");
    ObjectNode conf = body.putObject("conf");
    if (max != null && max > 0) {
      conf.put("max_records", max);
    }
    JsonNode run = call("POST", dagPath + "/dagRuns", body, token);
    String who = sc.getUserPrincipal().getName();
    String detail = (max != null && max > 0 ? max + " records" : "all records") + (wasPaused ? "; turned on" : "");
    jdbi.useHandle(h -> h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'job', :t, 'run', :d)")
        .bind("a", who).bind("t", dagId).bind("d", detail).execute());
    return Response.status(201).entity(new Run(dagId, run.path("dag_run_id").asText(), max != null && max > 0 ? max : null, wasPaused)).build();
  }

  /** A JWT from Airflow's auth endpoint (with every user an admin on local Docker, any credentials do). */
  private String token() {
    ObjectNode login = M.createObjectNode().put("username", user).put("password", password);
    return call("POST", "/auth/token", login, null).path("access_token").asText();
  }

  private JsonNode call(String method, String path, JsonNode body, String token) {
    HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(airflow + path)).timeout(Duration.ofSeconds(30))
        .header("Accept", "application/json")
        .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body.toString()));
    if (body != null) {
      b.header("Content-Type", "application/json");
    }
    if (token != null) {
      b.header("Authorization", "Bearer " + token);
    }
    HttpResponse<String> r;
    try {
      r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
    } catch (IOException e) {
      throw new ProblemException(503, "airflow_unreachable", "Airflow did not answer at " + airflow + ": " + e.getMessage());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ProblemException(503, "airflow_unreachable", "Interrupted while calling Airflow.");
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
