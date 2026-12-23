package com.nahdetmisr.repoio.stewardship;

import com.nahdetmisr.repoio.api.ProblemException;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/**
 * Who reviews which possible duplicate (openspec/changes/pair-assignment). It routes work and changes no master data. The
 * first person a pair was given to owns its SLA, and stays the owner when it is handed on (ADR-0019).
 */
final class PairAssignments {
  /** assignee and owner are usernames. */
  record Assignment(String assignee, String owner, String note, OffsetDateTime at) {}

  private final Jdbi jdbi;

  PairAssignments(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  /** The assignments of these pairs, by pair. */
  Map<String, Assignment> of(String domain, Collection<String> pairs) {
    Map<String, Assignment> out = new HashMap<>();
    if (pairs.isEmpty()) {
      return out;
    }
    jdbi.useHandle(h -> h.createQuery("SELECT p.pair_id, a.username AS assignee, o.username AS owner, p.note, p.assigned_at FROM pair_assignment p "
            + "JOIN app_user a ON a.id = p.assignee JOIN app_user o ON o.id = p.owner WHERE p.domain = :d AND p.pair_id = ANY(:p)")
        .bind("d", domain).bindArray("p", String.class, List.copyOf(pairs))
        .map((rs, c) -> Map.entry(rs.getString("pair_id"),
            new Assignment(rs.getString("assignee"), rs.getString("owner"), rs.getString("note"), rs.getObject("assigned_at", OffsetDateTime.class))))
        .forEach(e -> out.put(e.getKey(), e.getValue())));
    return out;
  }

  /** The pairs given to a person, or to anyone when username is null. */
  List<String> pairsOf(String domain, String username) {
    return jdbi.withHandle(h -> h.createQuery("SELECT p.pair_id FROM pair_assignment p JOIN app_user a ON a.id = p.assignee "
            + "WHERE p.domain = :d AND (CAST(:u AS text) IS NULL OR a.username = :u) ORDER BY p.assigned_at DESC")
        .bind("d", domain).bind("u", username).mapTo(String.class).list());
  }

  /** Gives the pairs to a steward, or with no assignee puts them back in the queue. */
  void assign(String domain, List<String> pairs, String assignee, String note, String by) {
    jdbi.useTransaction(h -> {
      if (assignee == null) {
        h.createUpdate("DELETE FROM pair_assignment WHERE domain = :d AND pair_id = ANY(:p)").bind("d", domain)
            .bindArray("p", String.class, pairs).execute();
      } else if (h.createUpdate("INSERT INTO pair_assignment (domain, pair_id, assignee, owner, assigned_by, note) "
              + "SELECT :d, x, u.id, u.id, b.id, :n FROM unnest(:p) x, app_user u, app_user b WHERE b.username = :by AND u.username = :u AND u.active "
              + "AND EXISTS (SELECT 1 FROM user_role r WHERE r.user_id = u.id AND r.role IN ('STEWARD', 'ADMIN')) "
              + "ON CONFLICT (domain, pair_id) DO UPDATE SET assignee = EXCLUDED.assignee, assigned_by = EXCLUDED.assigned_by, note = EXCLUDED.note, assigned_at = now()")
          .bind("d", domain).bindArray("p", String.class, pairs).bind("u", assignee).bind("by", by).bind("n", note).execute() == 0) {
        throw ProblemException.badRequest("not_a_steward", "Choose an active data steward.");
      }
      audit(h, by, domain, pairs, assignee);
    });
  }

  /** A decided pair waits for nobody. */
  void done(String domain, String pair) {
    jdbi.useHandle(h -> h.createUpdate("DELETE FROM pair_assignment WHERE domain = :d AND pair_id = :p").bind("d", domain).bind("p", pair).execute());
  }

  private static void audit(Handle h, String by, String domain, List<String> pairs, String assignee) {
    h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'pair', :t, :x, :d)").bind("a", by)
        .bind("t", domain).bind("x", assignee == null ? "unassign" : "assign")
        .bind("d", (assignee == null ? "" : "to " + assignee + ": ") + pairs.size() + " pairs: " + String.join(", ", pairs.subList(0, Math.min(20, pairs.size()))))
        .execute();
  }
}
