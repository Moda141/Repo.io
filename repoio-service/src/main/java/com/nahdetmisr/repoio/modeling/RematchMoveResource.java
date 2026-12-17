package com.nahdetmisr.repoio.modeling;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.jdbi.v3.core.Jdbi;

/**
 * One move of a re-match preview, to check it before applying (openspec/changes/rematch-move-compare): the HTTP side.
 * Stewards and admins, as the rest of re-match; the reads are RematchMoves'.
 */
@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class RematchMoveResource {
  private static final Pattern DOMAIN = Pattern.compile("^[a-z][a-z0-9_]{0,39}$");
  private static final Pattern SOURCE_KEY = Pattern.compile("^[a-z0-9][a-z0-9_-]{0,39}:\\S{1,200}$");
  /** the preview's shadow tables exist from done until it is applied, cancelled or expires */
  private static final String READABLE = "('done', 'apply_requested')";

  private final Jdbi jdbi;
  private final RematchMoves moves;

  public RematchMoveResource(Jdbi jdbi, RematchMoves moves) {
    this.jdbi = jdbi;
    this.moves = moves;
  }

  /** from / to: the master IDs the results listed for the record (to empty when it starts a new golden record). */
  @GET
  @Path("/rematch/{run}/moves")
  public RematchMoves.Move move(@PathParam("run") UUID runId, @QueryParam("sourceKey") String sourceKey,
      @QueryParam("from") String from, @QueryParam("to") String to) {
    if (sourceKey == null || !SOURCE_KEY.matcher(sourceKey).matches()) {
      throw ProblemException.badRequest("bad_source_key", "A source record key looks like c4c:00163E….");
    }
    String domain = domainOf(runId).orElseThrow(() -> ProblemException.conflict("preview_gone",
        "This preview is not available any more (applied, cancelled or expired). Start a new preview to check moves."));
    if (!DOMAIN.matcher(domain).matches()) {
      throw ProblemException.conflict("bad_domain", "The re-match's domain is not readable.");
    }
    RematchMoves.Move m = moves.read(domain, sourceKey, blank(from), blank(to));
    if (m == null) {
      throw ProblemException.notFound("This record is not in the preview.");
    }
    return m;
  }

  private Optional<String> domainOf(UUID runId) {
    return jdbi.withHandle(h -> {
      Optional<String> status = h.createQuery("SELECT status FROM rematch_run WHERE id = :id").bind("id", runId)
          .mapTo(String.class).findOne();
      if (status.isEmpty()) {
        throw ProblemException.notFound("No such re-match.");
      }
      return h.createQuery("SELECT domain FROM rematch_run WHERE id = :id AND status IN " + READABLE
              + " AND (expires_at IS NULL OR expires_at > now())").bind("id", runId).mapTo(String.class).findOne();
    });
  }

  private static String blank(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
