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
import java.util.UUID;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/**
 * Training a draft's match weights from its data (openspec/changes/match-training). The service records the request;
 * the stream learns the weights, saves them on the draft and reports their quality on the stewards' decisions.
 */
@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class TrainingResource {
  private static final ObjectMapper M = new ObjectMapper();

  /** A training run; result: the weights per comparison and level, and precision and recall on decided pairs. */
  public record Training(UUID id, String domain, UUID modelId, String status, String requestedBy,
      OffsetDateTime requestedAt, OffsetDateTime startedAt, OffsetDateTime finishedAt, Long records, JsonNode result,
      String error) {}

  private final Jdbi jdbi;

  public TrainingResource(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  @POST
  @Path("/models/{id}/train")
  public Response start(@PathParam("id") UUID modelId, @Context SecurityContext sc) {
    String who = sc.getUserPrincipal().getName();
    UUID id = UUID.randomUUID();
    jdbi.useTransaction(h -> {
      var m = h.createQuery("SELECT domain, name, version, status, match_rules::text AS rules FROM data_model WHERE id = :id")
          .bind("id", modelId).mapToMap().findOne().orElseThrow(() -> ProblemException.notFound("No such model."));
      if (!"draft".equals(m.get("status"))) {
        throw ProblemException.conflict("not_draft", "Weights are learned for a draft and published with it: create a new version.");
      }
      if (!hasRoles((String) m.get("rules"))) {
        throw ProblemException.badRequest("no_match_rules", "Give the attributes their match roles first.");
      }
      String domain = (String) m.get("domain");
      if (h.createQuery("SELECT count(*) FROM model_training WHERE domain = :d AND status IN ('queued', 'running')").bind("d", domain)
          .mapTo(Integer.class).one() > 0) {
        throw ProblemException.conflict("training_running", "A training of " + domain + " is already running.");
      }
      h.createUpdate("INSERT INTO model_training (id, domain, model_id, status, requested_by) VALUES (:id, :d, :m, 'queued', :who)")
          .bind("id", id).bind("d", domain).bind("m", modelId).bind("who", who).execute();
      h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'model', :t, 'train', 'requested')")
          .bind("a", who).bind("t", m.get("name") + " v" + m.get("version")).execute();
    });
    return Response.status(202).entity(jdbi.withHandle(h -> find(h, id))).build();
  }

  /** The model version's latest training; 204 when it has none. */
  @GET
  @Path("/models/{id}/train")
  public Response latest(@PathParam("id") UUID modelId) {
    return jdbi.withHandle(h -> {
      if (h.createQuery("SELECT count(*) FROM data_model WHERE id = :id").bind("id", modelId).mapTo(Integer.class).one() == 0) {
        throw ProblemException.notFound("No such model.");
      }
      return h.createQuery("SELECT id FROM model_training WHERE model_id = :m ORDER BY requested_at DESC LIMIT 1").bind("m", modelId)
          .mapTo(UUID.class).findOne().map(t -> Response.ok(find(h, t)).build()).orElse(Response.noContent().build());
    });
  }

  private static boolean hasRoles(String rules) {
    try {
      JsonNode r = rules == null ? null : M.readTree(rules);
      return r != null && r.path("roles").isObject() && r.path("roles").size() > 0;
    } catch (java.io.IOException e) {
      return false;
    }
  }

  private static Training find(Handle h, UUID id) {
    return h.createQuery("SELECT *, result::text AS result_text FROM model_training WHERE id = :id").bind("id", id)
        .map((rs, ctx) -> training(rs)).findOne().orElseThrow(() -> ProblemException.notFound("No such training."));
  }

  private static Training training(ResultSet rs) throws SQLException {
    JsonNode result = null;
    String r = rs.getString("result_text");
    if (r != null) {
      try {
        result = M.readTree(r);
      } catch (java.io.IOException e) {
        throw new SQLException("unreadable training result", e);
      }
    }
    return new Training(rs.getObject("id", UUID.class), rs.getString("domain"), rs.getObject("model_id", UUID.class),
        rs.getString("status"), rs.getString("requested_by"), rs.getObject("requested_at", OffsetDateTime.class),
        rs.getObject("started_at", OffsetDateTime.class), rs.getObject("finished_at", OffsetDateTime.class),
        rs.getObject("records", Long.class), result, rs.getString("error"));
  }
}
