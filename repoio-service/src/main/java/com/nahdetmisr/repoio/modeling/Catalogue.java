package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;
import com.nahdetmisr.repoio.entities.Domains;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The rules of a repository's attributes (openspec/changes/repository-attributes, ADR-0028), per domain: the attribute
 * definitions a user writes (technical name, labels, type, sensitivity, masking rule), the contract fields offered as
 * suggestions, and the match comparisons the attributes allow. Read from the same domain definitions the mastering job
 * uses (repoio-stream/config/&lt;domain&gt;.yaml, shipped in the jar under pipeline/). Every rule mirrors
 * repoio_stream.model, so a model the service accepts is one the job can master.
 */
public class Catalogue {
  public static final List<String> TYPES = List.of("name", "text", "code", "digits", "phone", "email", "number", "date", "boolean");
  public static final List<String> LEVELS = List.of("none", "confidential", "restricted");
  public static final List<String> MASKS = List.of("full", "phone", "email", "last4");
  private static final Pattern NAME = Pattern.compile("^[a-z][a-z0-9_]{0,39}$");
  private static final Set<String> RESERVED = Set.of("master_id", "source_key", "source_system", "source_id",
      "idempotency_key", "batch_id", "received_at", "staged_at", "quality_score", "status", "rule_version",
      "model_version", "version", "created_at", "changed_at", "dq_failures", "dq_hold", "name_norm", "phone_key",
      "has_contact", "name_block", "resolved_at", "resolved_by", "source_keys", "source_agreement", "uid", "masked");
  private static final Set<String> EXACT = Set.of("email", "digits", "code", "number", "date");
  private static final ObjectMapper M = new ObjectMapper();

  /** One attribute of a repository's model, as its owner defined it. */
  public record AttributeDef(@JsonProperty("name") String name, @JsonProperty("en") String en, @JsonProperty("ar") String ar,
      @JsonProperty("type") String type, @JsonProperty("sensitivity") String sensitivity, @JsonProperty("mask") String mask) {
    /** Objects bind to the record's fields (named explicitly: the record also has a delegating creator below). */
    @JsonCreator(mode = JsonCreator.Mode.PROPERTIES)
    public AttributeDef {}

    /** A model saved before ADR-0028 (or a client still sending names) gives the technical name alone. */
    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    public static AttributeDef of(String name) {
      return new AttributeDef(name == null ? null : snake(name.trim()), null, null, null, null, null);
    }
  }

  /** A contract field offered when the user adds an attribute. */
  public record Suggestion(String name, String path, String type, String sensitivity, String mask) {}

  public record Comparison(String column, String kind) {}

  public record Domain(String name, String nameAttribute, List<Suggestion> attributes, List<Comparison> comparisons,
      List<String> blocking) {
    Suggestion suggestion(String name) {
      return attributes.stream().filter(a -> a.name().equals(name)).findFirst().orElse(null);
    }
  }

  private final Map<String, Domain> domains = new HashMap<>();

  public Catalogue() {
    ObjectMapper yaml = new ObjectMapper(new YAMLFactory());
    for (String name : Domains.NAMES) {
      try (InputStream in = Catalogue.class.getResourceAsStream("/pipeline/" + name + ".yaml")) {
        if (in == null) {
          throw new IllegalStateException("Domain definition missing from the jar: pipeline/" + name + ".yaml");
        }
        domains.put(name, read(name, yaml.readTree(in)));
      } catch (IOException e) {
        throw new UncheckedIOException(e);
      }
    }
  }

  private static Domain read(String name, JsonNode cfg) {
    String nameColumn = cfg.get("name_field").asText();
    List<Suggestion> sug = new ArrayList<>();
    cfg.path("fields").fields().forEachRemaining(e -> {
      JsonNode f = e.getValue();
      String kind = f.path("kind").asText("text");
      if (kind.equals("struct_list") || kind.equals("list")) {
        return; // repeating groups are not attributes yet
      }
      String type = e.getKey().equals(nameColumn) ? "name" : TYPES.contains(kind) ? kind : "text";
      String level = switch (f.path("classification").asText("")) {
        case "personal", "confidential" -> "confidential";
        case "restricted" -> "restricted";
        default -> "none";
      };
      String path = f.hasNonNull("parent") ? f.get("parent").asText() + "." + f.get("json").asText() : f.get("json").asText();
      sug.add(new Suggestion(e.getKey(), path, type, level, defaultMask(type)));
    });
    List<Comparison> cmp = new ArrayList<>();
    cfg.path("match").path("comparisons").forEach(c -> cmp.add(new Comparison(c.get("column").asText(), c.path("kind").asText("exact"))));
    List<String> blocking = new ArrayList<>();
    cfg.path("match").path("blocking").forEach(b -> blocking.add(b.asText()));
    return new Domain(name, nameColumn, List.copyOf(sug), List.copyOf(cmp), List.copyOf(blocking));
  }

  public Domain get(String name) {
    return domains.get(name);
  }

  static String defaultMask(String type) {
    return switch (type == null ? "" : type) {
      case "phone" -> "phone";
      case "email" -> "email";
      case "digits" -> "last4";
      default -> "full";
    };
  }

