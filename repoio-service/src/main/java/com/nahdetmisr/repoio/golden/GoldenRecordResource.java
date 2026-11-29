package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.SecurityContext;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Golden customers (M3), read from Iceberg through Trino. Sensitive values are masked by classification (ADR-0022):
 * national ID (restricted) shows its last 4 digits only; personal and confidential values need the STEWARD or ADMIN
 * role until repository access lands (M5).
 */
@Path("/api/v1/goldenRecords/customer")
@Produces(MediaType.APPLICATION_JSON)
public class GoldenRecordResource {
  private static final ObjectMapper M = new ObjectMapper();
  private static final Pattern MASTER_ID = Pattern.compile("^GR-C-[0-9]{6,}$");
  private static final Set<String> PERSONAL = Set.of("mobile1", "mobile2", "mobile3", "phone", "whatsapp",
      "contactMobile", "email", "taxNumber");
  private static final Map<String, String> CAMEL = Map.ofEntries(
      Map.entry("master_id", "masterId"), Map.entry("name_en", "nameEn"), Map.entry("account_type", "accountType"),
      Map.entry("commercial_register", "commercialRegister"), Map.entry("tax_number", "taxNumber"),
      Map.entry("national_id", "nationalId"), Map.entry("parent_name", "parentName"),
      Map.entry("linked_account_id", "linkedAccountId"), Map.entry("contact_mobile", "contactMobile"),
      Map.entry("main_territory_id", "mainTerritoryId"), Map.entry("territory1_id", "territory1Id"),
      Map.entry("territory2_id", "territory2Id"), Map.entry("final_subject", "finalSubject"),
      Map.entry("promotion_group", "promotionGroup"), Map.entry("classification_group", "classificationGroup"),
      Map.entry("final_stages", "finalStages"), Map.entry("sales_areas", "salesAreas"),
      Map.entry("source_keys", "sourceKeys"), Map.entry("quality_score", "qualityScore"),
      Map.entry("rule_version", "ruleVersion"), Map.entry("model_version", "modelVersion"),
      Map.entry("created_at", "createdAt"), Map.entry("changed_at", "changedAt"),
      Map.entry("state_id", "stateId"), Map.entry("postal_code", "postalCode"),
      Map.entry("sales_district", "salesDistrict"), Map.entry("source_key", "sourceKey"),
      Map.entry("source_system", "sourceSystem"), Map.entry("source_id", "sourceId"),
      Map.entry("received_at", "receivedAt"), Map.entry("old_value", "oldValue"), Map.entry("new_value", "newValue"),
      Map.entry("change_id", "changeId"), Map.entry("dq_failures", "dqFailures"));

  private final GoldenStore store;

  public GoldenRecordResource(GoldenStore store) {
    this.store = store;
  }

  @GET
  public ObjectNode list(@QueryParam("q") String q, @QueryParam("status") String status,
      @QueryParam("offset") @DefaultValue("0") int offset, @QueryParam("limit") @DefaultValue("50") int limit,
      @Context SecurityContext sc) {
    int lim = Math.max(1, Math.min(limit, 500));
    int off = Math.max(0, offset);
    StringBuilder where = new StringBuilder(" WHERE 1 = 1");
    List<Object> p = new ArrayList<>();
    if (status != null && !status.isBlank()) {
      where.append(" AND status = ?");
      p.add(status.trim());
    }
    if (q != null && !q.isBlank()) {
      String term = q.trim();
      String like = "%" + term.toLowerCase() + "%";
      where.append(" AND (lower(name) LIKE ? OR lower(coalesce(name_en, '')) LIKE ? OR master_id = ? OR mobile1 = ?)");
      p.add(like);
      p.add(like);
      p.add(term);
      p.add(term);
    }
    ArrayNode rows = store.query("SELECT " + GoldenStore.COLS + " FROM golden.customer" + where
        + " ORDER BY changed_at DESC OFFSET " + off + " LIMIT " + lim, p.toArray());
    ArrayNode total = store.query("SELECT count(*) AS n FROM golden.customer" + where, p.toArray());
    ObjectNode out = M.createObjectNode();
    out.put("total", total.isEmpty() ? 0 : total.get(0).path("n").asLong());
    ArrayNode items = out.putArray("items");
    rows.forEach(r -> items.add(record((ObjectNode) r, me(sc))));
    return out;
  }

