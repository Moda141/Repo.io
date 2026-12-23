package com.nahdetmisr.repoio.stewardship;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.GoldenStore;
import com.nahdetmisr.repoio.golden.Lake;
import com.nahdetmisr.repoio.modeling.ModelAttributes;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.jdbi.v3.core.Jdbi;

/**
 * Chains of possible duplicates (openspec/changes/match-chains): records that would be one golden record through each other
 * while something speaks against it, with the split the stream suggests. Read only: a steward's answer is the ordinary
 * decision of each pair ({@link PairResource}).
 */
@Path("/api/v1/stewardship/{domain}/chains")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class ChainResource {
  private static final ObjectMapper M = new ObjectMapper();
  private static final int MOST = 50;

  private final Lake store;
  private final ModelAttributes attributes;
  private final StewardActions actions;

  public ChainResource(Lake store, Jdbi jdbi, ModelAttributes attributes) {
    this.store = store;
    this.attributes = attributes;
    this.actions = new StewardActions(jdbi);
  }

  /** The chains with a pair still open, newest first, at most 50; total counts all of them. */
  @GET
  public ObjectNode chains(@PathParam("domain") String domain) {
    Domains.Domain d = attributes.golden(domain);
    String table = "matched." + d.name();
    ArrayNode rows = store.query(Set.of("pair_ids"), "WITH undecided AS (SELECT DISTINCT c.chain_id FROM " + table + "_chains c CROSS JOIN "
        + "UNNEST(c.pair_ids) AS u(pid) JOIN " + table + "_pairs p ON p.pair_id = u.pid WHERE p.status = 'open') "
        + "SELECT c.chain_id, json_format(CAST(c.pair_ids AS JSON)) AS pair_ids, c.detail, CAST(c.created_at AS varchar) AS created_at, "
        + "count(*) OVER () AS total FROM " + table + "_chains c JOIN undecided u ON u.chain_id = c.chain_id "
        + "ORDER BY c.created_at DESC, c.chain_id LIMIT " + MOST);
    List<JsonNode> details = new ArrayList<>();
    Set<String> uids = new LinkedHashSet<>();
    Set<String> pairIds = new LinkedHashSet<>();
    for (JsonNode r : rows) {
      JsonNode detail = parse(r.path("detail").asText());
      details.add(detail);
      detail.path("nodes").forEach(n -> uids.add(n.asText()));
      r.path("pair_ids").forEach(p -> pairIds.add(p.asText()));
    }
    var pairsF = pairIds.isEmpty() ? null : store.async("SELECT pair_id, left_uid, right_uid, status FROM " + table
        + "_pairs WHERE pair_id IN (" + Filter.placeholders(pairIds.size()) + ")", pairIds.toArray());
    PairSides sides = PairSides.read(store, d, uids);
    Map<String, JsonNode> pairs = new HashMap<>();
    if (pairsF != null) {
      GoldenStore.get(pairsF).forEach(p -> pairs.put(p.path("pair_id").asText(), p));
    }
    Map<String, String> waiting = actions.pending(d.name(), "pair");
    ObjectNode out = M.createObjectNode();
    out.put("total", rows.isEmpty() ? 0 : rows.get(0).path("total").asLong());
    ArrayNode items = out.putArray("items");
    for (int i = 0; i < rows.size(); i++) {
      items.add(chain(rows.get(i), details.get(i), sides, pairs, waiting));
    }
    return out;
  }

  private static ObjectNode chain(JsonNode row, JsonNode detail, PairSides sides, Map<String, JsonNode> pairs, Map<String, String> waiting) {
    ObjectNode o = M.createObjectNode();
    o.put("chainId", row.path("chain_id").asText());
    o.put("createdAt", row.path("created_at").asText(null));
    o.put("exact", detail.path("exact").asBoolean());
    Map<String, Integer> at = new HashMap<>();
    ArrayNode records = o.putArray("records");
    for (JsonNode n : detail.path("nodes")) {
      ObjectNode side = sides.of(n.asText());
      JsonNode label = detail.path("labels").path(records.size());
      side.put("group", label.isInt() ? label.asInt() : null);
      at.put(n.asText(), records.size());
      records.add(side);
    }
    ArrayNode links = o.putArray("links");
    for (JsonNode e : detail.path("edges")) {
      ObjectNode l = links.addObject();
      l.set("a", e.path("a"));
      l.set("b", e.path("b"));
      l.set("weight", e.path("w"));
      l.set("probability", e.path("p"));
    }
    ArrayNode asked = o.putArray("pairs");
    for (JsonNode id : row.path("pair_ids")) {
      JsonNode p = pairs.get(id.asText());
      Integer a = p == null ? null : at.get(p.path("left_uid").asText());
      Integer b = p == null ? null : at.get(p.path("right_uid").asText());
      if (a != null && b != null) {
        asked.addObject().put("pairId", id.asText()).put("a", Math.min(a, b)).put("b", Math.max(a, b))
            .put("status", p.path("status").asText()).put("pendingAction", waiting.get(id.asText()));
      }
    }
    return o;
  }

  private static JsonNode parse(String json) {
    try {
      return M.readTree(json);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("unreadable chain", e);
    }
  }
}
