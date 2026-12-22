package com.nahdetmisr.repoio.stewardship;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.GoldenMapQuery;
import java.util.ArrayList;
import java.util.List;

/**
 * The groups held records belong to (openspec/changes/ontology-helicopter-view §10): the same one or two attributes the
 * ontology groups golden records by, so a record with a problem is drawn inside its own group. Only attributes that are
 * not sensitive, by {@link GoldenMapQuery#groupable}, since their values come back as group names.
 */
final class QuarantineGroups {
  private static final ObjectMapper M = new ObjectMapper();
  /** The most groups one answer counts. */
  static final int LIMIT = 2_000;

  private final List<Domains.Field> by = new ArrayList<>();
  private final List<Domains.Field> eqFields = new ArrayList<>();
  private final List<String> eqValues = new ArrayList<>();

  /** by: attributes, at most two; eq: attribute=value, repeated (an empty value: the records without one). */
  QuarantineGroups(Domains.Domain d, List<String> by, List<String> eq) {
    for (String b : by == null ? List.<String>of() : by) {
      this.by.add(field(d, b));
    }
    if (this.by.size() > 2) {
      throw ProblemException.badRequest("too_many_levels", "Group by at most two attributes.");
    }
    for (String e : eq == null ? List.<String>of() : eq) {
      int at = e.indexOf('=');
      if (at < 1) {
        throw ProblemException.badRequest("bad_filter", "A group filter is attribute=value: " + e);
      }
      eqFields.add(field(d, e.substring(0, at)));
      eqValues.add(e.substring(at + 1));
    }
  }

  private static Domains.Field field(Domains.Domain d, String name) {
    Domains.Field f = GoldenMapQuery.groupable(d, name);
    if (f == null) {
      throw ProblemException.badRequest("unknown_group", "Group by an attribute of the model that is not sensitive: " + name);
    }
    return f;
  }

  private static String key(Domains.Field f) {
    return "coalesce(CAST(\"" + f.column() + "\" AS varchar), '')";
  }

  boolean grouped() {
    return !by.isEmpty();
  }

  /** The filter on the group asked for, to add after the page's WHERE; its values are {@link #values()}. */
  String where() {
    StringBuilder w = new StringBuilder();
    eqFields.forEach(f -> w.append(" AND ").append(key(f)).append(" = ?"));
    return w.toString();
  }

  List<String> values() {
    return eqValues;
  }

  /** The record's group, as columns g0 and g1 of the page's read. */
  String columns() {
    StringBuilder s = new StringBuilder();
    for (int i = 0; i < by.size(); i++) {
      s.append(", ").append(key(by.get(i))).append(" AS g").append(i);
    }
    return s.toString();
  }

  /** Held records per group and first failed check. */
  String countsSql(String table, String where) {
    String keys = by.size() == 1 ? key(by.get(0)) + " AS g0" : key(by.get(0)) + " AS g0, " + key(by.get(1)) + " AS g1";
    return "SELECT " + keys + ", count(*) AS n FROM " + table + where + " GROUP BY " + (by.size() == 1 ? "1" : "1, 2")
        + " ORDER BY n DESC LIMIT " + LIMIT;
  }

  ArrayNode keysOf(JsonNode row) {
    ArrayNode out = M.createArrayNode();
    for (int i = 0; i < by.size(); i++) {
      out.add(row.path("g" + i).asText(""));
    }
    return out;
  }

  ArrayNode counts(ArrayNode rows) {
    ArrayNode out = M.createArrayNode();
    rows.forEach(r -> out.addObject().put("records", r.path("n").asLong()).set("keys", keysOf(r)));
    return out;
  }
}
