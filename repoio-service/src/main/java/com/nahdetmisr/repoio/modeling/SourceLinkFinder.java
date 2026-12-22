package com.nahdetmisr.repoio.modeling;

import static com.nahdetmisr.repoio.modeling.ModelingSupport.M;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.golden.GoldenStore;
import com.nahdetmisr.repoio.golden.Lake;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Draft;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Pair;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Table;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.stream.Collectors;

/**
 * Suggests which columns link a source table to the others, and checks a link before it is saved, on the table's latest
 * records (openspec/changes/source-table-model-view §3). Answers shares and column names, never a record's values. Its
 * reads go over the other table's raw rows: only for an action the user starts (console-read-path).
 */
final class SourceLinkFinder {
  /** confidence, nameLikeness: 0 to 1; shared: share of the sampled values the other column holds. */
  record Suggestion(Table to, String fromColumn, String toColumn, double confidence, double nameLikeness, double shared) {}

  /** Counts of sampled records: linked to one record, to none, to several, and with an empty column in the link. */
  record Check(int sampled, int linked, int unmatched, int several, int empty) {}

  static final int SAMPLE = 300;
  /** the most rows of the other table a check compares with */
  static final int MAX_ROWS = 20_000;
  private static final int COLUMNS = 12;
  private static final int VALUES = 60;
  private static final int PER_TABLE = 3;
  /** a column with fewer different values (a status, a type) is found everywhere and links nothing */
  private static final int MIN_VALUES = 5;
  private static final double MIN_CONFIDENCE = 0.4;
  private static final double MIN_SHARED = 0.2;

  private final Lake lake;

  SourceLinkFinder(Lake lake) {
    this.lake = lake;
  }

  /** The likely links of a table to the others, best first; tables: every source table's columns with a sample each. */
  List<Suggestion> suggest(Table from, Map<Table, Map<String, String>> tables) {
    Map<String, Set<String>> mine = distinct(latest(from));
    mine.entrySet().removeIf(e -> e.getValue().size() < MIN_VALUES || !readable(e.getKey()));
    Map<Table, List<String[]>> tries = new LinkedHashMap<>();
    Map<Table, CompletableFuture<ArrayNode>> reads = new LinkedHashMap<>();
    tables.forEach((to, columns) -> {
      List<String[]> pairs = to.equals(from) ? List.of() : candidates(mine, columns);
      if (!pairs.isEmpty()) {
        tries.put(to, pairs);
        reads.put(to, found(to, pairs, mine));
      }
    });
    List<Suggestion> out = new ArrayList<>();
    reads.forEach((to, read) -> {
      Map<String, Set<String>> theirs = new HashMap<>();
      GoldenStore.get(read).forEach(r -> theirs.computeIfAbsent(r.path("c").asText(), k -> new HashSet<>()).add(r.path("v").asText()));
      out.addAll(best(to, tries.get(to), mine, theirs));
    });
    out.sort(Comparator.comparingDouble(Suggestion::confidence).reversed());
    return out;
  }

  /** The pairs of columns worth reading: values of the same kind, and a name that says key or is like the other's. */
  static List<String[]> candidates(Map<String, Set<String>> mine, Map<String, String> theirs) {
    record Try(String from, String to, double rank) {}
    List<Try> all = new ArrayList<>();
    mine.forEach((f, values) -> {
      String kind = ColumnLikeness.kind(values);
      theirs.forEach((t, sample) -> {
        if (!readable(t) || !ColumnLikeness.comparable(kind, ColumnLikeness.kind(List.of(sample)))) {
          return;
        }
        double name = ColumnLikeness.names(f, t);
        double rank = name + (ColumnLikeness.key(f) && ColumnLikeness.key(t) ? 0.5 : 0);
        if (rank >= 0.5) {
          all.add(new Try(f, t, rank));
        }
      });
    });
    all.sort(Comparator.comparingDouble(Try::rank).reversed());
    Set<String> from = new HashSet<>();
    Set<String> to = new HashSet<>();
    List<String[]> out = new ArrayList<>();
    for (Try x : all) {
      if ((from.contains(x.from()) || from.size() < COLUMNS) && (to.contains(x.to()) || to.size() < COLUMNS)) {
        from.add(x.from());
        to.add(x.to());
        out.add(new String[] {x.from(), x.to()});
      }
    }
    return out;
  }

