package com.nahdetmisr.repoio.templates;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Reads a template's body: sections of fields, custom fields and settings, as the studio writes them (ADR-0015 §2).
 * A custom field's path starts with "c:". The body is kept as JSON; this is the one place that knows its shape.
 */
final class Layout {
  static final String CUSTOM = "c:";

  /** A condition: the field is shown, or required, when another one holds a value. */
  record Condition(String effect, String field, String op, List<String> values) {}

  /** A column of a table as its author defined it; required also when the form's own settings say so. */
  record Column(String path, String en, String ar, String type, String list, boolean required) {
    boolean named() {
      return en != null && ar != null;
    }
  }

  /** A request field that holds rows: max 0 is no limit of its own; unique: columns whose values may not repeat together. */
  record Table(List<Column> columns, int min, int max, List<String> unique) {}

  /** A field on the form. table: null unless it holds rows. list: its reference list; choices: the values of an enum typed on the template. */
  record Field(String path, String type, String list, List<String> choices, boolean required, boolean readonly, String def,
      Condition condition, Condition section, Table table) {
    boolean custom() {
      return path.startsWith(CUSTOM);
    }
  }

  private final JsonNode body;
  private final Map<String, Field> fields = new LinkedHashMap<>();
  private final List<String> repeated = new ArrayList<>();

  Layout(JsonNode body) {
    this.body = body;
    Map<String, JsonNode> customs = new LinkedHashMap<>();
    body.path("customFields").forEach(c -> customs.put(CUSTOM + c.path("key").asText(), c));
    for (JsonNode s : body.path("sections")) {
      Condition sec = condition(s.path("cond"));
      for (JsonNode f : s.path("fields")) {
        String path = f.path("path").asText();
        JsonNode c = customs.get(path);
        List<String> choices = new ArrayList<>();
        (c == null ? f : c).path("enum").forEach(v -> choices.add(v.path("code").asText()));
        String list = text(f.path("list"));
        Field x = new Field(path, c == null ? null : c.path("type").asText("text"), list == null && c != null ? text(c.path("list")) : list,
            choices, f.path("required").asBoolean(false), f.path("readonly").asBoolean(false), text(f.path("def")), condition(f.path("cond")), sec,
            c != null && "array".equals(c.path("type").asText()) ? table(c, f) : null);
        if (fields.putIfAbsent(path, x) != null) {
          repeated.add(path);
        }
      }
    }
  }

  private static Table table(JsonNode definition, JsonNode onForm) {
    Map<String, JsonNode> shown = new LinkedHashMap<>();
    onForm.path("columns").forEach(x -> shown.put(x.path("path").asText(), x));
    List<Column> columns = new ArrayList<>();
    for (JsonNode c : definition.path("columns")) {
      String path = c.path("path").asText();
      boolean must = c.path("required").asBoolean(false);
      if (shown.isEmpty() || shown.containsKey(path) || must) {
        columns.add(new Column(text(c.path("path")), text(c.path("en")), text(c.path("ar")), c.path("type").asText("text"), text(c.path("list")),
            must || shown.containsKey(path) && shown.get(path).path("required").asBoolean(false)));
      }
    }
    List<String> unique = new ArrayList<>();
    onForm.path("unique").forEach(x -> unique.add(x.asText()));
    return new Table(columns, onForm.path("minRows").asInt(0), onForm.path("maxRows").asInt(0), unique);
  }

  Map<String, Field> fields() {
    return fields;
  }

  List<String> repeated() {
    return repeated;
  }

  String target() {
    return text(body.path("target"));
  }

  boolean matchCheck() {
    return body.path("settings").path("matchCheck").asBoolean(false);
  }

  List<String> matchFields() {
    List<String> out = new ArrayList<>();
    body.path("settings").path("matchFields").forEach(x -> out.add(x.asText()));
    return out;
  }

  String name(String lang) {
    return text(body.path(lang));
  }

  /** Whether a field takes part for these values: its own condition and its section's. */
  static boolean shown(Field f, Map<String, String> values) {
    return holds(f.section(), "show", values) && holds(f.condition(), "show", values);
  }

  static boolean required(Field f, Map<String, String> values, boolean byModel) {
    return byModel || f.required() || f.condition() != null && "require".equals(f.condition().effect()) && met(f.condition(), values);
  }

  private static boolean holds(Condition c, String effect, Map<String, String> values) {
    return c == null || !effect.equals(c.effect()) || met(c, values);
  }

  private static boolean met(Condition c, Map<String, String> values) {
    String v = values.get(c.field());
    boolean has = v != null && !v.isBlank();
    return switch (c.op()) {
      case "eq" -> has && c.values().contains(v);
      case "ne" -> !has || !c.values().contains(v);
      case "in" -> has && c.values().contains(v);
      default -> has;
    };
  }

  private static Condition condition(JsonNode c) {
    if (!c.isObject()) {
      return null;
    }
    List<String> v = new ArrayList<>();
    if (c.path("value").isArray()) {
      c.path("value").forEach(x -> v.add(x.asText()));
    } else if (!c.path("value").asText("").isEmpty()) {
      v.add(c.path("value").asText());
    }
    return new Condition(c.path("effect").asText("show"), c.path("field").asText(), c.path("op").asText(), v);
  }

  private static String text(JsonNode n) {
    return n == null || n.isMissingNode() || n.isNull() || n.asText().isBlank() ? null : n.asText().trim();
  }
}
