package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.entities.Domains;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The helicopter view of a domain (openspec/changes/ontology-helicopter-view): its golden records counted per
 * governorate and city, with their average quality, how many are low and how many share a mobile, and the groups of
 * golden records sharing one. Read from the stream's summary only (console-read-path §3) — never the golden table —
 * so it holds counts and master IDs, no attribute value finer than a city and no mobile number. With {@code by},
 * {@code shared} or {@code custom} (the user chose, maybe nothing), the groups the user picked are counted live instead
 * ({@link GoldenMapQuery}), a read the user starts (CLAUDE.md rule 17).
 */
@Path("/api/v1/goldenRecords/{domain}/map")
@Produces(MediaType.APPLICATION_JSON)
public class GoldenMapResource {
  private static final ObjectMapper M = new ObjectMapper();
  /** The golden table's place columns, first one present; the stream reads the same (summary.py PLACE1 / PLACE2). */
  static final List<String> PLACE1 = List.of("state_id", "governorate", "region");
  static final List<String> PLACE2 = List.of("city", "district", "area");
  /** The column the summary finds shared values on (summary.py PHONE). */
  static final List<String> PHONE = List.of("mobile_1", "mobile", "phone");
  private static final String SEP = "\u001f";

  private final Lake store;
  private final com.nahdetmisr.repoio.modeling.ModelAttributes attributes;

  public GoldenMapResource(Lake store, com.nahdetmisr.repoio.modeling.ModelAttributes attributes) {
    this.store = store;
    this.attributes = attributes;
  }

  @GET
  public ObjectNode map(@PathParam("domain") String domain, @QueryParam("by") List<String> by, @QueryParam("shared") String shared,
      @QueryParam("custom") boolean custom) {
    Domains.Domain d = attributes.golden(domain);
    ObjectNode out = M.createObjectNode();
    out.put("domain", d.name());
    fields(d, out.putArray("fields"));
    if (custom || (by != null && !by.isEmpty()) || shared != null) {
      return live(d, out, by == null ? List.of() : by.stream().filter(b -> b != null && !b.isBlank()).toList(), shared);
    }
    Domains.Field phone = PHONE.stream().map(d::byColumn).filter(java.util.Objects::nonNull).findFirst().orElse(null);
    if (phone != null) {
      out.put("sharedField", phone.json());
    } else {
      out.putNull("sharedField");
    }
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
          + "('place0', 'place1', 'place2', 'placeLow0', 'placeLow1', 'placeLow2', 'placeHigh0', 'placeHigh1', 'placeHigh2', "
          + "'placeNone0', 'placeNone1', 'placeNone2', 'placeShared0', 'placeShared1', 'placeShared2', 'shared', 'sharedAt')");
    } catch (RuntimeException e) {
      rows = M.createArrayNode();  // the stream has not built the summary yet
    }
    out.set("places", places(rows));
    out.set("shared", shared(rows));
    return out;
  }

  /** The groups the user chose, counted live over the golden table. */
  private ObjectNode live(Domains.Domain d, ObjectNode out, List<String> by, String shared) {
    GoldenMapQuery q = new GoldenMapQuery(d, by, shared);
    ArrayNode levels = out.putArray("levels");
    q.by.forEach(f -> levels.addObject().put("column", f.column()).put("field", f.json()));
    if (q.shared != null) {
      out.put("sharedField", q.shared.json());
    } else {
      out.putNull("sharedField");
    }
    out.set("places", GoldenMapQuery.places(store.query(q.groupsSql())));
    ObjectNode sh = out.putObject("shared");
    if (q.shared != null) {
      for (JsonNode r : store.query(q.sharedListSql())) {
        sh.putArray(r.path("master_id").asText()).add(r.path("grp").asLong()).add(r.path("size").asLong())
            .add(r.path("k1").asText("")).add(r.path("k2").asText(""));
      }
    }
    return out;
  }

  /** What a user may pick: every single-valued attribute, with whether it may group (not sensitive) and its labels. */
  private void fields(Domains.Domain d, ArrayNode out) {
    List<com.nahdetmisr.repoio.modeling.Catalogue.AttributeDef> defs = attributes.published(d.name());
    for (Domains.Field f : d.fields()) {
      if (f.array() || GoldenMapQuery.shareable(d, f.json()) == null) {
        continue;
      }
      var def = defs.stream().filter(a -> a.name().equals(f.json()) || a.name().equals(f.column())).findFirst().orElse(null);
      out.addObject().put("field", f.json()).put("column", f.column()).put("group", GoldenMapQuery.groupable(d, f.json()) != null)
          .put("en", def == null || def.en() == null ? f.json() : def.en()).put("ar", def == null || def.ar() == null ? f.json() : def.ar());
    }
  }

  /**
   * Master ID → [group, size, place1, place2]: the groups of records sharing a value, and where each record is (the
   * "sharedAt" rows), so a place lists all of its own records sharing a value. Place values are added only when known.
   */
  static ObjectNode shared(ArrayNode rows) {
    ObjectNode out = M.createObjectNode();
    for (JsonNode r : rows) {
      if ("shared".equals(r.path("kind").asText())) {
        out.putArray(r.path("k").asText()).add(r.path("n").asLong()).add(r.path("v").asLong());
      }
    }
    for (JsonNode r : rows) {
      if ("sharedAt".equals(r.path("kind").asText())) {
        String[] k = r.path("k").asText().split(SEP, -1);
        JsonNode a = out.get(k[0]);
        if (a instanceof ArrayNode arr && k.length >= 3 && arr.size() == 2) {
          arr.add(k[1]).add(k[2]);
        }
      }
    }
    return out;
  }

  /** One entry per place: key, its parent (a city's governorate), records, average quality, high / low / unscored, shared. */
  static ArrayNode places(ArrayNode rows) {
    Map<String, ObjectNode> by = new LinkedHashMap<>();
    for (JsonNode r : rows) {
      String kind = r.path("kind").asText();
      if (kind.equals("shared") || kind.equals("sharedAt")) {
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