  /** The snake_case of a path's last segment: how a model saved before ADR-0028 names its attributes. */
  public static String snake(String path) {
    return Domains.snake(path.substring(path.lastIndexOf('.') + 1));
  }

  /** Definitions with every field set: a missing type, sensitivity or mask comes from the suggestion of the same name. */
  public List<AttributeDef> defs(String domain, List<AttributeDef> in) {
    Domain d = get(domain);
    List<AttributeDef> out = new ArrayList<>();
    for (AttributeDef a : in == null ? List.<AttributeDef>of() : in) {
      String name = a.name() == null ? "" : a.name().trim();
      Suggestion s = d.suggestion(name);
      String type = a.type() != null ? a.type() : s != null ? s.type() : "text";
      String level = a.sensitivity() != null ? a.sensitivity() : s != null ? s.sensitivity() : "none";
      String mask = a.mask() != null ? a.mask() : defaultMask(type);
      out.add(new AttributeDef(name, blank(a.en()), blank(a.ar()), type, level, mask));
    }
    return out;
  }

  public static String nameAttribute(List<AttributeDef> defs) {
    return defs.stream().filter(a -> "name".equals(a.type())).map(AttributeDef::name).findFirst().orElse(null);
  }

  /** repoio_stream.model._available */
  private static boolean available(String column, Map<String, String> types) {
    if (column.equals("name_norm") || column.equals("name_block")) {
      return types.containsValue("name");
    }
    if (column.equals("phone_key")) {
      return types.containsValue("phone");
    }
    if (column.endsWith("_count")) {
      return false;
    }
    return types.containsKey(column);
  }

  /** The comparisons the attributes allow: the contract's, then an exact one per other attribute that compares exactly. */
  public List<Comparison> comparisons(String domain, List<AttributeDef> defs) {
    Map<String, String> types = new LinkedHashMap<>();
    defs.forEach(a -> types.put(a.name(), a.type()));
    List<Comparison> out = new ArrayList<>();
    for (Comparison c : get(domain).comparisons()) {
      if (available(c.column(), types)) {
        out.add(c);
      }
    }
    Set<String> have = new HashSet<>();
    out.forEach(c -> have.add(c.column()));
    for (AttributeDef a : defs) {
      if (EXACT.contains(a.type()) && have.add(a.name())) {
        out.add(new Comparison(a.name(), "exact"));
      }
    }
    return out;
  }

  /** Problems in the definitions themselves (checked on every save). */
  public static List<String> definitionProblems(List<AttributeDef> defs) {
    List<String> problems = new ArrayList<>();
    Set<String> seen = new HashSet<>();
    for (AttributeDef a : defs) {
      String n = a.name() == null ? "" : a.name();
      if (!NAME.matcher(n).matches()) {
        problems.add("Technical name '" + n + "': lower-case letters, digits and _ (starting with a letter, up to 40).");
      } else if (RESERVED.contains(n) || n.endsWith("_count")) {
        problems.add("Technical name '" + n + "' is used by the platform.");
      } else if (!seen.add(n)) {
        problems.add("Two attributes are named " + n + ".");
      }
      if (!TYPES.contains(a.type())) {
        problems.add(n + ": unknown type '" + a.type() + "'.");
      }
      if (!LEVELS.contains(a.sensitivity())) {
        problems.add(n + ": unknown sensitivity '" + a.sensitivity() + "'.");
      }
      if (!MASKS.contains(a.mask())) {
        problems.add(n + ": unknown masking rule '" + a.mask() + "'.");
      }
    }
    if (defs.stream().filter(a -> "name".equals(a.type())).count() > 1) {
      problems.add("Only one attribute can be the name.");
    }
    return problems;
  }

  /** Problems that stop a model from being published; empty when it can be mastered (repoio_stream.model.validate). */
  public List<String> validate(String domain, List<AttributeDef> defs, List<String> required, List<String> comparisons,
      double autoMerge, double review) {
    List<String> problems = new ArrayList<>(definitionProblems(defs));
    if (nameAttribute(defs) == null) {
      problems.add("The model needs a name attribute (an attribute of type name).");
    }
    Set<String> names = new HashSet<>();
    defs.forEach(a -> names.add(a.name()));
    required.stream().filter(a -> !names.contains(a)).forEach(a -> problems.add("Required attribute not in the model: " + a));
    if (!(review < autoMerge && autoMerge <= 1 && review > 0)) {
      problems.add("The review threshold must be below the auto-merge threshold (both between 0 and 1).");
    }
    if (problems.isEmpty()) {
      List<Comparison> allowed = comparisons(domain, defs);
      boolean any = comparisons.isEmpty() ? !allowed.isEmpty() : allowed.stream().anyMatch(c -> comparisons.contains(c.column()));
      if (!any) {
        problems.add("Switch on at least one comparison the model's attributes allow.");
      }
    }
    return problems;
  }

  /** The attributes column of data_model, as stored. */
  public static List<AttributeDef> parse(String json) {
    try {
      return M.readValue(json, new TypeReference<List<AttributeDef>>() {});
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("Unreadable model attributes", e);
    }
  }

  private static String blank(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