  /** The best pairs of one table: each column once, at most PER_TABLE. */
  static List<Suggestion> best(Table to, List<String[]> pairs, Map<String, Set<String>> mine, Map<String, Set<String>> theirs) {
    List<Suggestion> all = new ArrayList<>();
    for (String[] p : pairs) {
      List<String> asked = sample(mine.get(p[0]));
      Set<String> held = theirs.getOrDefault(p[1], Set.of());
      double shared = asked.isEmpty() ? 0 : (double) asked.stream().filter(held::contains).count() / asked.size();
      double name = ColumnLikeness.names(p[0], p[1]);
      double confidence = 0.3 * name + 0.7 * shared;
      if (shared >= MIN_SHARED && confidence >= MIN_CONFIDENCE) {
        all.add(new Suggestion(to, p[0], p[1], round(confidence), round(name), round(shared)));
      }
    }
    all.sort(Comparator.comparingDouble(Suggestion::confidence).reversed());
    Set<String> used = new HashSet<>();
    return all.stream().filter(s -> !used.contains("f" + s.fromColumn()) && !used.contains("t" + s.toColumn())
        && used.add("f" + s.fromColumn()) && used.add("t" + s.toColumn())).limit(PER_TABLE).toList();
  }

  Check check(Draft d) {
    List<Map<String, String>> records = latest(d.from());
    List<Map<String, String>> asked = records.stream().filter(r -> d.pairs().stream().noneMatch(p -> value(r, p.from()).isEmpty())).toList();
    if (asked.isEmpty()) {
      return new Check(records.size(), 0, 0, 0, records.size());
    }
    List<Map<String, String>> rows = others(d, asked);
    int one = 0;
    int several = 0;
    for (Map<String, String> r : asked) {
      Set<String> keys = new HashSet<>();
      for (Map<String, String> o : rows) {
        if (d.pairs().stream().allMatch(p -> agrees(p, value(r, p.from()), value(o, p.to())))) {
          keys.add(o.get(KEY));
          if (keys.size() > 1) {
            break;
          }
        }
      }
      one += keys.size() == 1 ? 1 : 0;
      several += keys.size() > 1 ? 1 : 0;
    }
    return new Check(records.size(), one, asked.size() - one - several, several, records.size() - asked.size());
  }

  static boolean agrees(Pair p, String a, String b) {
    if (a.isEmpty() || b.isEmpty()) {
      return false;
    }
    if (!p.isFuzzy()) {
      return ColumnLikeness.exact(a).equals(ColumnLikeness.exact(b));
    }
    return ColumnLikeness.similarity(ColumnLikeness.fuzzy(a), ColumnLikeness.fuzzy(b)) * 100 >= p.minSimilarity();
  }

  // ------------------------------------------------------------------ reads
  /** the record's key among its values; no source column can be named so */
  private static final String KEY = "\u0000key";

  /** The latest records of a table, one per source key. */
  private List<Map<String, String>> latest(Table t) {
    Map<String, Map<String, String>> byKey = new LinkedHashMap<>();
    for (JsonNode r : lake.query("SELECT source_key, record FROM raw." + t.domain() + " WHERE source_system = ? "
        + "ORDER BY received_at DESC LIMIT " + SAMPLE, t.source())) {
      byKey.computeIfAbsent(r.path("source_key").asText(), k -> record(k, r.path("record")));
    }
    return new ArrayList<>(byKey.values());
  }

  private static Map<String, String> record(String key, JsonNode raw) {
    Map<String, String> out = new LinkedHashMap<>();
    try {
      JsonNode rec = raw.isTextual() ? M.readTree(raw.asText()) : raw;
      rec.fields().forEachRemaining(e -> {
        if (e.getValue().isValueNode() && !e.getValue().isNull() && !e.getValue().asText().isBlank()) {
          out.put(e.getKey(), e.getValue().asText());
        }
      });
    } catch (IOException e) {
      // a record that is not JSON has no columns to link
    }
    out.put(KEY, key);
    return out;
  }