  @GET
  @Path("/stats")
  public ObjectNode stats() {
    ObjectNode out = M.createObjectNode();
    ArrayNode g = store.query("SELECT count(*) AS total, count_if(status = 'Active') AS active, "
        + "count_if(status = 'Deactivated') AS deactivated, avg(quality_score) AS avg_quality, "
        + "CAST(max(changed_at) AS varchar) AS last_change FROM golden.customer");
    ArrayNode pairs = store.query("SELECT count_if(status = 'open') AS open_pairs, count(*) AS pairs FROM matched.customer_pairs");
    ArrayNode q = store.query("SELECT count_if(status = 'open') AS quarantined FROM quarantine.customer");
    ArrayNode raw = store.query("SELECT count(*) AS raw FROM raw.customer");
    JsonNode a = g.isEmpty() ? M.createObjectNode() : g.get(0);
    out.put("total", a.path("total").asLong(0));
    out.put("active", a.path("active").asLong(0));
    out.put("deactivated", a.path("deactivated").asLong(0));
    out.set("avgQuality", a.path("avg_quality").isMissingNode() ? M.nullNode() : a.path("avg_quality"));
    out.set("lastChange", a.path("last_change").isMissingNode() ? M.nullNode() : a.path("last_change"));
    out.put("openPairs", pairs.isEmpty() ? 0 : pairs.get(0).path("open_pairs").asLong(0));
    out.put("quarantined", q.isEmpty() ? 0 : q.get(0).path("quarantined").asLong(0));
    out.put("rawRecords", raw.isEmpty() ? 0 : raw.get(0).path("raw").asLong(0));
    return out;
  }

  @GET
  @Path("/{masterId}")
  public ObjectNode get(@PathParam("masterId") String masterId, @Context SecurityContext sc) {
    if (!MASTER_ID.matcher(masterId).matches()) {
      throw ProblemException.badRequest("master_id_format", "A customer masterId looks like GR-C-000184.");
    }
    ArrayNode rows = store.query("SELECT " + GoldenStore.COLS + " FROM golden.customer WHERE master_id = ?", masterId);
    if (rows.isEmpty()) {
      throw ProblemException.notFound("No such golden record.");
    }
    UserPrincipal me = me(sc);
    ObjectNode out = M.createObjectNode();
    out.set("record", record((ObjectNode) rows.get(0), me));
    ArrayNode sources = out.putArray("sources");
    store.query("SELECT s.source_key, s.source_system, s.source_id, CAST(s.received_at AS varchar) AS received_at, "
            + "s.name, s.account_type, s.mobile1, s.email, s.state_id, s.city, s.quality_score, "
            + "json_format(CAST(s.dq_failures AS JSON)) AS dq_failures, x.method "
            + "FROM golden.customer_xref x JOIN staged.customer s ON s.source_key = x.source_key "
            + "WHERE x.master_id = ? ORDER BY s.received_at DESC", masterId)
        .forEach(r -> sources.add(record((ObjectNode) r, me)));
    ArrayNode changes = out.putArray("changes");
    store.query("SELECT change_id, field, old_value, new_value, source_key, rule_version, "
            + "CAST(changed_at AS varchar) AS changed_at FROM golden.customer_change_log WHERE master_id = ? "
            + "ORDER BY changed_at DESC LIMIT 500", masterId)
        .forEach(r -> changes.add(maskChange(camel((ObjectNode) r), me)));
    return out;
  }

  private static UserPrincipal me(SecurityContext sc) {
    return (UserPrincipal) sc.getUserPrincipal();
  }

  static ObjectNode record(ObjectNode row, UserPrincipal me) {
    ObjectNode c = camel(row);
    ObjectNode address = M.createObjectNode();
    for (String f : List.of("stateId", "city", "street", "postalCode", "salesDistrict")) {
      if (c.has(f)) {
        address.set(f, c.remove(f));
      }
    }
    if (!address.isEmpty()) {
      c.set("address", address);
    }
    mask(c, me);
    return c;
  }

  private static ObjectNode camel(ObjectNode row) {
    ObjectNode c = M.createObjectNode();
    List<String> names = new ArrayList<>();
    row.fieldNames().forEachRemaining(names::add);
    for (String n : names) {
      c.set(CAMEL.getOrDefault(n, n), row.get(n));
    }
    return c;
  }

  static void mask(ObjectNode c, UserPrincipal me) {
    boolean privileged = me.has(Role.STEWARD) || me.has(Role.ADMIN);
    JsonNode nid = c.get("nationalId");
    if (nid != null && nid.isTextual()) {
      String v = nid.asText();
      c.put("nationalId", "•".repeat(Math.max(0, v.length() - 4)) + v.substring(Math.max(0, v.length() - 4)));
    }
    if (!privileged) {
      for (String f : PERSONAL) {
        JsonNode v = c.get(f);
        if (v != null && v.isTextual()) {
          String s = v.asText();
          c.put(f, s.length() <= 4 ? "••••" : s.substring(0, Math.min(3, s.length())) + "•".repeat(s.length() - 6 > 0 ? s.length() - 6 : 1) + s.substring(s.length() - 3));
        }
      }
    }
    c.put("masked", !privileged);
  }

  private static ObjectNode maskChange(ObjectNode change, UserPrincipal me) {
    String field = change.path("field").asText();
    String camel = CAMEL.getOrDefault(field, field);
    boolean privileged = me.has(Role.STEWARD) || me.has(Role.ADMIN);
    if ("nationalId".equals(camel) || (!privileged && PERSONAL.contains(camel))) {
      change.put("oldValue", change.path("oldValue").isNull() ? null : "••••");
      change.put("newValue", change.path("newValue").isNull() ? null : "••••");
    }
    change.put("field", camel);
    return change;
  }
}
