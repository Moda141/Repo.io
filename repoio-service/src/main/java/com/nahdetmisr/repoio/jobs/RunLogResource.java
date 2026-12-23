package com.nahdetmisr.repoio.jobs;

import com.fasterxml.jackson.databind.JsonNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/** Why a run failed, with its log, so nobody has to open Airflow for it (openspec/changes/run-error-details). */
@Path("/api/v1/jobs/{dagId}/runs/{runId}/log")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class RunLogResource {
  /** The log of one try of a task; no task when the run stopped before any started. */
  public record Answer(String task, String state, Integer tryNumber, RunLog log) {}

  private final Airflow airflow;

  public RunLogResource(Airflow airflow) {
    this.airflow = airflow;
  }

  @GET
  public Answer log(@PathParam("dagId") String dagId, @PathParam("runId") String runId, @QueryParam("task") String task) {
    Airflow.repoioDag(dagId);
    if (runId.isBlank() || runId.length() > 250) {
      throw ProblemException.badRequest("bad_run", "Name the Airflow run.");
    }
    airflow.configured();
    String token = airflow.token(), run = "/api/v2/dags/" + part(dagId) + "/dagRuns/" + part(runId) + "/taskInstances";
    JsonNode t = pick(airflow.call("GET", run + "?limit=100", null, token).path("task_instances"), task);
    if (t == null) {
      return new Answer(null, null, null, null);
    }
    String id = t.path("task_id").asText();
    int tries = t.path("try_number").asInt(0);
    RunLog log = tries < 1 ? null : RunLog.of(airflow.call("GET", run + "/" + part(id) + "/logs/" + tries + "?full_content=true", null, token));
    return new Answer(id, JobRunResource.text(t, "state"), tries, log);
  }

  /** The task that was named, else the one that failed, else the last. */
  private static JsonNode pick(JsonNode tasks, String named) {
    JsonNode last = null, failed = null;
    for (JsonNode t : tasks) {
      if (t.path("task_id").asText().equals(named)) {
        return t;
      }
      failed = failed == null && "failed".equals(t.path("state").asText()) ? t : failed;
      last = t;
    }
    if (named != null && !named.isBlank()) {
      throw ProblemException.notFound("The run has no task " + named + ".");
    }
    return failed != null ? failed : last;
  }

  private static String part(String s) {
    return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20");
  }
}
