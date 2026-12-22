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
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;

/**
 * The stewards' review queues (J5, J10): possible duplicate pairs (matched.&lt;domain&gt;_pairs) and quarantined source
 * records (quarantine.&lt;domain&gt;), read from Iceberg through Trino. A decision is written to the control plane
 * (steward_action) and applied by the mastering job, the only writer of golden tables (ADR-0020). Sensitive values
 * are not shown here: a pair is compared on its name and the identifiers the match model uses, masked by role.
 */
@Path("/api/v1/stewardship/{domain}")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class StewardshipResource {
  private static final ObjectMapper M = new ObjectMapper();
  private static final Set<String> PAIR_ACTIONS = Set.of("confirm", "reject");
  private static final Set<String> QUARANTINE_ACTIONS = Set.of("release", "discard");

  public record Decision(String action, String comment) {}

  private final Lake store;
  private final Domains domains;
  private final Jdbi jdbi;
  private final com.nahdetmisr.repoio.modeling.ModelAttributes attributes;

  public StewardshipResource(Lake store, Domains domains, Jdbi jdbi, com.nahdetmisr.repoio.modeling.ModelAttributes attributes) {
    this.store = store;
    this.domains = domains;
    this.jdbi = jdbi;
    this.attributes = attributes;
  }

  private Map<String, String> pending(String domain, String kind) {
    Map<String, String> out = new HashMap<>();
    jdbi.useHandle(h -> h.createQuery("SELECT target, action FROM steward_action WHERE domain = :d AND kind = :k AND applied_at IS NULL")
        .bind("d", domain).bind("k", kind).map((rs, ctx) -> Map.entry(rs.getString(1), rs.getString(2)))
        .forEach(e -> out.put(e.getKey(), e.getValue())));
    return out;
  }

  @GET
  @Path("/pairs")
  public ObjectNode pairs(@PathParam("domain") String domain, @QueryParam("status") @DefaultValue("open") String status,
      @QueryParam("limit") @DefaultValue("50") int limit, @QueryParam("offset") @DefaultValue("0") int offset,
      @QueryParam("band") List<String> bands, @QueryParam("hiMin") @DefaultValue("0.95") double hiMin,
      @QueryParam("midMin") @DefaultValue("0.9") double midMin, @QueryParam("age") List<String> ages,
      @QueryParam("slaDays") @DefaultValue("3") int slaDays, @QueryParam("pending") String pending, @QueryParam("q") String q) {
    Domains.Domain d = attributes.golden(domain);  // the name attribute is the model's (ADR-0028)
    String name = d.nameColumn();
    // One page; total applies every filter, byBand and byAge the other filters (a visual filter card each). The band
    // and age limits are the console's (the model's review thresholds, the steward SLA).
    Map<String, String> waiting = pending(d.name(), "pair");
    PairQuery pq = new PairQuery(status, bands, hiMin, midMin, ages, slaDays, pending, q, List.copyOf(waiting.keySet()));
    Filter all = pq.where(null);
    // the page, its total and the filter cards are independent reads: run side by side (performance-baseline)
    var rowsF = store.async("SELECT pair_id, left_uid, right_uid, match_probability, match_weight, decision, model_version, status, "
        + "CAST(created_at AS varchar) AS created_at, decided_by, CAST(decided_at AS varchar) AS decided_at FROM matched." + d.name()
        + "_pairs" + all.where + " ORDER BY match_probability DESC, pair_id OFFSET " + Math.max(0, offset)
        + " LIMIT " + Math.max(1, Math.min(limit, 500)), all.params.toArray());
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
        + placeholders(keys.size()) + ")", keys.toArray());
    var mastersF = masters.isEmpty() ? null : store.async("SELECT master_id, " + name + " AS name, phone_key, quality_score, status FROM golden."
        + d.name() + " WHERE master_id IN (" + placeholders(masters.size()) + ")", masters.toArray());
    if (keysF != null) {
      GoldenStore.get(keysF).forEach(r -> side.put("n:" + r.path("source_key").asText(), r));
    }
    if (mastersF != null) {
      GoldenStore.get(mastersF).forEach(r -> side.put("g:" + r.path("master_id").asText(), r));
    }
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
      p.put("pendingAction", waiting.get(r.path("pair_id").asText()));
      p.set("left", sideOf(r.path("left_uid").asText(), side));
      p.set("right", sideOf(r.path("right_uid").asText(), side));
    });
    Counts.Answer a = Counts.Answer.of(countsF);
    out.put("total", a.number("total"));
    out.put("offset", Math.max(0, offset));
    ObjectNode byBand = out.putObject("byBand");
    a.card("byBand").forEach(byBand::put);
    ObjectNode byAge = out.putObject("byAge");
    a.card("byAge").forEach(byAge::put);
    out.put("pendingCount", waiting.isEmpty() ? 0 : a.number("pendingCount"));
    return out;
  }

  private static List<String> clean(List<String> l) {
    return l == null ? List.of() : l.stream().filter(x -> x != null && !x.isBlank()).toList();
  }

  /** The review queue's filters; where(skip) leaves one out ("band", "age" or "pending"). */
  private record PairQuery(String status, List<String> bands, double hiMin, double midMin, List<String> ages, int slaDays,
      String pending, String q, List<String> waiting) {
    String bandSql() {
      return "CASE WHEN match_probability >= ? THEN 'hi' WHEN match_probability >= ? THEN 'mid' ELSE 'lo' END";
    }

    /** Age band against today's date, given as a parameter (two: today, then the SLA days), so a read stays cacheable for the day. */
    String ageSql() {
      return "CASE WHEN date_diff('day', CAST(created_at AS date), CAST(? AS date)) <= 1 THEN 'new' "
          + "WHEN date_diff('day', CAST(created_at AS date), CAST(? AS date)) <= ? THEN 'near' ELSE 'over' END";
    }

    List<Object> ageParams() {
      String today = java.time.LocalDate.now().toString();
      return List.of(today, today, slaDays);
    }

    /** The total and the band, age and pending cards from one read; status and q apply to all of them. */
    Counts counts(String table) {
      StringBuilder w = new StringBuilder(" WHERE status = ?");
      List<Object> p = new ArrayList<>(List.of(status));
      if (q != null && !q.isBlank()) {
        String like = "%" + q.trim().toLowerCase() + "%";
        w.append(" AND (lower(left_uid) LIKE ? OR lower(right_uid) LIKE ? OR pair_id = ?)");
        p.add(like);
        p.add(like);
        p.add(q.trim());
      }
      Counts c = new Counts(table, w.toString(), p);
      List<String> bs = bands == null ? List.of() : bands.stream().filter(x -> List.of("hi", "mid", "lo").contains(x)).toList();
      if (!bs.isEmpty()) {
        List<Object> fp = new ArrayList<>(List.of(hiMin, midMin));
        fp.addAll(bs);
        c.flag("band", bandSql() + " IN (" + placeholders(bs.size()) + ")", fp.toArray());
      }
      List<String> as = ages == null ? List.of() : ages.stream().filter(x -> List.of("new", "near", "over").contains(x)).toList();
      if (!as.isEmpty()) {
        List<Object> fp = new ArrayList<>(ageParams());
        fp.addAll(as);
        c.flag("age", ageSql() + " IN (" + placeholders(as.size()) + ")", fp.toArray());
      }
      if ("only".equals(pending) || "exclude".equals(pending)) {
        c.flag("pending", waiting.isEmpty() ? ("only".equals(pending) ? "1 = 0" : "1 = 1")
            : "pair_id " + ("only".equals(pending) ? "" : "NOT ") + "IN (" + placeholders(waiting.size()) + ")", waiting.isEmpty()
            ? new Object[0] : waiting.toArray());
      }
      if (!waiting.isEmpty()) {
        c.flag("isWaiting", "pair_id IN (" + placeholders(waiting.size()) + ")", waiting.toArray());
      }
      java.util.function.Function<String, List<String>> but = skip -> java.util.stream.Stream.of("band", "age", "pending")
          .filter(x -> !x.equals(skip)).filter(c::has).toList();
      c.count("total", but.apply(null));
      c.card("byBand", bandSql(), List.of(hiMin, midMin), but.apply("band"), 3);
      c.card("byAge", ageSql(), ageParams(), but.apply("age"), 3);
      if (!waiting.isEmpty()) {
        List<String> pw = new ArrayList<>(but.apply("pending"));
        pw.add("isWaiting");
        c.count("pendingCount", pw);
      }
      return c;
    }

    Filter where(String skip) {
      StringBuilder w = new StringBuilder(" WHERE status = ?");
      List<Object> p = new ArrayList<>(List.of(status));
      List<String> bs = bands == null ? List.of() : bands.stream().filter(x -> List.of("hi", "mid", "lo").contains(x)).toList();
      if (!"band".equals(skip) && !bs.isEmpty()) {
        w.append(" AND ").append(bandSql()).append(" IN (").append(placeholders(bs.size())).append(")");
        p.add(hiMin);
        p.add(midMin);
        p.addAll(bs);
      }
      List<String> as = ages == null ? List.of() : ages.stream().filter(x -> List.of("new", "near", "over").contains(x)).toList();
      if (!"age".equals(skip) && !as.isEmpty()) {
        w.append(" AND ").append(ageSql()).append(" IN (").append(placeholders(as.size())).append(")");
        p.addAll(ageParams());
        p.addAll(as);
      }
      if (!"pending".equals(skip) && ("only".equals(pending) || "exclude".equals(pending))) {
        if (waiting.isEmpty()) {
          w.append("only".equals(pending) ? " AND 1 = 0" : "");
        } else {
          w.append(" AND pair_id ").append("only".equals(pending) ? "" : "NOT ").append("IN (").append(placeholders(waiting.size())).append(")");
          p.addAll(waiting);
        }
      }
      if (q != null && !q.isBlank()) {
        String like = "%" + q.trim().toLowerCase() + "%";
        w.append(" AND (lower(left_uid) LIKE ? OR lower(right_uid) LIKE ? OR pair_id = ?)");
        p.add(like);
        p.add(like);
        p.add(q.trim());
      }
      return new Filter(w.toString(), p);
    }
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

  @POST
  @Path("/pairs/{pairId}")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response decidePair(@PathParam("domain") String domain, @PathParam("pairId") String pairId, Decision body,
      @Context SecurityContext sc) {
    Domains.Domain d = domains.get(domain);
    String action = body == null ? null : body.action();
    if (action == null || !PAIR_ACTIONS.contains(action)) {
      throw ProblemException.badRequest("unknown_action", "A pair is confirmed (same record) or rejected (different records).");
    }
    ArrayNode p = store.query("SELECT status FROM matched." + d.name() + "_pairs WHERE pair_id = ?", pairId);
    if (p.isEmpty()) {
      throw ProblemException.notFound("No such pair.");
    }
    if (!"open".equals(p.get(0).path("status").asText())) {
      throw ProblemException.conflict("pair_decided", "This pair is already decided.");
    }
    return record(d.name(), "pair", pairId, action, body.comment(), sc);
  }

  @GET
  @Path("/quarantine")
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
        + "CAST(resolved_at AS varchar) AS resolved_at, resolved_by" + ruleCols + groups.columns() + " FROM quarantine." + d.name() + all.where
        + " ORDER BY received_at DESC, source_key OFFSET " + Math.max(0, offset) + " LIMIT " + Math.max(1, Math.min(limit, 500)),
        all.params.toArray());
    var groupsF = groups.grouped() ? store.async(groups.countsSql("quarantine." + d.name(), all.where), all.params.toArray()) : null;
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
      c.flag("rule", "element_at(dq_failures, 1) IN (" + placeholders(rs.size()) + ")", rs.toArray());
      both.add("rule");
    }
    if (!ss.isEmpty()) {
      c.flag("source", "source_system IN (" + placeholders(ss.size()) + ")", ss.toArray());
      both.add("source");
    }
    c.count("total", both);
    c.aggregate("oldest", "CAST(min(CASE WHEN {c} THEN received_at END) AS varchar)", both);
    c.card("byRule", "COALESCE(element_at(dq_failures, 1), '')", List.of(), both.contains("source") ? List.of("source") : List.of(), 500);
    c.card("bySource", "source_system", List.of(), both.contains("rule") ? List.of("rule") : List.of(), 500);
    var countsF = c.async(store);
    Map<String, String> waiting = pending(d.name(), "quarantine");
    UserPrincipal me = (UserPrincipal) sc.getUserPrincipal();
    boolean privileged = me != null && (me.has(com.nahdetmisr.repoio.auth.Role.STEWARD) || me.has(com.nahdetmisr.repoio.auth.Role.ADMIN));
    ObjectNode out = M.createObjectNode();
    out.set("rules", dq.json());
    ArrayNode items = out.putArray("items");
    GoldenStore.get(rowsF).forEach(r -> {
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

  private record Filter(String where, List<Object> params) {
    Filter and(String more, List<String> values) {
      List<Object> p = new ArrayList<>(params);
      p.addAll(values);
      return new Filter(where + more, p);
    }
  }

  private static Filter filter(Domains.Domain d, String status, List<String> rules, List<String> sources, String q) {
    StringBuilder w = new StringBuilder(" WHERE status = ?");
    List<Object> p = new ArrayList<>(List.of(status));
    List<String> rs = rules == null ? List.of() : rules.stream().filter(x -> x != null && !x.isBlank()).toList();
    if (!rs.isEmpty()) {
      w.append(" AND element_at(dq_failures, 1) IN (").append(placeholders(rs.size())).append(")");
      p.addAll(rs);
    }
    List<String> ss = sources == null ? List.of() : sources.stream().filter(x -> x != null && !x.isBlank()).toList();
    if (!ss.isEmpty()) {
      w.append(" AND source_system IN (").append(placeholders(ss.size())).append(")");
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
  @Path("/quarantine/{sourceKey}")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response decideQuarantine(@PathParam("domain") String domain, @PathParam("sourceKey") String sourceKey, Decision body,
      @Context SecurityContext sc) {
    Domains.Domain d = domains.get(domain);
    String action = body == null ? null : body.action();
    if (action == null || !QUARANTINE_ACTIONS.contains(action)) {
      throw ProblemException.badRequest("unknown_action", "A quarantined record is released (accepted as it is) or discarded.");
    }
    if ("release".equals(action) && (body.comment() == null || body.comment().isBlank())) {
      throw ProblemException.badRequest("comment_required", "Say why the record is accepted despite its data quality failures.");
    }
    ArrayNode q = store.query("SELECT status FROM quarantine." + d.name() + " WHERE source_key = ? AND status = 'open'", sourceKey);
    if (q.isEmpty()) {
      throw ProblemException.notFound("No open quarantined record with this source key.");
    }
    return record(d.name(), "quarantine", sourceKey, action, body.comment(), sc);
  }

  private Response record(String domain, String kind, String target, String action, String comment, SecurityContext sc) {
    UserPrincipal me = (UserPrincipal) sc.getUserPrincipal();
    UUID id = UUID.randomUUID();
    try {
      jdbi.useHandle(h -> h.createUpdate("INSERT INTO steward_action (id, domain, kind, target, action, comment, actor_id) "
              + "VALUES (:id, :d, :k, :t, :a, :c, :u)")
          .bind("id", id).bind("d", domain).bind("k", kind).bind("t", target).bind("a", action)
          .bind("c", comment == null || comment.isBlank() ? null : comment.trim()).bind("u", me.id()).execute());
    } catch (org.jdbi.v3.core.statement.UnableToExecuteStatementException e) {
      throw ProblemException.conflict("decision_pending", "A decision on this item is already waiting to be applied.");
    }
    ObjectNode out = M.createObjectNode().put("id", id.toString()).put("domain", domain).put("kind", kind).put("target", target)
        .put("action", action).put("state", "pending");
    return Response.accepted(out).build();
  }

  private static String placeholders(int n) {
    return String.join(", ", java.util.Collections.nCopies(n, "?"));
  }
}
