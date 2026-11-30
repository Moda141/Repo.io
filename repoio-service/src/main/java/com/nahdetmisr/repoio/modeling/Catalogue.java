package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;
import com.nahdetmisr.repoio.entities.Domains;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * What a model can pick, per domain (openspec/changes/model-driven-mastering): the attributes of the domain's contract
 * and the match comparisons, read from the same domain definitions the mastering job uses
 * (repoio-stream/config/&lt;domain&gt;.yaml, shipped in the jar under pipeline/). The validation rules mirror
 * repoio_stream.model.validate, so a model the service accepts is one the job can master.
 */
public class Catalogue {
  public record Attribute(String path, String column, String kind, String classification) {}

  public record Comparison(String column, String kind) {}

  public record Domain(String name, String nameAttribute, String nameColumn, List<Attribute> attributes,
      List<Comparison> comparisons, List<String> blocking, Set<String> phoneColumns) {
    Attribute byPath(String path) {
      return attributes.stream().filter(a -> a.path().equals(path)).findFirst().orElse(null);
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
    List<Attribute> attrs = new ArrayList<>();
    Set<String> phones = new LinkedHashSet<>();
    cfg.path("fields").fields().forEachRemaining(e -> {
      JsonNode f = e.getValue();
      String kind = f.path("kind").asText("text");
      if (kind.equals("struct_list")) {
        return; // not mappable in this change
      }
      String path = f.hasNonNull("parent") ? f.get("parent").asText() + "." + f.get("json").asText() : f.get("json").asText();
      attrs.add(new Attribute(path, e.getKey(), kind, f.path("classification").asText(null)));
      if (kind.equals("phone")) {
        phones.add(e.getKey());
      }
    });
    List<Comparison> cmp = new ArrayList<>();
    cfg.path("match").path("comparisons").forEach(c -> cmp.add(new Comparison(c.get("column").asText(), c.path("kind").asText("exact"))));
    List<String> blocking = new ArrayList<>();
    cfg.path("match").path("blocking").forEach(b -> blocking.add(b.asText()));
    String nameColumn = cfg.get("name_field").asText();
    String nameAttr = attrs.stream().filter(a -> a.column().equals(nameColumn)).findFirst().orElseThrow().path();
    return new Domain(name, nameAttr, nameColumn, List.copyOf(attrs), List.copyOf(cmp), List.copyOf(blocking), Set.copyOf(phones));
  }

  public Domain get(String name) {
    return domains.get(name);
  }

  /** Can this comparison be computed from the model's columns? (repoio_stream.model._available) */
  public static boolean available(Domain d, String column, Set<String> cols) {
    if (column.equals("name_norm") || column.equals("name_block")) {
      return cols.contains(d.nameColumn());
    }
    if (column.equals("phone_key")) {
      return d.phoneColumns().stream().anyMatch(cols::contains);
    }
    return cols.contains(column);
  }

  public static Set<String> columns(Domain d, List<String> paths) {
    Set<String> out = new LinkedHashSet<>();
    for (String p : paths) {
      Attribute a = d.byPath(p);
      if (a != null) {
        out.add(a.column());
      }
    }
    return out;
  }

  /** Problems that stop a model from being published; empty when it can be mastered. */
  public List<String> validate(String domain, List<String> attributes, List<String> required, List<String> comparisons,
      double autoMerge, double review) {
    Domain d = get(domain);
    List<String> problems = new ArrayList<>();
    attributes.stream().filter(a -> d.byPath(a) == null).forEach(a -> problems.add("Unknown attribute: " + a));
    if (!attributes.contains(d.nameAttribute())) {
      problems.add("The model needs the name attribute (" + d.nameAttribute() + ").");
    }
    required.stream().filter(a -> !attributes.contains(a)).forEach(a -> problems.add("Required attribute not in the model: " + a));
    if (!(review < autoMerge && autoMerge <= 1 && review > 0)) {
      problems.add("The review threshold must be below the auto-merge threshold (both between 0 and 1).");
    }
    Set<String> cols = columns(d, attributes);
    boolean any = d.comparisons().stream().anyMatch(c -> comparisons.contains(c.column()) && available(d, c.column(), cols));
    if (!any) {
      problems.add("Switch on at least one comparison the model's attributes allow.");
    }
    return problems;
  }
}
