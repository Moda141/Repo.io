package com.nahdetmisr.repoio.stewardship;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.Counts;
import com.nahdetmisr.repoio.golden.GoldenStore;
import com.nahdetmisr.repoio.golden.Lake;
import com.nahdetmisr.repoio.modeling.ModelAttributes;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.jdbi.v3.core.Jdbi;

/**
 * The stewards' queue of possible duplicates (J5): matched.&lt;domain&gt;_pairs, read from Iceberg through Trino, who
 * reviews which, and the decisions, applied by the mastering job. Sensitive values are not shown here: a pair is compared
 * on its name and the identifiers the match model uses, masked by role.
 */
@Path("/api/v1/stewardship/{domain}/pairs")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class PairResource {
  private static final ObjectMapper M = new ObjectMapper();
  private static final Set<String> ACTIONS = Set.of("confirm", "reject");
  private static final int MOST = 500;

  public record Decision(String action, String comment) {}

  /** assignee: a username; none puts the pairs back in the queue. */
  public record Assign(List<String> pairs, String assignee, String note) {}

  private final Lake store;
  private final Domains domains;
  private final ModelAttributes attributes;
  private final StewardActions actions;
  private final PairAssignments assignments;

  public PairResource(Lake store, Domains domains, Jdbi jdbi, ModelAttributes attributes) {
    this.store = store;
    this.domains = domains;
    this.attributes = attributes;
    this.actions = new StewardActions(jdbi);
    this.assignments = new PairAssignments(jdbi);
  }

  @GET
  public ObjectNode pairs(@PathParam("domain") String domain, @QueryParam("status") @DefaultValue("open") String status,
      @QueryParam("limit") @DefaultValue("50") int limit, @QueryParam("offset") @DefaultValue("0") int offset,
      @QueryParam("band") List<String> bands, @QueryParam("hiMin") @DefaultValue("0.95") double hiMin,
      @QueryParam("midMin") @DefaultValue("0.9") double midMin, @QueryParam("age") List<String> ages,
      @QueryParam("slaDays") @DefaultValue("3") int slaDays, @QueryParam("pending") String pending, @QueryParam("q") String q,
      @QueryParam("assigned") String assigned, @Context SecurityContext sc) {
    Domains.Domain d = attributes.golden(domain);  // the name attribute is the model's (ADR-0028)
    String name = d.nameColumn();
    // One page; total applies every filter, byBand and byAge the other filters (a visual filter card each). The band
    // and age limits are the console's (the model's review thresholds, the steward SLA).
    Map<String, String> waiting = actions.pending(d.name(), "pair");
    boolean none = "none".equals(assigned);
    List<String> theirs = assigned == null || assigned.isBlank() ? null
        : assignments.pairsOf(d.name(), none ? null : "me".equals(assigned) ? sc.getUserPrincipal().getName() : assigned);
    PairQuery pq = new PairQuery(status, bands, hiMin, midMin, ages, slaDays, pending, q, List.copyOf(waiting.keySet()), theirs, none);
    Filter all = pq.where(null);
    // the page, its total and the filter cards are independent reads: run side by side (performance-baseline)
    var rowsF = store.async("SELECT pair_id, left_uid, right_uid, match_probability, match_weight, decision, model_version, status, "
        + "CAST(created_at AS varchar) AS created_at, decided_by, CAST(decided_at AS varchar) AS decided_at FROM matched." + d.name()
        + "_pairs" + all.where() + ("open".equals(status) ? " ORDER BY match_probability DESC, pair_id" : " ORDER BY decided_at DESC NULLS LAST, pair_id") + " OFFSET " + Math.max(0, offset)
        + " LIMIT " + Math.max(1, Math.min(limit, 500)), all.params().toArray());
    // the total and every card from one read: each card leaves out its own filter (performance-baseline)
    var countsF = pq.counts("matched." + d.name() + "_pairs").async(store);
    ArrayNode rows = GoldenStore.get(rowsF);
    List<String> keys = new ArrayList<>();
    List<String> masters = new ArrayList<>();
    rows.forEach(r -> List.of(r.path("left_uid").asText(), r.path("right_uid").asText()).forEach(u -> {
      if (u.startsWith("n:")) {
        keys.add(u.substring(2));
      } else if (u.startsWith("g:")) {
        masters.add(u.substring(2));
      }
    }));
    Map<String, JsonNode> side = new HashMap<>();
    var keysF = keys.isEmpty() ? null : store.async("SELECT s.source_key, s.source_system, s." + name + " AS name, s.phone_key, s.quality_score, x.master_id FROM staged."
        + d.name() + " s LEFT JOIN golden." + d.name() + "_xref x ON x.source_key = s.source_key WHERE s.source_key IN ("
        + Filter.placeholders(keys.size()) + ")", keys.toArray());
    var mastersF = masters.isEmpty() ? null : store.async("SELECT master_id, " + name + " AS name, phone_key, quality_score, status FROM golden."
        + d.name() + " WHERE master_id IN (" + Filter.placeholders(masters.size()) + ")", masters.toArray());
    if (keysF != null) {
      GoldenStore.get(keysF).forEach(r -> side.put("n:" + r.path("source_key").asText(), r));
    }
    if (mastersF != null) {
      GoldenStore.get(mastersF).forEach(r -> side.put("g:" + r.path("master_id").asText(), r));
    }
    Map<String, PairAssignments.Assignment> given = assignments.of(d.name(), ids(rows));
    ObjectNode out = M.createObjectNode();
    ArrayNode items = out.putArray("items");
    rows.forEach(r -> {
      ObjectNode p = items.addObject();
      p.put("pairId", r.path("pair_id").asText());
      p.set("probability", r.path("match_probability"));
      p.set("weight", r.path("match_weight"));
      p.put("modelVersion", r.path("model_version").asText(null));
      p.put("status", r.path("status").asText());
      p.put("createdAt", r.path("created_at").asText(null));
      p.put("decidedBy", r.path("decided_by").asText(null));
      p.put("decidedAt", r.path("decided_at").asText(null));
      p.put("pendingAction", waiting.get(r.path("pair_id").asText()));
      PairAssignments.Assignment a = given.get(r.path("pair_id").asText());
      p.put("assignee", a == null ? null : a.assignee());
      p.put("owner", a == null ? null : a.owner());
      p.put("assignmentNote", a == null ? null : a.note());
      p.set("left", sideOf(r.path("left_uid").asText(), side));
      p.set("right", sideOf(r.path("right_uid").asText(), side));
    });
    Counts.Answer n = Counts.Answer.of(countsF);
    out.put("total", n.number("total"));
    out.put("offset", Math.max(0, offset));
    ObjectNode byBand = out.putObject("byBand");
    n.card("byBand").forEach(byBand::put);
    ObjectNode byAge = out.putObject("byAge");
    n.card("byAge").forEach(byAge::put);
    out.put("pendingCount", waiting.isEmpty() ? 0 : n.number("pendingCount"));
    return out;
  }

  @POST
  @Path("/{pairId}")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response decidePair(@PathParam("domain") String domain, @PathParam("pairId") String pairId, Decision body,
      @Context SecurityContext sc) {
    Domains.Domain d = domains.get(domain);
    String action = body == null ? null : body.action();
    if (action == null || !ACTIONS.contains(action)) {
      throw ProblemException.badRequest("unknown_action", "A pair is confirmed (same record) or rejected (different records).");
    }
    ArrayNode p = store.query("SELECT status FROM matched." + d.name() + "_pairs WHERE pair_id = ?", pairId);
    if (p.isEmpty()) {
      throw ProblemException.notFound("No such pair.");
    }
    if (!"open".equals(p.get(0).path("status").asText())) {
      throw ProblemException.conflict("pair_decided", "This pair is already decided.");
    }
    Response recorded = actions.record(d.name(), "pair", pairId, action, body.comment(), ((UserPrincipal) sc.getUserPrincipal()).id());
    assignments.done(d.name(), pairId);
    return recorded;
  }

  /** Gives open pairs to a steward to review; the first one keeps the SLA when they are handed on. */
  @PUT
  @Path("/assignments")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response assign(@PathParam("domain") String domain, Assign in, @Context SecurityContext sc) {
    Domains.Domain d = domains.get(domain);
    List<String> pairs = in == null || in.pairs() == null ? List.of() : in.pairs().stream().distinct().toList();
    if (pairs.isEmpty() || pairs.size() > MOST) {
      throw ProblemException.badRequest("pairs_required", "Choose 1 to " + MOST + " pairs.");
    }
    ArrayNode open = store.query("SELECT pair_id FROM matched." + d.name() + "_pairs WHERE status = 'open' AND pair_id IN ("
        + Filter.placeholders(pairs.size()) + ")", pairs.toArray());
    if (ids(open).stream().distinct().count() < pairs.size()) {
      throw ProblemException.conflict("pair_decided", "Some of these pairs are already decided. Read the queue again.");
    }
    String note = blank(in.note());
    if (note != null && note.length() > 500) {
      throw ProblemException.badRequest("note_too_long", "A note has at most 500 characters.");
    }
    assignments.assign(d.name(), pairs, blank(in.assignee()), note, sc.getUserPrincipal().getName());
    return Response.noContent().build();
  }

  private static String blank(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }

  private static List<String> ids(ArrayNode rows) {
    List<String> out = new ArrayList<>();
    rows.forEach(r -> out.add(r.path("pair_id").asText()));
    return out;
  }

  private static ObjectNode sideOf(String uid, Map<String, JsonNode> side) {
    ObjectNode o = M.createObjectNode();
    JsonNode r = side.get(uid);
    o.put("uid", uid);
    o.put("kind", uid.startsWith("g:") ? "golden" : "source");
    if (uid.startsWith("g:")) {
      o.put("masterId", uid.substring(2));
    } else {
      o.put("sourceKey", uid.substring(2));
      o.put("masterId", r == null ? null : r.path("master_id").asText(null));
      o.put("sourceSystem", r == null ? null : r.path("source_system").asText(null));
    }
    o.put("name", r == null ? null : r.path("name").asText(null));
    String phone = r == null ? null : r.path("phone_key").asText(null);
    o.put("phone", phone == null || phone.length() < 7 ? phone : phone.substring(0, 4) + "•••" + phone.substring(phone.length() - 3));
    o.set("quality", r == null ? M.nullNode() : r.path("quality_score"));
    return o;
  }
}