  private static Map<String, Set<String>> distinct(List<Map<String, String>> records) {
    Map<String, Set<String>> out = new LinkedHashMap<>();
    records.forEach(r -> r.forEach((c, v) -> {
      if (!KEY.equals(c)) {
        out.computeIfAbsent(c, k -> new LinkedHashSet<>()).add(ColumnLikeness.exact(v));
      }
    }));
    return out;
  }

  private static List<String> sample(Collection<String> values) {
    return values.stream().limit(VALUES).toList();
  }

  /** Which of our sampled values the other table's columns hold: one read of the table for all its columns. */
  private CompletableFuture<ArrayNode> found(Table to, List<String[]> pairs, Map<String, Set<String>> mine) {
    List<String> columns = pairs.stream().map(p -> p[1]).distinct().toList();
    Set<String> values = pairs.stream().map(p -> p[0]).distinct().flatMap(c -> sample(mine.get(c)).stream())
        .collect(Collectors.toCollection(LinkedHashSet::new));
    List<Object> params = new ArrayList<>(List.of(to.source()));
    params.addAll(values);
    return lake.async("SELECT DISTINCT u.c AS c, u.v AS v FROM raw." + to.domain() + " CROSS JOIN UNNEST(ARRAY["
        + columns.stream().map(SourceLinkFinder::literal).collect(Collectors.joining(", ")) + "], ARRAY["
        + columns.stream().map(c -> "lower(trim(" + column(c) + "))").collect(Collectors.joining(", "))
        + "]) AS u(c, v) WHERE source_system = ? AND u.v IN (" + marks(values.size()) + ")", params.toArray());
  }

  /** The other table's rows a check compares with: those sharing the first exact pair's values, else all of them. */
  private List<Map<String, String>> others(Draft d, List<Map<String, String>> asked) {
    List<String> columns = d.pairs().stream().map(Pair::to).distinct().toList();
    StringBuilder sql = new StringBuilder("SELECT DISTINCT source_key");
    for (int i = 0; i < columns.size(); i++) {
      sql.append(", ").append(column(columns.get(i))).append(" AS v").append(i);
    }
    sql.append(" FROM raw.").append(d.to().domain()).append(" WHERE source_system = ?");
    List<Object> params = new ArrayList<>(List.of(d.to().source()));
    d.pairs().stream().filter(p -> !p.isFuzzy()).forEach(p -> {
      Set<String> values = asked.stream().map(r -> ColumnLikeness.exact(value(r, p.from()))).collect(Collectors.toCollection(LinkedHashSet::new));
      sql.append(" AND lower(trim(").append(column(p.to())).append(")) IN (").append(marks(values.size())).append(")");
      params.addAll(values);
    });
    ArrayNode rows = lake.query(sql + " LIMIT " + (MAX_ROWS + 1), params.toArray());
    if (rows.size() > MAX_ROWS) {
      throw ProblemException.conflict("too_many_rows", "More than " + MAX_ROWS + " rows of the other table could match. "
          + "Add an exact pair that tells its records apart, then check again.");
    }
    List<Map<String, String>> out = new ArrayList<>();
    for (JsonNode r : rows) {
      Map<String, String> o = new HashMap<>();
      o.put(KEY, r.path("source_key").asText());
      for (int i = 0; i < columns.size(); i++) {
        if (r.hasNonNull("v" + i)) {
          o.put(columns.get(i), r.path("v" + i).asText());
        }
      }
      out.add(o);
    }
    return out;
  }

  private static String value(Map<String, String> r, String column) {
    return r.getOrDefault(column, "").trim();
  }

  /** A column name that can be written as a JSON path: no quote, backslash or control character. */
  static boolean readable(String column) {
    return !column.isBlank() && column.chars().noneMatch(c -> c == '"' || c == '\\' || c < ' ');
  }

  static String column(String name) {
    if (!readable(name)) {
      throw ProblemException.badRequest("bad_column", "This column's name cannot be read: " + name);
    }
    return "json_extract_scalar(record, " + literal("$[\"" + name + "\"]") + ")";
  }

  private static String literal(String s) {
    return "'" + s.replace("'", "''") + "'";
  }

  private static String marks(int n) {
    return String.join(", ", Collections.nCopies(n, "?"));
  }

  private static double round(double v) {
    return Math.round(v * 100) / 100.0;
  }
}
