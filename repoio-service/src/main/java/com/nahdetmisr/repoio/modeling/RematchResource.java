package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/**
 * Re-matching a domain with a model version (openspec/changes/rematch-with-model). The service only records what the
 * owner asked for: the stream runs the preview into shadow tables and applies it; nothing here touches the lake.
 * Preview and apply are for the people who publish the repository's model (stewards and admins) until system approval
 * workflows exist (M7), then apply is a 1-level approval.
 */
@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class RematchResource {
  private static final ObjectMapper M = new ObjectMapper();
  private static final String ACTIVE = "('queued', 'running', 'cancel_requested', 'apply_requested', 'applying')";

  /** A run; canApply: the preview is done, not expired, and its model version is the repository's published one. */
  public record Run(UUID id, String domain, UUID modelId, String modelName, int modelVersion, String status,
      String requestedBy, OffsetDateTime requestedAt, OffsetDateTime startedAt, OffsetDateTime finishedAt,
      Long totalRecords, long doneRecords, JsonNode summary, String error, String appliedBy, OffsetDateTime appliedAt,
      OffsetDateTime expiresAt, boolean canApply) {}

  private final Jdbi jdbi;

  public RematchResource(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  /** Starts a preview with this model version: every staged record of its domain, matched by its rules. */
  @POST
  @Path("/models/{id}/rematch")
  public Response start(@PathParam("id") UUID modelId, @Context SecurityContext sc) {
    String who = sc.getUserPrincipal().getName();
    UUID id = UUID.randomUUID();
    jdbi.useTransaction(h -> {
      var m = h.createQuery("SELECT domain, name, version, status, match_rules::text AS rules FROM data_model WHERE id = :id")
          .bind("id", modelId).mapToMap().findOne().orElseThrow(() -> ProblemException.notFound("No such model."));
      if ("retired".equals(m.get("status"))) {
        throw ProblemException.conflict("model_retired", "A retired model version is not re-matched: pick the draft or the published one.");
      }
      MatchRules rules = rules((String) m.get("rules"));
      if (rules.isEmpty()) {
        throw ProblemException.badRequest("no_match_rules", "Give the attributes their match roles first.");
      }
      String domain = (String) m.get("domain");
      if (active(h, domain).isPresent()) {
        throw ProblemException.conflict("rematch_running", "A re-match of " + domain + " is already running.");
      }
      // a new preview replaces the previous one's results (one set of shadow tables per domain)
      h.createUpdate("UPDATE rematch_run SET status = 'expired' WHERE domain = :d AND status = 'done'").bind("d", domain).execute();
      h.createUpdate("INSERT INTO rematch_run (id, domain, model_id, status, requested_by) VALUES (:id, :d, :m, 'queued', :who)")
          .bind("id", id).bind("d", domain).bind("m", modelId).bind("who", who).execute();
      audit(h, who, m.get("name") + " v" + m.get("version"), "rematch preview", "requested");
    });
    return Response.status(202).entity(run(id)).build();
  }

  /** The latest run of the model's domain, whatever version it was made with; 204 when there is none. */
  @GET
  @Path("/models/{id}/rematch")
  public Response latest(@PathParam("id") UUID modelId) {
    return jdbi.withHandle(h -> {
      String domain = h.createQuery("SELECT domain FROM data_model WHERE id = :id").bind("id", modelId).mapTo(String.class)
          .findOne().orElseThrow(() -> ProblemException.notFound("No such model."));
      return h.createQuery("SELECT id FROM rematch_run WHERE domain = :d ORDER BY requested_at DESC LIMIT 1").bind("d", domain)
          .mapTo(UUID.class).findOne().map(r -> Response.ok(find(h, r)).build()).orElse(Response.noContent().build());
    });
  }

  @POST
  @Path("/rematch/{run}/cancel")
  public Run cancel(@PathParam("run") UUID runId, @Context SecurityContext sc) {
    String who = sc.getUserPrincipal().getName();
    jdbi.useTransaction(h -> {
      Run r = find(h, runId);
      String to = switch (r.status()) {
        case "queued" -> "cancelled";
        case "running" -> "cancel_requested";
        default -> throw ProblemException.conflict("not_running", "Only a queued or running preview is cancelled.");
      };
      h.createUpdate("UPDATE rematch_run SET status = :s, finished_at = CASE WHEN :s = 'cancelled' THEN now() END WHERE id = :id")
          .bind("s", to).bind("id", runId).execute();
      audit(h, who, r.modelName() + " v" + r.modelVersion(), "rematch cancel", null);
    });
    return run(runId);
  }

  /** Applies a finished preview: the stream moves the records it changes and recomputes their golden records. */
  @POST
  @Path("/rematch/{run}/apply")
  public Run apply(@PathParam("run") UUID runId, @Context SecurityContext sc) {
    String who = sc.getUserPrincipal().getName();
    jdbi.useTransaction(h -> {
      Run r = find(h, runId);
      if (!"done".equals(r.status())) {
        throw ProblemException.conflict("not_previewed", "Only a finished preview is applied.");
      }
      if (!r.canApply()) {
        throw ProblemException.conflict("not_published", "Publish this model version first: a preview is applied with the "
            + "repository's published model, and within 7 days.");
      }
      h.createUpdate("UPDATE rematch_run SET status = 'apply_requested', applied_by = :who WHERE id = :id")
          .bind("who", who).bind("id", runId).execute();
      JsonNode t = r.summary() == null ? null : r.summary().path("total");
      audit(h, who, r.modelName() + " v" + r.modelVersion(), "rematch apply",
          t == null ? null : t.path("move").asLong() + " records move, " + t.path("retire").asLong() + " golden records retire");
    });
    return run(runId);
  }

  private Run run(UUID id) {
    return jdbi.withHandle(h -> find(h, id));
  }

  private static Optional<UUID> active(Handle h, String domain) {
    return h.createQuery("SELECT id FROM rematch_run WHERE domain = :d AND status IN " + ACTIVE).bind("d", domain)
        .mapTo(UUID.class).findOne();
  }

  private static Run find(Handle h, UUID id) {
    return h.createQuery("SELECT r.*, r.summary::text AS summary_text, m.name AS model_name, m.version AS model_version, "
            + "(r.status = 'done' AND (r.expires_at IS NULL OR r.expires_at > now()) AND EXISTS (SELECT 1 FROM repository p "
            + "WHERE p.model_id = r.model_id AND p.status = 'active')) AS can_apply "
            + "FROM rematch_run r JOIN data_model m ON m.id = r.model_id WHERE r.id = :id")
        .bind("id", id).map((rs, ctx) -> run(rs)).findOne().orElseThrow(() -> ProblemException.notFound("No such re-match."));
  }

  private static Run run(ResultSet rs) throws SQLException {
    JsonNode summary = null;
    String s = rs.getString("summary_text");
    if (s != null) {
      try {
        summary = M.readTree(s);
      } catch (java.io.IOException e) {
        throw new SQLException("unreadable re-match summary", e);
      }
    }
    Long total = rs.getObject("total_records", Long.class);
    return new Run(rs.getObject("id", UUID.class), rs.getString("domain"), rs.getObject("model_id", UUID.class),
        rs.getString("model_name"), rs.getInt("model_version"), rs.getString("status"), rs.getString("requested_by"),
        rs.getObject("requested_at", OffsetDateTime.class), rs.getObject("started_at", OffsetDateTime.class),
        rs.getObject("finished_at", OffsetDateTime.class), total, rs.getLong("done_records"), summary,
        rs.getString("error"), rs.getString("applied_by"), rs.getObject("applied_at", OffsetDateTime.class),
        rs.getObject("expires_at", OffsetDateTime.class), rs.getBoolean("can_apply"));
  }

  private static MatchRules rules(String json) {
    try {
      return json == null ? MatchRules.empty() : M.readValue(json, MatchRules.class);
    } catch (java.io.IOException e) {
      throw ProblemException.badRequest("bad_match_rules", "The model's match rules are unreadable.");
    }
  }

  private static void audit(Handle h, String actor, String target, String action, String detail) {
    h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'model', :t, :x, :d)")
        .bind("a", actor).bind("t", target).bind("x", action).bind("d", detail).execute();
  }
}
