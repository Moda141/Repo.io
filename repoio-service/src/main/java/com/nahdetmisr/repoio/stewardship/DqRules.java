package com.nahdetmisr.repoio.stewardship;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.GoldenMasking;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.jdbi.v3.core.Jdbi;

/**
 * The data-quality rules a domain's stream applies (control plane `dq_rule`, written by the stream when it takes a
 * published model; openspec/changes/match-rules-in-model §5): what a held record failed, the columns each rule reads,
 * what it expects and whether it holds or flags — and a held record's values of those columns, masked for the caller.
 */
final class DqRules {
  private static final ObjectMapper M = new ObjectMapper();
  private static final Pattern COLUMN = Pattern.compile("[a-z][a-z0-9_]{0,62}");

  /** One rule as the console shows it. */
  record Rule(String id, String column, String kind, String severity, List<String> columns, String expected, String nameAr, String nameEn) {}

  private final List<Rule> rules;

  private DqRules(List<Rule> rules) {
    this.rules = rules;
  }

  static DqRules of(Jdbi jdbi, String domain) {
    List<Rule> out = new ArrayList<>();
    try {
      jdbi.useHandle(h -> h.createQuery("SELECT r.rule_id, r.column_name, r.kind, r.severity, r.columns, r.expected, v.name_ar, v.name_en FROM dq_rule r "
              + "LEFT JOIN dq_test t ON r.rule_id = 'test_' || t.id LEFT JOIN dq_test_version v ON v.test = t.id AND v.version = t.live_version "
              + "WHERE r.domain = :d ORDER BY r.rule_id").bind("d", domain)
          .map((rs, ctx) -> new Rule(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4),
              List.of((String[]) rs.getArray(5).getArray()), rs.getString(6), rs.getString(7), rs.getString(8)))
          .forEach(out::add));
    } catch (RuntimeException e) {
      // before the stream has written them (or before the migration): the page names the rules only
    }
    return new DqRules(out);
  }

  /** The columns worth reading from a held record: every rule's, when the domain knows them and they are not arrays. */
  List<String> columns(Domains.Domain d) {
    Set<String> out = new LinkedHashSet<>();
    rules.forEach(r -> r.columns().forEach(c -> {
      Domains.Field f = d.byColumn(c);
      if (COLUMN.matcher(c).matches() && f != null && !f.array()) {
        out.add(c);
      }
    }));
    return new ArrayList<>(out);
  }

  ArrayNode json() {
    ArrayNode a = M.createArrayNode();
    rules.forEach(r -> {
      ObjectNode o = a.addObject();
      o.put("id", r.id()).put("column", r.column()).put("kind", r.kind()).put("severity", r.severity()).put("expected", r.expected()).put("nameAr", r.nameAr()).put("nameEn", r.nameEn());
      ArrayNode cs = o.putArray("columns");
      r.columns().forEach(cs::add);
    });
    return a;
  }

  /** A held record's values of the columns its failed rules read, masked for the caller (ADR-0022). */
  ObjectNode values(Domains.Domain d, JsonNode row, JsonNode failures, boolean privileged) {
    ObjectNode out = M.createObjectNode();
    Set<String> failed = new LinkedHashSet<>();
    JsonNode list = failures;
    if (failures != null && failures.isTextual()) {  // json_format answers text
      try {
        list = M.readTree(failures.asText());
      } catch (java.io.IOException e) {
        list = M.createArrayNode();
      }
    }
    if (list != null) {
      list.forEach(f -> failed.add(f.asText()));
    }
    Map<String, Rule> byId = new java.util.HashMap<>();
    rules.forEach(r -> byId.put(r.id(), r));
    failed.forEach(id -> {
      Rule r = byId.get(id);
      if (r == null) {
        return;
      }
      r.columns().forEach(c -> {
        Domains.Field f = d.byColumn(c);
        JsonNode v = row.get("v_" + c);
        if (f != null && v != null && !out.has(c)) {
          out.set(c, GoldenMasking.maskValue(v, f.classification(), f.mask(), privileged));
        }
      });
    });
    return out;
  }
}
