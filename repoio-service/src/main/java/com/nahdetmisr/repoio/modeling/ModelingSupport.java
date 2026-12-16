package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.ProblemException;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import org.jdbi.v3.core.Handle;

/**
 * What the modeling resources share (split from ModelingResource, CLAUDE.md rule 18): JSON in and out, the config
 * audit, the input checks and the summaries the audit writes.
 */
final class ModelingSupport {

  static final ObjectMapper M = new ObjectMapper();

  private ModelingSupport() {}

  static Catalogue.Domain domain(Catalogue catalogue, String name) {
    Catalogue.Domain d = catalogue.get(name);
    if (d == null) {
      throw ProblemException.notFound("Unknown domain: " + name);
    }
    return d;
  }

  static List<String> names(List<String> l) {
    return list(l).stream().map(n -> Catalogue.snake(n.trim())).toList();
  }

  static String sensitivity(List<Catalogue.AttributeDef> defs) {
    List<String> s = new ArrayList<>();
    defs.stream().filter(a -> !"none".equals(a.sensitivity())).forEach(a -> s.add(a.name() + "=" + a.sensitivity()));
    return defs.size() + " attributes" + (s.isEmpty() ? "" : " (sensitive: " + String.join(", ", s) + ")");
  }

  static List<String> lowered(List<Catalogue.AttributeDef> before, List<Catalogue.AttributeDef> after) {
    List<String> out = new ArrayList<>();
    for (Catalogue.AttributeDef a : after) {
      before.stream().filter(b -> b.name().equals(a.name())).findFirst().ifPresent(b -> {
        if (Catalogue.LEVELS.indexOf(a.sensitivity()) < Catalogue.LEVELS.indexOf(b.sensitivity())) {
          out.add(a.name() + " " + b.sensitivity() + " → " + a.sensitivity());
        }
      });
    }
    return out;
  }

  static void audit(Handle h, String actor, String kind, String target, String action, String detail) {
    h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, :k, :t, :x, :d)")
        .bind("a", actor).bind("k", kind).bind("t", target).bind("x", action).bind("d", detail).execute();
  }

  static MatchRules matchRules(String json) throws SQLException {
    if (json == null || json.isBlank()) {
      return MatchRules.empty();
    }
    try {
      return M.readValue(json, MatchRules.class);
    } catch (JsonProcessingException e) {
      throw new SQLException(e);
    }
  }

  static List<String> strings(String json) throws SQLException {
    try {
      return M.readValue(json, new TypeReference<List<String>>() {});
    } catch (JsonProcessingException e) {
      throw new SQLException(e);
    }
  }

  static String json(Object o) {
    try {
      return M.writeValueAsString(o);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  static List<String> list(List<String> l) {
    return l == null ? List.of() : l;
  }

  static String text(String s, String problem) {
    if (s == null || s.isBlank()) {
      throw ProblemException.badRequest("name_required", problem);
    }
    return s.trim();
  }

  static String blank(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
