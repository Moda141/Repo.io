package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.entities.Domains;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The helicopter view of a domain (openspec/changes/ontology-helicopter-view): its golden records counted per
 * governorate and city, with their average quality, how many are low and how many share a mobile, and the groups of
 * golden records sharing one. Read from the stream's summary only (console-read-path §3) — never the golden table —
 * so it holds counts and master IDs, no attribute value finer than a city and no mobile number.
 */
@Path("/api/v1/goldenRecords/{domain}/map")
@Produces(MediaType.APPLICATION_JSON)
public class GoldenMapResource {
  private static final ObjectMapper M = new ObjectMapper();
  /** The golden table's place columns, first one present; the stream reads the same (summary.py PLACE1 / PLACE2). */
  static final List<String> PLACE1 = List.of("state_id", "governorate", "region");
  static final List<String> PLACE2 = List.of("city", "district", "area");
  private static final String SEP = "\u001f";

  private final Lake store;
  private final com.nahdetmisr.repoio.modeling.ModelAttributes attributes;

  public GoldenMapResource(Lake store, com.nahdetmisr.repoio.modeling.ModelAttributes attributes) {
    this.store = store;
    this.attributes = attributes;
  }

  @GET
  public ObjectNode map(@PathParam("domain") String domain) {
    Domains.Domain d = attributes.golden(domain);
    ObjectNode out = M.createObjectNode();
    out.put("domain", d.name());
    // the place columns, with the name a list filter takes (eq=<field>=<value>) to read one place's records
    ArrayNode levels = out.putArray("levels");
    for (List<String> names : List.of(PLACE1, PLACE2)) {
      Domains.Field f = names.stream().map(d::byColumn).filter(java.util.Objects::nonNull).findFirst().orElse(null);
      if (f == null) {
        break;
      }
      levels.addObject().put("column", f.column()).put("field", f.json());
    }
    ArrayNode rows;
    try {
      rows = store.query("SELECT kind, k, n, v FROM golden." + d.name() + "_summary WHERE kind IN "
          + "('place1', 'place2', 'placeLow1', 'placeLow2', 'placeHigh1', 'placeHigh2', 'placeNone1', 'placeNone2', "
          + "'placeShared1', 'placeShared2', 'shared')");
    } catch (RuntimeException e) {
      rows = M.createArrayNode();  // the stream has not built the summary yet
    }
    out.set("places", places(rows));
    ObjectNode shared = out.putObject("shared");
    for (JsonNode r : rows) {
      if ("shared".equals(r.path("kind").asText())) {
        shared.putArray(r.path("k").asText()).add(r.path("n").asLong()).add(r.path("v").asLong());
      }
    }
    return out;
  }

  /** One entry per place: key, its parent (a city's governorate), records, average quality, high / low / unscored, shared. */
  static ArrayNode places(ArrayNode rows) {
    Map<String, ObjectNode> by = new LinkedHashMap<>();
    for (JsonNode r : rows) {
      String kind = r.path("kind").asText();
      if (kind.equals("shared")) {
        continue;
      }
      String level = kind.substring(kind.length() - 1);
      String key = r.path("k").asText("");
      ObjectNode p = by.computeIfAbsent(level + ":" + key, x -> {
        ObjectNode o = M.createObjectNode();
        int i = key.indexOf(SEP);
        o.put("level", Integer.parseInt(level));
        o.put("key", i < 0 ? key : key.substring(i + 1));
        o.put("parent", i < 0 ? null : key.substring(0, i));
        o.put("records", 0).put("high", 0).put("low", 0).put("unscored", 0).put("shared", 0).putNull("avgQuality");
        return o;
      });
      long n = r.path("n").asLong(0);
      switch (kind.substring(0, kind.length() - 1)) {
        case "place" -> {
          p.put("records", n);
          if (r.hasNonNull("v")) {
            p.put("avgQuality", r.path("v").asDouble());
          }
        }
        case "placeLow" -> p.put("low", n);
        case "placeHigh" -> p.put("high", n);
        case "placeNone" -> p.put("unscored", n);
        case "placeShared" -> p.put("shared", n);
        default -> { }
      }
    }
    ArrayNode out = M.createArrayNode();
    by.values().forEach(out::add);
    return out;
  }
}
