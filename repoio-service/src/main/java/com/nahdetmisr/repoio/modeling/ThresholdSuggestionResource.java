package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.io.IOException;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;

/**
 * Suggested thresholds of a model version (openspec/changes/threshold-suggestion): from the decided pairs its last training
 * scored with the weights it saved. It changes nothing: the owner puts them in the draft, or not.
 */
@Path("/api/v1/models/{id}/threshold-suggestion")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class ThresholdSuggestionResource {
  private static final ObjectMapper M = new ObjectMapper();
  private static final double DEAREST = 1000;

  private final Jdbi jdbi;

  public ThresholdSuggestionResource(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  private record Version(double review, double auto, String training) {}

  @GET
  public ObjectNode suggest(@PathParam("id") UUID id, @QueryParam("wrongMerge") @DefaultValue("10") double wrongMerge,
      @QueryParam("missed") @DefaultValue("5") double missed, @QueryParam("review") Double review, @QueryParam("autoMerge") Double autoMerge) {
    if (!(wrongMerge >= 1 && wrongMerge <= DEAREST && missed >= 1 && missed <= DEAREST)) {
      throw ProblemException.badRequest("suggestion_costs", "Each cost is between 1 and " + (int) DEAREST + ".");
    }
    if (!share(review) || !share(autoMerge)) {
      throw ProblemException.badRequest("suggestion_thresholds", "A threshold is between 0 and 1.");
    }
    // the training's scores hold only while the version keeps the weights it saved: changing its roles clears them
    Version v = jdbi.withHandle(h -> h.createQuery("SELECT m.review, m.auto_merge, (SELECT t.result::text FROM model_training t "
            + "WHERE t.model_id = m.id AND t.status = 'done' AND m.match_weights <> '{}'::jsonb ORDER BY t.requested_at DESC LIMIT 1) "
            + "AS training FROM data_model m WHERE m.id = :id")
        .bind("id", id).map((rs, ctx) -> new Version(rs.getDouble("review"), rs.getDouble("auto_merge"), rs.getString("training")))
        .findOne()).orElseThrow(() -> ProblemException.notFound("No such model."));
    JsonNode training = read(v.training());
    ObjectNode out = training.path("saved").asBoolean(false) && training.path("quality").has("scored")
        ? new ThresholdSuggestion(training.path("quality").path("scored"), wrongMerge, missed)
            .suggest(review == null ? v.review() : review, autoMerge == null ? v.auto() : autoMerge)
        : M.createObjectNode().put("state", "not_trained");
    out.put("wrongMerge", wrongMerge);
    out.put("missed", missed);
    return out;
  }

  private static boolean share(Double v) {
    return v == null || v >= 0 && v <= 1;
  }

  private static JsonNode read(String json) {
    try {
      return json == null ? M.createObjectNode() : M.readTree(json);
    } catch (IOException e) {
      throw new java.io.UncheckedIOException(e);
    }
  }
}
