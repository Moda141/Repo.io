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
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;

/**
 * Source records held for their data quality (J10): quarantine.&lt;domain&gt;, read from Iceberg through Trino, and the
 * stewards' decisions on them, applied by the mastering job.
 */
@Path("/api/v1/stewardship/{domain}/quarantine")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class QuarantineResource {
  private static final ObjectMapper M = new ObjectMapper();
  private static final Set<String> ACTIONS = Set.of("release", "discard", "correct", "reprocess");

  /** values: with correct, the attributes and their new values. */
  public record Decision(String action, String comment, Map<String, String> values) {}

  /** Runs everything a data quality rule holds again. */
  public record ByRule(String rule) {}

  private final Lake store;
  private final Domains domains;
  private final Jdbi jdbi;
  private final ModelAttributes attributes;
  private final StewardActions actions;
  private final HeldCorrections corrections;

  public QuarantineResource(Lake store, Domains domains, Jdbi jdbi, ModelAttributes attributes) {
    this.store = store;
    this.domains = domains;
    this.jdbi = jdbi;
    this.attributes = attributes;
    this.actions = new StewardActions(jdbi);
    this.corrections = new HeldCorrections(jdbi);
  }

  private static List<String> clean(List<String> l) {
    return l == null ? List.of() : l.stream().filter(x -> x != null && !x.isBlank()).toList();
  }

  @GET
  public ObjectNode quarantine(@PathParam("domain") String domain, @QueryParam("status") @DefaultValue("open") String status,
      @QueryParam("limit") @DefaultValue("50") int limit, @QueryParam("offset") @DefaultValue("0") int offset,
      @QueryParam("rule") List<String> rules, @QueryParam("source") List<String> sources, @QueryParam("q") String q,
      @QueryParam("by") List<String> by, @QueryParam("eq") List<String> eq, @Context SecurityContext sc) {
    Domains.Domain d = attributes.golden(domain);  // the name attribute is the model's (ADR-0028)
    DqRules dq = DqRules.of(jdbi, d.name());  // what a held record failed, with the values it was held for
    StringBuilder ruleCols = new StringBuilder();
    dq.columns(d).forEach(c -> ruleCols.append(", CAST(\"").append(c).append("\" AS varchar) AS \"v_").append(c).append('"'));
    // One page, filtered on the server; the counts per rule and per source apply the other filters (each card counts
    // what the other filters leave), and total applies all of them.
    QuarantineGroups groups = new QuarantineGroups(d, by, eq);  // the ontology's groups, when it asks for them
    Filter all = filter(d, status, rules, sources, q).and(groups.where(), groups.values());
    // the page, its total and the two filter cards are independent reads: run side by side (performance-baseline)
    var rowsF = store.async("SELECT source_key, source_system, source_id, batch_id, CAST(received_at AS varchar) AS received_at, "
        + d.nameColumn() + " AS name, json_format(CAST(dq_failures AS JSON)) AS dq_failures, quality_score, status, "
        + "CAST(resolved_at AS varchar) AS resolved_at, resolved_by" + ruleCols + groups.columns() + " FROM quarantine." + d.name() + all.where()
        + " ORDER BY received_at DESC, source_key OFFSET " + Math.max(0, offset) + " LIMIT " + Math.max(1, Math.min(limit, 500)),
        all.params().toArray());
    var groupsF = groups.grouped() ? store.async(groups.countsSql("quarantine." + d.name(), all.where()), all.params().toArray()) : null;
    // the total, the oldest and both cards from one read: each card leaves out its own filter (performance-baseline)
    List<String> rs = clean(rules);
    List<String> ss = clean(sources);
    StringBuilder w = new StringBuilder(" WHERE status = ?");
    List<Object> wp = new ArrayList<>(List.of(status));
    if (q != null && !q.isBlank()) {
      String like = "%" + q.trim().toLowerCase() + "%";
      w.append(" AND (lower(coalesce(").append(d.nameColumn()).append(", '')) LIKE ? OR lower(source_key) LIKE ?)");
      wp.add(like);
      wp.add(like);
    }
    w.append(groups.where());
    wp.addAll(groups.values());
    Counts c = new Counts("quarantine." + d.name(), w.toString(), wp);
    List<String> both = new ArrayList<>();
    if (!rs.isEmpty()) {
      c.flag("rule", "element_at(dq_failures, 1) IN (" + Filter.placeholders(rs.size()) + ")", rs.toArray());
      both.add("rule");
    }
    if (!ss.isEmpty()) {
      c.flag("source", "source_system IN (" + Filter.placeholders(ss.size()) + ")", ss.toArray());
      both.add("source");
    }
    c.count("total", both);
    c.aggregate("oldest", "CAST(min(CASE WHEN {c} THEN received_at END) AS varchar)", both);
    c.card("byRule", "COALESCE(element_at(dq_failures, 1), '')", List.of(), both.contains("source") ? List.of("source") : List.of(), 500);
    c.card("bySource", "source_system", List.of(), both.contains("rule") ? List.of("rule") : List.of(), 500);
    var countsF = c.async(store);
    Map<String, String> waiting = actions.pending(d.name(), "quarantine");
    UserPrincipal me = (UserPrincipal) sc.getUserPrincipal();
    boolean privileged = me != null && (me.has(Role.STEWARD) || me.has(Role.ADMIN));
    ObjectNode out = M.createObjectNode();
    out.set("rules", dq.json());
    ArrayNode items = out.putArray("items");
    JsonNode page = GoldenStore.get(rowsF);
    List<String> keys = new ArrayList<>();
    page.forEach(r -> keys.add(r.path("source_key").asText()));
    Map<String, ArrayNode> tried = actions.applied(d.name(), "quarantine", keys);
    page.forEach(r -> {
      ObjectNode it = items.addObject();
      it.put("sourceKey", r.path("source_key").asText());
      it.put("sourceSystem", r.path("source_system").asText(null));
      it.put("sourceId", r.path("source_id").asText(null));
      it.put("batchId", r.path("batch_id").asText(null));
      it.put("receivedAt", r.path("received_at").asText(null));
      it.put("name", r.path("name").asText(null));
      it.set("dqFailures", r.path("dq_failures"));
      it.set("quality", r.path("quality_score"));
      it.put("status", r.path("status").asText());
      it.put("pendingAction", waiting.get(r.path("source_key").asText()));
      if (tried.containsKey(r.path("source_key").asText())) {
        it.set("decisions", tried.get(r.path("source_key").asText()));
      }
      it.set("values", dq.values(d, r, r.path("dq_failures"), privileged));
      if (groups.grouped()) {
        it.set("group", groups.keysOf(r));
      }
    });
    if (groupsF != null) {
      out.set("byGroup", groups.counts(GoldenStore.get(groupsF)));
    }
    Counts.Answer a = Counts.Answer.of(countsF);
    ObjectNode byRule = out.putObject("byRule");
    a.card("byRule").forEach(byRule::put);
    ObjectNode bySource = out.putObject("bySource");
    a.card("bySource").forEach(bySource::put);
    out.put("total", a.number("total"));
    out.put("oldest", a.text("oldest"));
    out.put("offset", Math.max(0, offset));
    return out;
  }

  private static Filter filter(Domains.Domain d, String status, List<String> rules, List<String> sources, String q) {
    StringBuilder w = new StringBuilder(" WHERE status = ?");
    List<Object> p = new ArrayList<>(List.of(status));
    List<String> rs = rules == null ? List.of() : rules.stream().filter(x -> x != null && !x.isBlank()).toList();
    if (!rs.isEmpty()) {
      w.append(" AND element_at(dq_failures, 1) IN (").append(Filter.placeholders(rs.size())).append(")");
      p.addAll(rs);
    }
    List<String> ss = sources == null ? List.of() : sources.stream().filter(x -> x != null && !x.isBlank()).toList();
    if (!ss.isEmpty()) {
      w.append(" AND source_system IN (").append(Filter.placeholders(ss.size())).append(")");
      p.addAll(ss);
    }
    if (q != null && !q.isBlank()) {
      String like = "%" + q.trim().toLowerCase() + "%";
      w.append(" AND (lower(coalesce(").append(d.nameColumn()).append(", '')) LIKE ? OR lower(source_key) LIKE ?)");
      p.add(like);
      p.add(like);
    }
    return new Filter(w.toString(), p);
  }

  @POST
  @Path("/{sourceKey}")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response decideQuarantine(@PathParam("domain") String domain, @PathParam("sourceKey") String sourceKey, Decision body,
      @Context SecurityContext sc) {
    Domains.Domain d = domains.get(domain);
    String action = body == null ? null : body.action();
    if (action == null || !ACTIONS.contains(action)) {
      throw ProblemException.badRequest("unknown_action", "A held record is released (accepted as it is), discarded, corrected or run again.");
    }
    if (Set.of("release", "correct").contains(action) && (body.comment() == null || body.comment().isBlank())) {
      throw ProblemException.badRequest("comment_required", "release".equals(action)
          ? "Say why the record is accepted despite its data quality failures." : "Say where the corrected values come from.");
    }
    Map<String, String> values = "correct".equals(action) ? HeldCorrections.checked(body.values(), attributes.published(d.name())) : Map.of();
    ArrayNode q = store.query("SELECT status FROM quarantine." + d.name() + " WHERE source_key = ? AND status = 'open'", sourceKey);
    if (q.isEmpty()) {
      throw ProblemException.notFound("No open quarantined record with this source key.");
    }
    UUID me = ((UserPrincipal) sc.getUserPrincipal()).id();
    if (!values.isEmpty()) {
      if (actions.pending(d.name(), "quarantine").containsKey(sourceKey)) {
        throw ProblemException.conflict("decision_pending", "A decision on this item is already waiting to be applied.");
      }
      corrections.save(d.name(), sourceKey, values, body.comment().trim(), me);
    }
    return actions.record(d.name(), "quarantine", sourceKey, action, body.comment(), me);
  }

  /** After a rule, a list or a test was fixed: what it holds goes through standardise and data quality again. */
  @POST
  @Path("/reprocess")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response reprocess(@PathParam("domain") String domain, ByRule in, @Context SecurityContext sc) {
    Domains.Domain d = domains.get(domain);
    if (in == null || in.rule() == null || !in.rule().matches("[A-Za-z0-9_]{1,80}")) {
      throw ProblemException.badRequest("rule_required", "Name the rule whose held records run again.");
    }
    return actions.record(d.name(), "quarantine", "rule:" + in.rule(), "reprocess", null, ((UserPrincipal) sc.getUserPrincipal()).id());
  }
}
