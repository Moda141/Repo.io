package com.nahdetmisr.repoio.entities;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.ProblemException;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * The closed domain list (ARCHITECTURE.md §3, CLAUDE.md rule 14) and, per domain, what the service derives from its
 * repoio-spec JSON Schema: the validator, the master ID pattern, and the golden table columns with their
 * classification. A golden column is the snake_case of its JSON name; address fields are flattened, as the mastering
 * job stores them (repoio-stream/config/&lt;domain&gt;.yaml).
 */
public final class Domains {
  public static final List<String> NAMES = List.of("customer", "vendor", "product", "author", "employee", "store");
  private static final Map<String, String> PREFIX = Map.of("customer", "C", "vendor", "V", "product", "P",
      "author", "A", "employee", "E", "store", "S");

  /**
   * One golden column: its JSON name, parent object (address) or null, classification or null, array or not, and its
   * masking rule (full, phone, email, last4; null keeps the default of its classification).
   */
  public record Field(String json, String column, String parent, String classification, boolean array, String mask) {}

  public record Domain(String name, String prefix, Pattern masterId, EntityValidator validator, List<Field> fields,
      String nameColumn, JsonNode resolved) {
    public String example() {
      return "GR-" + prefix + "-000184";
    }

    public Field byColumn(String column) {
      return fields.stream().filter(f -> f.column().equals(column)).findFirst().orElse(null);
    }
  }

  private final Map<String, Domain> domains = new LinkedHashMap<>();

  public Domains(ObjectMapper mapper) {
    for (String d : NAMES) {
      EntityValidator v = new EntityValidator(mapper, d);
      List<Field> fields = new ArrayList<>();
      collect(mapper, v.schema(), null, fields);
      String name = v.schema().path("required").isArray() && !v.schema().path("required").isEmpty()
          ? snake(v.schema().path("required").get(0).asText()) : "name";
      domains.put(d, new Domain(d, PREFIX.get(d), Pattern.compile("^GR-" + PREFIX.get(d) + "-[0-9]{6,}$"), v,
          List.copyOf(fields), name, inline(mapper, v.schema().deepCopy())));
    }
  }

  public List<Domain> all() {
    return List.copyOf(domains.values());
  }

  public Domain get(String name) {
    Domain d = name == null ? null : domains.get(name);
    if (d == null) {
      throw ProblemException.notFound("Unknown domain. Domains: " + String.join(", ", NAMES) + ".");
    }
    return d;
  }

  public boolean has(String name) {
    return name != null && domains.containsKey(name);
  }

  private static void collect(ObjectMapper mapper, JsonNode schema, String parent, List<Field> out) {
    Iterator<Map.Entry<String, JsonNode>> it = schema.path("properties").fields();
    while (it.hasNext()) {
      Map.Entry<String, JsonNode> p = it.next();
      JsonNode prop = p.getValue();
      if (prop.path("readOnly").asBoolean(false)) {
        continue;
      }
      JsonNode resolved = prop.has("$ref") ? ref(mapper, prop.path("$ref").asText()) : prop;
      if (parent == null && "object".equals(resolved.path("type").asText())) {
        collect(mapper, resolved, p.getKey(), out);
        continue;
      }
      String cls = prop.path("x-repoio-classification").asText(resolved.path("x-repoio-classification").asText(null));
      out.add(new Field(p.getKey(), snake(p.getKey()), parent, cls, "array".equals(resolved.path("type").asText()), null));
    }
  }

  /** The schema with its ../type/*.json references inlined, for forms that cannot follow references. */
  private static JsonNode inline(ObjectMapper mapper, JsonNode n) {
    if (n.isObject()) {
      com.fasterxml.jackson.databind.node.ObjectNode o = (com.fasterxml.jackson.databind.node.ObjectNode) n;
      if (o.has("$ref") && o.path("$ref").asText().startsWith("../type/")) {
        JsonNode target = inline(mapper, ref(mapper, o.path("$ref").asText()).deepCopy());
        o.remove("$ref");
        target.fields().forEachRemaining(e -> {
          if (!e.getKey().startsWith("$") && !o.has(e.getKey())) {
            o.set(e.getKey(), e.getValue());
          }
        });
      }
      List<String> keys = new ArrayList<>();
      o.fieldNames().forEachRemaining(keys::add);
      for (String k : keys) {
        inline(mapper, o.get(k));
      }
    } else if (n.isArray()) {
      n.forEach(e -> inline(mapper, e));
    }
    return n;
  }

  private static JsonNode ref(ObjectMapper mapper, String ref) {
    String file = ref.substring(ref.lastIndexOf('/') + 1);
    try (InputStream in = Domains.class.getResourceAsStream("/json/schema/type/" + file)) {
      if (in == null) {
        throw new IllegalStateException(file + " is missing from the classpath (repoio-spec)");
      }
      return mapper.readTree(in);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  public static String snake(String camel) {
    return camel.replaceAll("(?<=[a-z0-9])([A-Z])", "_$1").toLowerCase();
  }

  public static String camel(String snake) {
    StringBuilder b = new StringBuilder();
    boolean up = false;
    for (char ch : snake.toCharArray()) {
      if (ch == '_') {
        up = true;
      } else {
        b.append(up ? Character.toUpperCase(ch) : ch);
        up = false;
      }
    }
    return b.toString();
  }
}
