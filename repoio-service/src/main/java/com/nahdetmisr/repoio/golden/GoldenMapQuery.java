package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.entities.Domains;
import java.util.ArrayList;
import java.util.List;

/**
 * The helicopter view grouped the way a user chose (openspec/changes/ontology-helicopter-view §5): one or two
 * attributes to group by and one to find records sharing a value, counted live over the active golden records. A read
 * the user starts (CLAUDE.md rule 17), one scan with grouping sets. It returns what the summary path returns: groups
 * with counts, and master IDs in groups of 2 to {@link #SHARED_MAX} — the shared attribute's values never leave.
 * Split from {@link GoldenMapResource} (rule 18): this class owns the SQL and the field rules, the resource HTTP.
 */
public final class GoldenMapQuery {
  private static final ObjectMapper M = new ObjectMapper();
  static final int SHARED_MAX = 50;
  /** The most master IDs a live answer lists in shared groups; the console reads them for the records it draws. */
  static final int SHARED_LIMIT = 50_000;

  private final Domains.Domain d;
  final List<Domains.Field> by;
  final Domains.Field shared;

  GoldenMapQuery(Domains.Domain d, List<String> by, String shared) {
    this.d = d;
    if (by.size() > 2) {
      throw ProblemException.badRequest("too_many_levels", "Group by at most two attributes.");
    }
    List<Domains.Field> fs = new ArrayList<>();
    for (String b : by) {
      Domains.Field f = groupable(d, b);
      if (f == null) {
        throw ProblemException.badRequest("unknown_group", "Group by an attribute of the model that is not sensitive: " + b);
      }
      fs.add(f);
    }
    this.by = fs;
    this.shared = shared == null || shared.isBlank() ? null : shareable(d, shared);
    if (shared != null && !shared.isBlank() && this.shared == null) {
      throw ProblemException.badRequest("unknown_shared", "Find shared values on an attribute of the model: " + shared);
    }
  }

  /** An attribute a user may group by: its values become group names, so not an array and not sensitive. */
  public static Domains.Field groupable(Domains.Domain d, String name) {
    Domains.Field f = find(d, name);
    String c = f == null ? null : f.classification();
    return f == null || f.array() || !(c == null || "none".equals(c) || "public".equals(c) || "internal".equals(c)) ? null : f;
  }

  /** An attribute shared values are looked for on: any single value — only master IDs and counts come back. */
  static Domains.Field shareable(Domains.Domain d, String name) {
    Domains.Field f = find(d, name);
    return f == null || f.array() ? null : f;
  }

  private static Domains.Field find(Domains.Domain d, String name) {
    return d.fields().stream().filter(x -> x.json().equals(name) || x.column().equals(name)).findFirst().orElse(null);
  }

  /** One scan: level 0 (the domain), 1 and 2 by grouping sets, and per group the bands and the records sharing a value. */
  String groupsSql() {
    String act = "(status IS NULL OR status <> 'Deactivated')";
    String k1 = by.isEmpty() ? "''" : "coalesce(CAST(" + by.get(0).column() + " AS varchar), '')";
    String k2 = by.size() < 2 ? "''" : "coalesce(CAST(" + by.get(1).column() + " AS varchar), '')";
    StringBuilder sql = new StringBuilder("WITH a AS (SELECT master_id, quality_score AS q, " + k1 + " AS k1, " + k2 + " AS k2");
    if (shared != null) {
      sql.append(", trim(CAST(").append(shared.column()).append(" AS varchar)) AS sv");
    }
    sql.append(" FROM golden.").append(d.name()).append(" WHERE ").append(act).append(")");
    if (shared != null) {
      sql.append(", sh AS (").append(sharedSql()).append(")");
    }
    String sets = by.isEmpty() ? "(())" : by.size() == 1 ? "((), (k1))" : "((), (k1), (k1, k2))";
    // grouping() only takes grouped columns: the level number is built from the ones there are (3 = the whole domain)
    String g = by.isEmpty() ? "3 AS g, '' AS k1, '' AS k2" : by.size() == 1 ? "grouping(k1) * 2 + 1 AS g, k1, '' AS k2" : "grouping(k1, k2) AS g, k1, k2";
    sql.append(" SELECT ").append(g).append(", count(*) AS n, avg(q) AS v, count_if(q < 80) AS low, count_if(q >= 90) AS high, ")
        .append("count_if(q IS NULL) AS unscored, ")
        .append(shared == null ? "0" : "count_if(sh.master_id IS NOT NULL)").append(" AS shared FROM a")
        .append(shared == null ? "" : " LEFT JOIN sh ON sh.master_id = a.master_id")
        .append(" GROUP BY GROUPING SETS ").append(sets);
    return sql.toString();
  }

  /** Over `a`: the records whose shared value is on 2 to SHARED_MAX active records, with their group and its size. */
  String sharedSql() {
    return "SELECT master_id, grp, size FROM (SELECT master_id, dense_rank() OVER (ORDER BY sv) AS grp, count(*) OVER (PARTITION BY sv) AS size "
        + "FROM a WHERE length(sv) >= 3) WHERE size BETWEEN 2 AND " + SHARED_MAX;
  }

  /** The groups listed by the shared-value query, as master ID → [group, size, group key 1, group key 2]. */
  String sharedListSql() {
    String act = "(status IS NULL OR status <> 'Deactivated')";
    String k1 = by.isEmpty() ? "''" : "coalesce(CAST(" + by.get(0).column() + " AS varchar), '')";
    String k2 = by.size() < 2 ? "''" : "coalesce(CAST(" + by.get(1).column() + " AS varchar), '')";
    return "WITH a AS (SELECT master_id, trim(CAST(" + shared.column() + " AS varchar)) AS sv, " + k1 + " AS k1, " + k2 + " AS k2 FROM golden."
        + d.name() + " WHERE " + act + ") SELECT s.master_id, s.grp, s.size, a.k1, a.k2 FROM (" + sharedSql() + ") s JOIN a ON a.master_id = s.master_id"
        + " ORDER BY s.grp LIMIT " + SHARED_LIMIT;
  }

  /** The query's rows as the places the console draws (the same shape as {@link GoldenMapResource#places}). */
  static ArrayNode places(ArrayNode rows) {
    ArrayNode out = M.createArrayNode();
    for (JsonNode r : rows) {
      int g = r.path("g").asInt();
      int level = g == 3 ? 0 : g == 1 ? 1 : 2;
      ObjectNode p = out.addObject();
      p.put("level", level);
      p.put("key", level == 0 ? "" : level == 1 ? r.path("k1").asText("") : r.path("k2").asText(""));
      if (level == 2) {
        p.put("parent", r.path("k1").asText(""));
      } else {
        p.putNull("parent");
      }
      p.put("records", r.path("n").asLong()).put("high", r.path("high").asLong()).put("low", r.path("low").asLong())
          .put("unscored", r.path("unscored").asLong()).put("shared", r.path("shared").asLong());
      if (r.hasNonNull("v")) {
        p.put("avgQuality", r.path("v").asDouble());
      } else {
        p.putNull("avgQuality");
      }
    }
    return out;
  }
}
