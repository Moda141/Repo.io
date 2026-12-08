package com.nahdetmisr.repoio.stewardship;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.GoldenStore;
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

  private final GoldenStore store;
  private final Domains domains;
  private final Jdbi jdbi;
  private final com.nahdetmisr.repoio.modeling.ModelAttributes attributes;

  public StewardshipResource(GoldenStore store, Domains domains, Jdbi jdbi, com.nahdetmisr.repoio.modeling.ModelAttributes attributes) {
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
    var totalF = store.async("SELECT count(*) AS n FROM matched." + d.name() + "_pairs" + all.where, all.params.toArray());
    Filter nb = pq.where("band");
    var bandF = store.async("SELECT " + pq.bandSql() + " AS k, count(*) AS n FROM matched." + d.name() + "_pairs" + nb.where + " GROUP BY 1",
        withBand(pq, nb.params).toArray());
    Filter na = pq.where("age");
    var ageF = store.async("SELECT " + pq.ageSql() + " AS k, count(*) AS n FROM matched." + d.name() + "_pairs" + na.where + " GROUP BY 1",
        withAge(pq, na.params).toArray());
    java.util.concurrent.CompletableFuture<ArrayNode> pendF = null;
    if (!waiting.isEmpty()) {
      Filter np = pq.where("pending");
      List<Object> pp = new ArrayList<>(np.params);
      pp.addAll(waiting.keySet());
      pendF = store.async("SELECT count(*) AS n FROM matched." + d.name() + "_pairs" + np.where + (np.where.isEmpty() ? " WHERE" : " AND")
          + " pair_id IN (" + placeholders(waiting.size()) + ")", pp.toArray());
    }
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
    ArrayNode t = GoldenStore.get(totalF);
    out.put("total", t.isEmpty() ? 0 : t.get(0).path("n").asLong());
    out.put("offset", Math.max(0, offset));
    ObjectNode byBand = out.putObject("byBand");
    GoldenStore.get(bandF).forEach(r -> byBand.put(r.path("k").asText(), r.path("n").asLong()));
    ObjectNode byAge = out.putObject("byAge");
    GoldenStore.get(ageF).forEach(r -> byAge.put(r.path("k").asText(), r.path("n").asLong()));
    long second = 0;
    if (pendF != null) {
      ArrayNode c = GoldenStore.get(pendF);
      second = c.isEmpty() ? 0 : c.get(0).path("n").asLong();
    }
    out.put("pendingCount", second);
    return out;
  }

  private static List<Object> withBand(PairQuery pq, List<Object> params) {
    List<Object> p = new ArrayList<>(List.of(pq.hiMin, pq.midMin));
    p.addAll(params);
    return p;
  }

  private static List<Object> withAge(PairQuery pq, List<Object> params) {
    List<Object> p = new ArrayList<>(List.of(pq.slaDays));
    p.addAll(params);
    return p;
  }

  /** The review queue's filters; where(skip) leaves one out ("band", "age" or "pending"). */
  private record PairQuery(String status, List<String> bands, double hiMin, double midMin, List<String> ages, int slaDays,
      String pending, String q, List<String> waiting) {
    String bandSql() {
      return "CASE WHEN match_probability >= ? THEN 'hi' WHEN match_probability >= ? THEN 'mid' ELSE 'lo' END";
    }

    String ageSql() {
      return "CASE WHEN date_diff('day', CAST(created_at AS date), current_date) <= 1 THEN 'new' "
          + "WHEN date_diff('day', CAST(created_at AS date), current_date) <= ? THEN 'near' ELSE 'over' END";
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
        p.add(slaDays);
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
      @QueryParam("rule") List<String> rules, @QueryParam("source") List<String> sources, @QueryParam("q") String q) {
    Domains.Domain d = attributes.golden(domain);  // the name attribute is the model's (ADR-0028)
    // One page, filtered on the server; the counts per rule and per source apply the other filters (each card counts
    // what the other filters leave), and total applies all of them.
    Filter all = filter(d, status, rules, sources, q);
    // the page, its total and the two filter cards are independent reads: run side by side (performance-baseline)
    var rowsF = store.async("SELECT source_key, source_system, source_id, batch_id, CAST(received_at AS varchar) AS received_at, "
        + d.nameColumn() + " AS name, json_format(CAST(dq_failures AS JSON)) AS dq_failures, quality_score, status, "
        + "CAST(resolved_at AS varchar) AS resolved_at, resolved_by FROM quarantine." + d.name() + all.where
        + " ORDER BY received_at DESC, source_key OFFSET " + Math.max(0, offset) + " LIMIT " + Math.max(1, Math.min(limit, 500)),
        all.params.toArray());
    Filter noRule = filter(d, status, List.of(), sources, q);
    var ruleF = store.async("SELECT COALESCE(element_at(dq_failures, 1), '') AS k, count(*) AS n FROM quarantine." + d.name() + noRule.where
        + " GROUP BY 1", noRule.params.toArray());
    Filter noSource = filter(d, status, rules, List.of(), q);
    var sourceF = store.async("SELECT source_system AS k, count(*) AS n FROM quarantine." + d.name() + noSource.where + " GROUP BY 1",
        noSource.params.toArray());
    var totalF = store.async("SELECT count(*) AS n, CAST(min(received_at) AS varchar) AS oldest FROM quarantine." + d.name() + all.where,
        all.params.toArray());
    Map<String, String> waiting = pending(d.name(), "quarantine");
    ObjectNode out = M.createObjectNode();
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
    });
    ObjectNode byRule = out.putObject("byRule");
    GoldenStore.get(ruleF).forEach(r -> byRule.put(r.path("k").asText(), r.path("n").asLong()));
    ObjectNode bySource = out.putObject("bySource");
    GoldenStore.get(sourceF).forEach(r -> bySource.put(r.path("k").asText(), r.path("n").asLong()));
    ArrayNode t = GoldenStore.get(totalF);
    out.put("total", t.isEmpty() ? 0 : t.get(0).path("n").asLong());
    out.put("oldest", t.isEmpty() ? null : t.get(0).path("oldest").asText(null));
    out.put("offset", Math.max(0, offset));
    return out;
  }

  private record Filter(String where, List<Object> params) {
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
