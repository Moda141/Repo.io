package com.nahdetmisr.repoio.jobs;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.entities.Domains;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.jdbi.v3.core.Jdbi;

/**
 * Repo.io's DAGs in Airflow for Data jobs: starts a pull from the console (openspec/changes/console-run-now) and lists
 * the DAGs and their runs as Airflow knows them, failed ones included (openspec/changes/raw-before-repository).
 * Stewards and admins only; each start is audited. See Airflow for the calls.
 */
@Path("/api/v1/jobs")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class JobRunResource {
  private static final ObjectMapper M = new ObjectMapper();

  public record RunInput(Integer maxRecords, Boolean turnOn) {}

  public record Run(String dagId, String dagRunId, Integer maxRecords, boolean turnedOn) {}

  /** A Repo.io DAG: on or off, its schedule, the next run and its tags (domain:…, kind:…, source:…). */
  public record Job(String dagId, String domain, boolean paused, String schedule, String nextRun, List<String> tags) {}

  public record TaskState(String taskId, String state, String start, String end, Integer tryNumber) {}

  /** One Airflow run: its state, when it was due and ran, how it started (scheduled, manual), its conf and tasks. */
  public record AirflowRun(String dagRunId, String state, String runType, String runAfter, String start, String end,
      JsonNode conf, List<TaskState> tasks) {}

  private final Jdbi jdbi;
  private final Airflow airflow;

  public JobRunResource(Jdbi jdbi, Airflow airflow) {
    this.jdbi = jdbi;
    this.airflow = airflow;
  }

  @GET
  public List<Job> jobs() {
    airflow.configured();
    String token = airflow.token();
    List<Job> out = new ArrayList<>();
    for (JsonNode d : airflow.call("GET", "/api/v2/dags?limit=100&order_by=dag_id", null, token).path("dags")) {
      String id = d.path("dag_id").asText();
      var m = Airflow.DAG.matcher(id);
      if (!m.matches() || !Domains.NAMES.contains(m.group(1))) {
        continue;
      }
      List<String> tags = new ArrayList<>();
      d.path("tags").forEach(t -> tags.add(t.isTextual() ? t.asText() : t.path("name").asText()));
      out.add(new Job(id, m.group(1), d.path("is_paused").asBoolean(false), text(d, "timetable_description"),
          text(d, "next_dagrun_run_after"), tags));
    }
    return out;
  }

  @GET
  @Path("/{dagId}/runs")
  public List<AirflowRun> runs(@PathParam("dagId") String dagId, @QueryParam("limit") Integer limit) {
    Airflow.repoioDag(dagId);
    airflow.configured();
    int n = limit == null ? 25 : Math.max(1, Math.min(100, limit));
    String token = airflow.token();
    String dagPath = "/api/v2/dags/" + URLEncoder.encode(dagId, StandardCharsets.UTF_8);
    JsonNode runs = airflow.call("GET", dagPath + "/dagRuns?limit=" + n + "&order_by=-run_after", null, token).path("dag_runs");
    // every task of these runs in one call; without them the runs still answer
    Map<String, List<TaskState>> tasks = new LinkedHashMap<>();
    if (runs.size() > 0) {
      ObjectNode q = M.createObjectNode();
      q.putArray("dag_ids").add(dagId);
      var ids = q.putArray("dag_run_ids");
      runs.forEach(r -> ids.add(r.path("dag_run_id").asText()));
      q.put("page_limit", 1000);
      try {
        for (JsonNode t : airflow.call("POST", "/api/v2/dags/~/dagRuns/~/taskInstances/list", q, token).path("task_instances")) {
          tasks.computeIfAbsent(t.path("dag_run_id").asText(), k -> new ArrayList<>()).add(new TaskState(t.path("task_id").asText(),
              text(t, "state"), text(t, "start_date"), text(t, "end_date"), t.hasNonNull("try_number") ? t.path("try_number").asInt() : null));
        }
      } catch (ProblemException e) {
        // the task states are a detail of the run list
      }
    }
    List<AirflowRun> out = new ArrayList<>();
    for (JsonNode r : runs) {
      String id = r.path("dag_run_id").asText();
      out.add(new AirflowRun(id, text(r, "state"), text(r, "run_type"), text(r, "run_after"), text(r, "start_date"),
          text(r, "end_date"), r.path("conf").isObject() ? r.path("conf") : M.createObjectNode(), tasks.getOrDefault(id, List.of())));
    }
    return out;
  }

  @POST
  @Path("/{dagId}/runs")
  public Response run(@PathParam("dagId") String dagId, RunInput in, @Context SecurityContext sc) {
    Airflow.repoioDag(dagId);
    Integer max = in == null ? null : in.maxRecords();
    if (max != null && max < 0) {
      throw ProblemException.badRequest("bad_max_records", "The number of records cannot be negative.");
    }
    boolean turnOn = in != null && Boolean.TRUE.equals(in.turnOn());
    airflow.configured();
    String token = airflow.token();
    String dagPath = "/api/v2/dags/" + URLEncoder.encode(dagId, StandardCharsets.UTF_8);
    JsonNode dag = airflow.call("GET", dagPath, null, token);
    boolean wasPaused = dag.path("is_paused").asBoolean(false);
    if (wasPaused && !turnOn) {
      throw ProblemException.conflict("dag_paused", "The job is turned off in Airflow. Turning it on also starts its schedule ("
          + dag.path("timetable_description").asText("its schedule") + ").");
    }
    if (wasPaused) {
      airflow.call("PATCH", dagPath + "?update_mask=is_paused", M.createObjectNode().put("is_paused", false), token);
    }
    ObjectNode body = M.createObjectNode();
    body.putNull("logical_date");
    ObjectNode conf = body.putObject("conf");
    if (max != null && max > 0) {
      conf.put("max_records", max);
    }
    JsonNode run = airflow.call("POST", dagPath + "/dagRuns", body, token);
    String who = sc.getUserPrincipal().getName();
    String detail = (max != null && max > 0 ? max + " records" : "all records") + (wasPaused ? "; turned on" : "");
    jdbi.useHandle(h -> h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'job', :t, 'run', :d)")
        .bind("a", who).bind("t", dagId).bind("d", detail).execute());
    return Response.status(201).entity(new Run(dagId, run.path("dag_run_id").asText(), max != null && max > 0 ? max : null, wasPaused)).build();
  }

  public record PauseInput(Boolean paused) {}

  /** Stops a running or queued run: Airflow marks it failed and stops its tasks (openspec/changes/p1-trial). */
  @POST
  @Path("/{dagId}/runs/{runId}/stop")
  public Response stop(@PathParam("dagId") String dagId, @PathParam("runId") String runId, @Context SecurityContext sc) {
    Airflow.repoioDag(dagId);
    airflow.configured();
    if (runId == null || runId.isBlank() || runId.length() > 250) {
      throw ProblemException.badRequest("bad_run", "Name the Airflow run to stop.");
    }
    String token = airflow.token();
    String runPath = "/api/v2/dags/" + URLEncoder.encode(dagId, StandardCharsets.UTF_8) + "/dagRuns/"
        + URLEncoder.encode(runId, StandardCharsets.UTF_8).replace("+", "%20");
    JsonNode run = airflow.call("GET", runPath, null, token);
    String state = run.path("state").asText();
    if (!"running".equals(state) && !"queued".equals(state)) {
      throw ProblemException.conflict("run_finished", "The run has already finished (" + state + ").");
    }
    airflow.call("PATCH", runPath + "?update_mask=state", M.createObjectNode().put("state", "failed"), token);
    audit(sc, dagId, "stop", runId);
    return Response.noContent().build();
  }

  /** Turns a job's schedule off or on in Airflow. */
  @POST
  @Path("/{dagId}/pause")
  public Job pause(@PathParam("dagId") String dagId, PauseInput in, @Context SecurityContext sc) {
    Airflow.repoioDag(dagId);
    airflow.configured();
    if (in == null || in.paused() == null) {
      throw ProblemException.badRequest("bad_pause", "Say whether the job is paused (true) or running on its schedule (false).");
    }
    String token = airflow.token();
    String dagPath = "/api/v2/dags/" + URLEncoder.encode(dagId, StandardCharsets.UTF_8);
    JsonNode d = airflow.call("PATCH", dagPath + "?update_mask=is_paused", M.createObjectNode().put("is_paused", in.paused()), token);
    audit(sc, dagId, in.paused() ? "pause" : "resume", null);
    List<String> tags = new ArrayList<>();
    d.path("tags").forEach(t -> tags.add(t.isTextual() ? t.asText() : t.path("name").asText()));
    return new Job(dagId, dagId.substring(0, dagId.indexOf("__")), d.path("is_paused").asBoolean(in.paused()),
        text(d, "timetable_description"), text(d, "next_dagrun_run_after"), tags);
  }

  private void audit(SecurityContext sc, String dagId, String action, String detail) {
    String who = sc.getUserPrincipal().getName();
    jdbi.useHandle(h -> h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'job', :t, :x, :d)")
        .bind("a", who).bind("t", dagId).bind("x", action).bind("d", detail).execute());
  }

  static String text(JsonNode n, String field) {
    return n.hasNonNull(field) ? n.path(field).asText() : null;
  }
}
