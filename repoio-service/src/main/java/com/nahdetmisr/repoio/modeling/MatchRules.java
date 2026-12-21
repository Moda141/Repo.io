package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * How a model's records match, chosen by the repository's owners (openspec/changes/match-rules-in-model): a match role
 * and a comparison per attribute, optionally per segment (the values of the segmentBy attribute), and the stopwords of
 * each similar-text attribute. The stream turns them into Splink settings (repoio_stream.rules); this class only checks
 * them, with the same rules as repoio_stream.rules.plan. An empty value (no roles) keeps the domain's configuration.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonIgnoreProperties(ignoreUnknown = true)
public record MatchRules(String segmentBy, Map<String, Role> roles, Map<String, Segment> segments,
    Map<String, List<String>> stopwords, Boolean holdFindings) {

  /** The canonical constructor is the one JSON reads (the shorter one keeps earlier callers). */
  @JsonCreator
  public MatchRules {
  }

  public static final Set<String> ROLES = Set.of("identifier", "similar", "agree", "evidence", "none");
  public static final Set<String> COMPARES = Set.of("exact", "overlap", "similar");

  /** Rules saved before the gates (openspec/changes/match-rules-in-model §5): nothing is held for its findings. */
  public MatchRules(String segmentBy, Map<String, Role> roles, Map<String, Segment> segments, Map<String, List<String>> stopwords) {
    this(segmentBy, roles, segments, stopwords, null);
  }

  /**
   * One attribute's part in matching; separator splits its values for an overlap comparison ("/" or "-");
   * minSimilarity (similar text only, 50-100 %) keeps records whose values are less alike from being compared (§5).
   */
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Role(String role, String compare, String separator, Double minSimilarity) {
    @JsonCreator
    public Role {
    }

    public Role(String role, String compare, String separator) {
      this(role, compare, separator, null);
    }
  }

  /** A segment's own roles; a segment without roles uses the model's. */
  public record Segment(Map<String, Role> roles) {}

  public static MatchRules empty() {
    return new MatchRules(null, Map.of(), Map.of(), Map.of());
  }

  @JsonIgnore
  public boolean isEmpty() {
    return roles == null || roles.isEmpty();
  }

  public Map<String, Role> rolesOf() {
    return roles == null ? Map.of() : roles;
  }

  public Map<String, Segment> segmentsOf() {
    return segments == null ? Map.of() : segments;
  }

  public Map<String, List<String>> stopwordsOf() {
    return stopwords == null ? Map.of() : stopwords;
  }

  /** Problems that stop the model from being published; empty when the rules can be mastered. */
  public List<String> problems(List<Catalogue.AttributeDef> defs) {
    List<String> out = new ArrayList<>();
    if (isEmpty()) {
      return out;
    }
    Map<String, String> types = new HashMap<>();
    defs.forEach(a -> types.put(a.name(), a.type()));
    if (segmentBy != null && !segmentBy.isBlank() && !types.containsKey(segmentBy)) {
      out.add("Segments come from " + segmentBy + ", which is not an attribute of the model.");
    }
    if ((segmentBy == null || segmentBy.isBlank()) && !segmentsOf().isEmpty()) {
      out.add("Segments need the attribute whose values they are (segment by).");
    }
    out.addAll(check("The model", rolesOf(), types));
    Map<String, Segment> segs = new LinkedHashMap<>(segmentsOf());
    segs.forEach((value, seg) -> {
      if (value == null || value.isBlank()) {
        out.add("A segment needs a value.");
      } else if (seg != null && seg.roles() != null && !seg.roles().isEmpty()) {
        out.addAll(check("Segment " + value, seg.roles(), types));
      }
    });
    stopwordsOf().keySet().forEach(a -> {
      Role r = rolesOf().get(a);
      boolean similarSomewhere = (r != null && "similar".equals(r.role()))
          || segmentsOf().values().stream().anyMatch(s -> s != null && s.roles() != null && s.roles().get(a) != null
              && "similar".equals(s.roles().get(a).role()));
      if (!similarSomewhere) {
        out.add("Stopwords are for similar-text attributes: " + a + " is not one.");
      }
    });
    return out;
  }

  private static List<String> check(String where, Map<String, Role> roles, Map<String, String> types) {
    List<String> out = new ArrayList<>();
    boolean blocks = false;
    for (Map.Entry<String, Role> e : roles.entrySet()) {
      String a = e.getKey();
      Role r = e.getValue();
      if (!types.containsKey(a)) {
        out.add(where + ": " + a + " is not an attribute of the model.");
        continue;
      }
      String role = r == null || r.role() == null ? "none" : r.role();
      String compare = r == null || r.compare() == null ? "exact" : r.compare();
      if (!ROLES.contains(role)) {
        out.add(where + ": " + a + " has an unknown match role '" + role + "'.");
        continue;
      }
      if (!COMPARES.contains(compare)) {
        out.add(where + ": " + a + " has an unknown comparison '" + compare + "'.");
        continue;
      }
      if ("overlap".equals(compare) && (r.separator() == null || r.separator().isEmpty())) {
        out.add(where + ": " + a + " compares by overlap and needs the separator its values use (for example / or -).");
      }
      if (r != null && r.minSimilarity() != null) {
        if (!"similar".equals(role)) {
          out.add(where + ": " + a + " has a minimum similarity, which is for similar-text attributes only.");
        } else if (r.minSimilarity() < 50 || r.minSimilarity() > 100) {
          out.add(where + ": " + a + ": the minimum similarity is a percentage from 50 to 100.");
        }
      }
      if ("similar".equals(role) && !Set.of("name", "text").contains(types.get(a))) {
        out.add(where + ": " + a + " is compared by similarity, which needs a name or text attribute.");
      }
      blocks |= "identifier".equals(role) || "similar".equals(role);
    }
    if (!roles.isEmpty() && !blocks) {
      out.add(where + " matches on at least one identifier or similar-text attribute.");
    }
    return out;
  }
}
