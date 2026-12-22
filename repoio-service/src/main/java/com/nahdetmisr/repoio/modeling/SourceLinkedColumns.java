package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nahdetmisr.repoio.golden.Lake;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Pair;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Table;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * The columns a table's links bring from the other tables, on its latest records (openspec/changes/
 * source-table-model-view §6): each record's values are those of the one record of the other table it links to, at that
 * record's latest version. A record that links to several gets none: nothing is guessed. Reads only; raw data stays.
 */
final class SourceLinkedColumns {
  /** The columns a link brings when nobody chose them. */
  static final int DEFAULT = 30;
  static final int ROWS = 25;

  /** key: the column's name among the rows' values, different from every column of the table itself. */
  record Column(String key, UUID link, Table table, String field, Double filled, String sensitivity) {}

  /** state: ok; too_many_rows (an exact pair is needed); failed (the other table could not be read). */
  record Link(UUID id, Table table, String state, int linked, int unmatched, int several) {}

  /** sampled: the latest records looked at; rows: the first of them, every column of the table and the brought ones. */
  record Answer(int sampled, List<Link> links, List<Column> columns, List<Map<String, String>> rows) {}

  /** How a domain's values are shown (masking). */
  interface Shown {
    SourceMappings of(String domain);
  }

  private final Lake lake;
  private final SourceLinkFinder finder;

  SourceLinkedColumns(Lake lake) {
    this.lake = lake;
    this.finder = new SourceLinkFinder(lake);
  }

  /** The link with the columns it brings: the chosen ones, or by default the other table's first that no pair names. */
  static SourceAssociation chosen(SourceAssociation a, Map<Table, Map<String, String>> tables) {
    if (a.bring() != null) {
      return a;
    }
    Set<String> paired = a.pairs().stream().map(Pair::to).collect(Collectors.toSet());
    return a.bringing(tables.getOrDefault(a.to(), Map.of()).keySet().stream()
        .filter(c -> !paired.contains(c) && SourceLinkFinder.readable(c)).limit(DEFAULT).toList());
  }

  Answer read(Table t, List<SourceAssociation> links, Shown shown) {
    List<Map<String, String>> records = finder.latest(t);
    List<Map<String, String>> rows = new ArrayList<>();
    SourceMappings own = shown.of(t.domain());
    records.stream().limit(ROWS).forEach(r -> {
      Map<String, String> row = new LinkedHashMap<>();
      r.forEach((c, v) -> {
        if (!SourceLinkFinder.KEY.equals(c)) {
          row.put(c, own.shown(t.source(), c, v));
        }
      });
      rows.add(row);
    });
    List<Link> states = new ArrayList<>();
    List<Column> columns = new ArrayList<>();
    for (SourceAssociation a : links) {
      if (!a.from().equals(t) || a.bring().isEmpty()) {
        continue;
      }
      int[] n = new int[3];  // linked, unmatched, several
      Map<String, Integer> filled = new HashMap<>();
      String state = "ok";
      try {
        SourceMappings theirs = shown.of(a.to().domain());
        List<Map<String, String>> others = others(a, records);
        if (others == null) {
          state = "too_many_rows";
        } else {
          for (int i = 0; i < records.size(); i++) {
            Map<String, String> one = one(a, records.get(i), others, n);
            if (one == null) {
              continue;
            }
            for (String c : a.bring()) {
              String v = SourceLinkFinder.value(one, c);
              if (!v.isEmpty()) {
                filled.merge(c, 1, Integer::sum);
                if (i < rows.size()) {
                  rows.get(i).put(key(a.to(), c), theirs.shown(a.to().source(), c, v));
                }
              }
            }
          }
        }
      } catch (RuntimeException e) {
        state = "failed";  // the table still shows with its own columns
      }
      states.add(new Link(a.id(), a.to(), state, n[0], n[1], n[2]));
      for (String c : a.bring()) {
        columns.add(new Column(key(a.to(), c), a.id(), a.to(), c,
            "ok".equals(state) && !records.isEmpty() ? Math.round(1000.0 * filled.getOrDefault(c, 0) / records.size()) / 10.0 : null,
            shown.of(a.to().domain()).sensitivity(a.to().source(), c)));
      }
    }
    return new Answer(records.size(), states, columns, rows);
  }

  static String key(Table t, String column) {
    return t.source() + "." + t.domain() + "." + column;
  }

  /** The one record of the other table this record links to; null when there is none or more than one. */
  private static Map<String, String> one(SourceAssociation a, Map<String, String> r, List<Map<String, String>> others, int[] n) {
    Map<String, String> hit = null;
    for (Map<String, String> o : others) {
      if (a.pairs().stream().allMatch(p -> SourceLinkFinder.agrees(p, SourceLinkFinder.value(r, p.from()), SourceLinkFinder.value(o, p.to())))) {
        if (hit != null) {
          n[2]++;
          return null;
        }
        hit = o;
      }
    }
    n[hit == null ? 1 : 0]++;
    return hit;
  }

  /** The other table's records that could match, each at its latest version; null when they are too many to compare. */
  private List<Map<String, String>> others(SourceAssociation a, List<Map<String, String>> records) {
    Set<String> columns = a.pairs().stream().map(Pair::to).collect(Collectors.toCollection(LinkedHashSet::new));
    columns.addAll(a.bring());
    List<String> names = List.copyOf(columns);
    List<Object> params = new ArrayList<>(List.of(a.to().source()));
    StringBuilder sql = new StringBuilder("SELECT source_key");
    for (int i = 0; i < names.size(); i++) {
      sql.append(", ").append(SourceLinkFinder.column(names.get(i))).append(" AS v").append(i);
    }
    String raw = " FROM raw." + a.to().domain() + " WHERE source_system = ?";
    sql.append(raw);
    StringBuilder keys = new StringBuilder();
    for (Pair p : a.pairs()) {
      if (p.isFuzzy()) {
        continue;
      }
      Set<String> values = records.stream().map(r -> ColumnLikeness.exact(SourceLinkFinder.value(r, p.from()))).filter(v -> !v.isEmpty())
          .collect(Collectors.toCollection(LinkedHashSet::new));
      if (values.isEmpty()) {
        return List.of();
      }
      if (keys.isEmpty()) {
        params.add(a.to().source());
      }
      keys.append(" AND lower(trim(").append(SourceLinkFinder.column(p.to())).append(")) IN (").append(SourceLinkFinder.marks(values.size())).append(")");
      params.addAll(values);
    }
    if (!keys.isEmpty()) {
      sql.append(" AND source_key IN (SELECT source_key").append(raw).append(keys).append(")");
    }
    ArrayNode rows = lake.query(sql + " ORDER BY received_at DESC LIMIT " + (SourceLinkFinder.MAX_ROWS + 1), params.toArray());
    if (rows.size() > SourceLinkFinder.MAX_ROWS) {
      return null;
    }
    Map<String, Map<String, String>> latest = new LinkedHashMap<>();
    for (JsonNode r : rows) {
      latest.computeIfAbsent(r.path("source_key").asText(), k -> {
        Map<String, String> o = new HashMap<>();
        for (int i = 0; i < names.size(); i++) {
          if (r.hasNonNull("v" + i)) {
            o.put(names.get(i), r.path("v" + i).asText());
          }
        }
        return o;
      });
    }
    return new ArrayList<>(latest.values());
  }
}
