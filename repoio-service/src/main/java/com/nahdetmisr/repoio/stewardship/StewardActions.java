package com.nahdetmisr.repoio.stewardship;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.nahdetmisr.repoio.api.ProblemException;
import jakarta.ws.rs.core.Response;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;
import org.jdbi.v3.core.statement.UnableToExecuteStatementException;

/**
 * A steward's decisions in the control plane (steward_action): recorded here, applied by the mastering job, the only
 * writer of golden tables (ADR-0020).
 */
final class StewardActions {
  private final Jdbi jdbi;

  StewardActions(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  /** What waits to be applied: target → action. */
  Map<String, String> pending(String domain, String kind) {
    Map<String, String> out = new HashMap<>();
    jdbi.useHandle(h -> h.createQuery("SELECT target, action FROM steward_action WHERE domain = :d AND kind = :k AND applied_at IS NULL")
        .bind("d", domain).bind("k", kind).map((rs, ctx) -> Map.entry(rs.getString(1), rs.getString(2)))
        .forEach(e -> out.put(e.getKey(), e.getValue())));
    return out;
  }

  /** What was decided on these targets and applied, the newest first: target → decisions. */
  Map<String, ArrayNode> applied(String domain, String kind, List<String> targets) {
    Map<String, ArrayNode> out = new HashMap<>();
    if (targets.isEmpty()) {
      return out;
    }
    jdbi.useHandle(h -> h.createQuery("SELECT a.target, a.action, a.comment, u.username, a.applied_at, a.outcome FROM steward_action a "
            + "JOIN app_user u ON u.id = a.actor_id WHERE a.domain = :d AND a.kind = :k AND a.applied_at IS NOT NULL AND a.target IN (<t>) "
            + "ORDER BY a.applied_at DESC")
        .bind("d", domain).bind("k", kind).bindList("t", targets)
        .map((rs, ctx) -> {
          out.computeIfAbsent(rs.getString("target"), t -> JsonNodeFactory.instance.arrayNode()).addObject()
              .put("action", rs.getString("action")).put("comment", rs.getString("comment")).put("by", rs.getString("username"))
              .put("at", rs.getTimestamp("applied_at").toInstant().toString()).put("outcome", rs.getString("outcome"));
          return 1;
        }).list());
    return out;
  }

  Response record(String domain, String kind, String target, String action, String comment, UUID by) {
    UUID id = UUID.randomUUID();
    try {
      jdbi.useHandle(h -> h.createUpdate("INSERT INTO steward_action (id, domain, kind, target, action, comment, actor_id) "
              + "VALUES (:id, :d, :k, :t, :a, :c, :u)")
          .bind("id", id).bind("d", domain).bind("k", kind).bind("t", target).bind("a", action)
          .bind("c", comment == null || comment.isBlank() ? null : comment.trim()).bind("u", by).execute());
    } catch (UnableToExecuteStatementException e) {
      throw ProblemException.conflict("decision_pending", "A decision on this item is already waiting to be applied.");
    }
    return Response.accepted(JsonNodeFactory.instance.objectNode().put("id", id.toString()).put("domain", domain).put("kind", kind)
        .put("target", target).put("action", action).put("state", "pending")).build();
  }
}
