package com.nahdetmisr.repoio.modeling;

import static com.nahdetmisr.repoio.modeling.ModelingSupport.M;

import com.fasterxml.jackson.core.type.TypeReference;
import com.nahdetmisr.repoio.golden.GoldenMasking;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.jdbi.v3.core.Handle;

/**
 * What the deployed flows of a domain map each source field to: the repository attributes it feeds, and through them how
 * sensitive the field is (the most sensitive attribute wins). Split from SourceTableResource (CLAUDE.md rule 18), for
 * every page that shows a source table's values.
 */
public final class SourceMappings {
  /** source system → field → "repository.attribute" */
  private final Map<String, Map<String, List<String>>> mapped = new LinkedHashMap<>();
  private final Map<String, Map<String, Catalogue.AttributeDef>> attributes = new LinkedHashMap<>();

  public static SourceMappings of(Handle h, Catalogue catalogue, String domain) {
    SourceMappings out = new SourceMappings();
    h.createQuery("SELECT f.source_system, f.mapping::text, r.name, m.attributes::text FROM sync_flow f JOIN repository r ON r.id = f.repository_id "
        + "LEFT JOIN data_model m ON m.id = r.model_id WHERE f.domain = :d AND f.status = 'deployed'").bind("d", domain)
        .map((rs, ctx) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4)}).list().forEach(x -> {
          Map<String, Catalogue.AttributeDef> defs = new LinkedHashMap<>();
          if (x[3] != null) {
            catalogue.defs(domain, Catalogue.parse(x[3])).forEach(a -> defs.put(a.name(), a));
          }
          json(x[1]).forEach((attr, field) -> {
            out.mapped.computeIfAbsent(x[0], k -> new LinkedHashMap<>()).computeIfAbsent(field, k -> new ArrayList<>()).add(x[2] + "." + attr);
            if (defs.containsKey(attr)) {
              out.attributes.computeIfAbsent(x[0], k -> new LinkedHashMap<>()).merge(field, defs.get(attr),
                  (a, b) -> Catalogue.LEVELS.indexOf(a.sensitivity()) >= Catalogue.LEVELS.indexOf(b.sensitivity()) ? a : b);
            }
          });
        });
    return out;
  }

  List<String> to(String source, String field) {
    return mapped.getOrDefault(source, Map.of()).getOrDefault(field, List.of());
  }

  String sensitivity(String source, String field) {
    Catalogue.AttributeDef a = attribute(source, field);
    return a == null ? "none" : a.sensitivity();
  }

  /** The value as a source table page shows it: a restricted attribute's is masked for everyone. */
  String shown(String source, String field, String value) {
    Catalogue.AttributeDef a = attribute(source, field);
    return value != null && a != null && "restricted".equals(a.sensitivity()) ? GoldenMasking.maskText(value, a.mask()) : value;
  }

  /** The value where any sensitive one is masked, confidential ones too (a test's examples). */
  public String hidden(String source, String field, String value) {
    Catalogue.AttributeDef a = attribute(source, field);
    return value == null || a == null || "none".equals(a.sensitivity()) ? value : GoldenMasking.maskText(value, a.mask() == null ? "full" : a.mask());
  }

  private Catalogue.AttributeDef attribute(String source, String field) {
    return attributes.getOrDefault(source, Map.of()).get(field);
  }

  private static Map<String, String> json(String s) {
    try {
      return s == null ? Map.of() : M.readValue(s, new TypeReference<Map<String, String>>() {});
    } catch (IOException e) {
      return Map.of();
    }
  }
}
