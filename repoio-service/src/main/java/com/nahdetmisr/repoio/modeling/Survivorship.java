package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Which source wins, per attribute and per group of attributes, over the model's general order of sources
 * (openspec/changes/survivorship-per-attribute). The stream applies it (repoio_stream.survivorship); this class keeps it
 * in step with the model's attributes and checks it.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record Survivorship(Map<String, Rule> attributes, List<Group> groups) {
  public static final Set<String> RULES = Set.of("priority", "recent");

  /** priority: sources come first, the others in the general order; recent: the newest value, whatever its source. */
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Rule(String rule, List<String> sources) {}

  /** Attributes that survive as one block from one source, by the group's rule. */
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Group(String name, List<String> attributes, String rule, List<String> sources) {
    public Group {
      attributes = attributes == null ? List.of() : List.copyOf(attributes);
    }
  }

  public Survivorship {
    attributes = attributes == null ? Map.of() : attributes;
    groups = groups == null ? List.of() : groups;
  }

  public static Survivorship empty() {
    return new Survivorship(Map.of(), List.of());
  }

  /** The general order as it runs: what the owner placed, then the other sources with a flow, oldest flow first. */
  static List<String> order(List<String> placed, List<String> flows) {
    Set<String> out = new LinkedHashSet<>(placed);
    out.addAll(flows);
    return List.copyOf(out);
  }

  /** Without the attributes the model no longer has; a group that loses all but one of its attributes goes. */
  Survivorship within(List<Catalogue.AttributeDef> defs) {
    Set<String> have = names(defs);
    Map<String, Rule> kept = new LinkedHashMap<>(attributes);
    kept.keySet().retainAll(have);
    List<Group> blocks = new ArrayList<>();
    for (Group g : groups) {
      List<String> left = g.attributes().stream().filter(have::contains).toList();
      if (left.size() == g.attributes().size()) {
        blocks.add(g);
      } else if (left.size() > 1) {
        blocks.add(new Group(g.name(), left, g.rule(), g.sources()));
      }
    }
    return new Survivorship(kept, blocks);
  }

  /** What stops the model from being published, in words; empty when they can run. */
  List<String> problems(List<Catalogue.AttributeDef> defs) {
    List<String> out = new ArrayList<>();
    Set<String> have = names(defs), seen = new HashSet<>(), titles = new HashSet<>();
    attributes.forEach((name, r) -> {
      if (!have.contains(name)) {
        out.add("The model has no attribute " + name + ".");
      }
      rule(name, r == null ? null : r.rule(), out);
    });
    for (Group g : groups) {
      String title = g.name() == null || g.name().isBlank() ? "?" : g.name().trim();
      if (title.equals("?") || title.length() > 60 || !titles.add(title)) {
        out.add("Each group needs a name of its own, up to 60 characters.");
      }
      if (g.attributes().size() < 2) {
        out.add("Group " + title + " needs two attributes or more.");
      }
      for (String a : g.attributes()) {
        if (!have.contains(a)) {
          out.add("The model has no attribute " + a + ".");
        } else if (!seen.add(a)) {
          out.add("Attribute " + a + " is in two groups.");
        } else if (attributes.containsKey(a)) {
          out.add("Attribute " + a + " follows its group " + title + ": it has no rule of its own.");
        }
      }
      rule(title, g.rule(), out);
    }
    return out;
  }

  private static void rule(String of, String rule, List<String> out) {
    if (rule == null || !RULES.contains(rule)) {
      out.add(of + ": the rule is priority or recent.");
    }
  }

  private static Set<String> names(List<Catalogue.AttributeDef> defs) {
    Set<String> out = new HashSet<>();
    defs.forEach(a -> out.add(a.name()));
    return out;
  }
}
