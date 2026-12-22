package com.nahdetmisr.repoio.templates;

import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.Lake;
import com.nahdetmisr.repoio.modeling.ModelAttributes;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Records a create request may repeat (ADR-0015 §1c): the fields the author chose, compared as mastering normalises them.
 * One read of the golden table on equality, at most five records back.
 */
public class DuplicateCheck {
  static final int MOST = 5;

  /** A record that shares values: which of the checked fields. The record's own values are not sent. */
  public record Match(String masterId, List<String> fields) {}

  private final Lake lake;
  private final ModelAttributes attributes;

  public DuplicateCheck(Lake lake, ModelAttributes attributes) {
    this.lake = lake;
    this.attributes = attributes;
  }

  /** Whether the check can run: without a lake (local tests of the service alone) there are no golden records to repeat. */
  boolean available() {
    return lake.configured();
  }

  List<Match> find(String domain, ModelView model, List<String> fields, Map<String, String> values) {
    if (!available()) {
      return List.of();
    }
    Domains.Domain d = attributes.golden(domain);
    Set<String> columns = new LinkedHashSet<>();
    d.fields().stream().filter(f -> !f.array()).forEach(f -> columns.add(f.column()));
    List<String> phones = model.types().entrySet().stream().filter(t -> "phone".equals(t.getValue()) && columns.contains(t.getKey())).map(Map.Entry::getKey).toList();
    Map<String, String> tests = new LinkedHashMap<>();  // field → SQL condition
    List<Object> params = new ArrayList<>();
    for (String f : fields) {
      String type = model.types().get(f), v = values.get(f);
      if (v == null || v.isBlank() || type == null) {
        continue;
      }
      if (f.equals(model.nameAttribute())) {
        String n = Normalise.name(v);
        if (n != null) {
          tests.put(f, "name_norm = ?");
          params.add(n);
        }
      } else if ("phone".equals(type)) {
        String n = Normalise.phone(v);
        if (n != null && !phones.isEmpty()) {
          // a phone is the same person's in whichever phone attribute it stands
          tests.put(f, "(" + String.join(" OR ", phones.stream().map(c -> "\"" + c + "\" = ?").toList()) + ")");
          phones.forEach(c -> params.add(n));
        }
      } else if (columns.contains(f)) {
        tests.put(f, "\"" + f + "\" = ?");
        params.add("digits".equals(type) ? Normalise.digits(v).replaceAll("[ \\-]", "") : "email".equals(type) ? v.trim().toLowerCase(java.util.Locale.ROOT) : v.trim());
      }
    }
    if (tests.isEmpty()) {
      return List.of();
    }
    StringBuilder sql = new StringBuilder("SELECT master_id");
    int i = 0;
    for (String t : tests.values()) {
      sql.append(", ").append(t).append(" AS m").append(i++);
    }
    sql.append(" FROM golden.").append(d.name()).append(" WHERE status = 'Active' AND (").append(String.join(" OR ", tests.values())).append(") LIMIT ").append(MOST);
    List<Object> twice = new ArrayList<>(params);
    twice.addAll(params);
    List<Match> out = new ArrayList<>();
    List<String> names = List.copyOf(tests.keySet());
    lake.query(sql.toString(), twice.toArray()).forEach(r -> {
      List<String> why = new ArrayList<>();
      for (int k = 0; k < names.size(); k++) {
        if (r.path("m" + k).asBoolean(false)) {
          why.add(names.get(k));
        }
      }
      out.add(new Match(r.path("master_id").asText(), why));
    });
    return out;
  }
}
