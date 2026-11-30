package com.nahdetmisr.repoio.audit;

import com.nahdetmisr.repoio.auth.Role;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.time.OffsetDateTime;
import java.util.List;
import org.jdbi.v3.core.Jdbi;

/**
 * The audit log (J18): the append-only sign-in, change request and steward decision records of the control plane,
 * newest first. Read only; the tables reject updates and deletes (ADR-0022). Hash chain and WORM storage arrive in M5.
 */
@Path("/api/v1/audit")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed(Role.ADMIN_NAME)
public class AuditResource {
  public record Entry(OffsetDateTime at, String area, String action, String actor, String object, Boolean success,
      String detail) {}

  private final Jdbi jdbi;

  public AuditResource(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  @GET
  public List<Entry> list(@QueryParam("area") String area, @QueryParam("q") String q,
      @QueryParam("limit") @DefaultValue("200") int limit) {
    String sql = "SELECT * FROM ("
        + " SELECT e.at, 'access' AS area, e.event AS action, e.username AS actor, e.username AS object, e.success, e.detail"
        + "   FROM auth_event e"
        + " UNION ALL"
        + " SELECT ce.at, 'request', coalesce(ce.from_state, '') || ' → ' || ce.to_state, u.username, cr.cr_number, true, ce.comment"
        + "   FROM change_request_event ce JOIN change_request cr ON cr.id = ce.change_request_id JOIN app_user u ON u.id = ce.actor_id"
        + " UNION ALL"
        + " SELECT sa.at, 'stewardship', sa.kind || ':' || sa.action, u.username, sa.domain || '/' || sa.target, true,"
        + "        coalesce(sa.comment, '') || CASE WHEN sa.applied_at IS NULL THEN '' ELSE ' [' || coalesce(sa.outcome, 'applied') || ']' END"
        + "   FROM steward_action sa JOIN app_user u ON u.id = sa.actor_id"
        + " UNION ALL"
        + " SELECT c.at, 'setting', c.kind || ':' || c.action, c.actor, c.target, true, c.detail FROM config_event c"
        + ") a WHERE (CAST(:area AS text) IS NULL OR area = CAST(:area AS text))"
        + " AND (CAST(:q AS text) IS NULL OR lower(actor || ' ' || object || ' ' || coalesce(detail, '')) LIKE '%' || lower(CAST(:q AS text)) || '%')"
        + " ORDER BY at DESC LIMIT :limit";
    return jdbi.withHandle(h -> h.createQuery(sql).bind("area", blank(area)).bind("q", blank(q))
        .bind("limit", Math.max(1, Math.min(limit, 1000)))
        .map((rs, ctx) -> new Entry(rs.getObject("at", OffsetDateTime.class), rs.getString("area"), rs.getString("action"),
            rs.getString("actor"), rs.getString("object"), (Boolean) rs.getObject("success"), rs.getString("detail")))
        .list());
  }

  private static String blank(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
