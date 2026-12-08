package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * A screen's totals and filter-card counts from one read of one table (openspec/changes/performance-baseline, step 3).
 *
 * <p>Each card counts the rows that pass every filter but its own. Instead of one query per card, every filter that some
 * count leaves out becomes a true/false column of one scan, the filters every count applies stay in its WHERE, and the
 * counts are aggregates over those columns: the totals in the empty grouping set, a card in the grouping set of its
 * key. A card answers at most {@code limit} keys, the largest counts first, and never a key with no row. The answers
 * equal the separate queries this replaces.
 *
 * <pre>
 * Counts c = new Counts("matched.customer_pairs", " WHERE status = ?", List.of("open"));
 * c.flag("band", bandSql + " IN (?, ?)", hi, mid, "hi", "lo");
 * c.count("total", null, List.of("band"));           // every filter
 * c.card("byBand", bandSql, List.of(hi, mid), List.of()); // every filter but band
 * Counts.Answer a = c.read(store);
 * </pre>
 */
public final class Counts {
  private final String table;
  private final String where;
  private final List<Object> whereParams;
  private final Map<String, Part> flags = new LinkedHashMap<>();
  private final List<Part> keys = new ArrayList<>();
  private final List<Count> counts = new ArrayList<>();

  private record Part(String name, String sql, List<Object> params) {
  }

  /** A count: over the flags it applies; grouped by a key (null: one number); agg replaces count with {c} for its filter. */
  private record Count(String name, Integer key, List<String> applies, String agg, int limit) {
  }

  /** where: the filters every count applies (with their params), e.g. " WHERE status = ?", or "" for none. */
  public Counts(String table, String where, List<Object> whereParams) {
    this.table = table;
    this.where = where == null ? "" : where;
    this.whereParams = whereParams == null ? List.of() : whereParams;
  }

  /** A filter some count leaves out: its condition, with its params. */
  public Counts flag(String name, String sql, Object... params) {
    flags.put(name, new Part(name, sql, List.of(params)));
    return this;
  }

  public boolean has(String flag) {
    return flags.containsKey(flag);
  }

  /** One number over the rows that pass the named flags (and the common WHERE). */
  public Counts count(String name, List<String> applies) {
    counts.add(new Count(name, null, List.copyOf(applies), null, 0));
    return this;
  }

  /** One aggregate over those rows: agg uses {c} for their condition, e.g. "CAST(min(CASE WHEN {c} THEN received_at END) AS varchar)". */
  public Counts aggregate(String name, String agg, List<String> applies) {
    counts.add(new Count(name, null, List.copyOf(applies), agg, 0));
    return this;
  }

  /** Counts per value of keySql (cast to text) over the rows that pass the named flags, the largest limit of them. */
  public Counts card(String name, String keySql, List<Object> keyParams, List<String> applies, int limit) {
    keys.add(new Part(name, keySql, keyParams == null ? List.of() : List.copyOf(keyParams)));
    counts.add(new Count(name, keys.size() - 1, List.copyOf(applies), null, limit));
    return this;
  }

  /** The SQL and its params (package-visible for tests). */
  Object[] sql(StringBuilder out) {
    List<Object> p = new ArrayList<>();
    StringBuilder b = new StringBuilder("SELECT ");
    List<String> cols = new ArrayList<>();
    for (int i = 0; i < keys.size(); i++) {
      cols.add("CAST(" + keys.get(i).sql() + " AS varchar) AS k" + i);
      p.addAll(keys.get(i).params());
    }
    int fi = 0;
    Map<String, String> alias = new LinkedHashMap<>();
    for (Part f : flags.values()) {
      String a = "f" + fi++;
      alias.put(f.name(), a);
      cols.add("coalesce((" + f.sql() + "), false) AS " + a);
      p.addAll(f.params());
    }
    String carried = counts.stream().anyMatch(c -> c.agg() != null) ? ", *" : "";
    if (cols.isEmpty()) {
      cols.add("true AS f_");
    }
    b.append(String.join(", ", cols)).append(carried).append(" FROM ").append(table).append(where);
    p.addAll(whereParams);
    String base = b.toString();

    List<String> aggs = new ArrayList<>();
    for (int i = 0; i < counts.size(); i++) {
      Count c = counts.get(i);
      String cond = c.applies().stream().map(n -> {
        String a = alias.get(n);
        if (a == null) {
          throw new IllegalArgumentException("unknown flag " + n);
        }
        return a;
      }).reduce((x, y) -> x + " AND " + y).orElse("true");
      aggs.add((c.agg() == null ? "count_if(" + cond + ")" : c.agg().replace("{c}", cond)) + " AS n" + i);
    }
    StringBuilder q = new StringBuilder();
    if (keys.isEmpty()) {
      q.append("SELECT -1 AS gs, ").append(String.join(", ", aggs)).append(" FROM (").append(base).append(") b");
    } else {
      List<String> ks = new ArrayList<>();
      for (int i = 0; i < keys.size(); i++) {
        ks.add("k" + i);
      }
      StringBuilder sets = new StringBuilder("()");
      ks.forEach(k -> sets.append(", (").append(k).append(")"));
      // the count a key's row ranks by: the card's own count
      StringBuilder rank = new StringBuilder("CASE gs");
      for (int i = 0; i < counts.size(); i++) {
        if (counts.get(i).key() != null) {
          rank.append(" WHEN ").append(mask(counts.get(i).key())).append(" THEN n").append(i);
        }
      }
      rank.append(" ELSE 1 END");
      q.append("SELECT * FROM (SELECT g.*, ").append(rank).append(" AS rk, row_number() OVER (PARTITION BY gs ORDER BY ").append(rank)
          .append(" DESC, ").append(String.join(", ", ks)).append(") AS rn FROM (SELECT grouping(").append(String.join(", ", ks))
          .append(") AS gs, ").append(String.join(", ", ks)).append(", ").append(String.join(", ", aggs)).append(" FROM (").append(base)
          .append(") b GROUP BY GROUPING SETS (").append(sets).append(")) g) WHERE gs = ").append(all()).append(" OR (rk > 0 AND rn <= ")
          .append(counts.stream().filter(c -> c.key() != null).mapToInt(Count::limit).max().orElse(50)).append(")");
    }
    out.append(q);
    return p.toArray();
  }

  /** grouping(k0..kn) for the set of key i: every bit set but key i's (the leftmost argument is the highest bit). */
  private int mask(int i) {
    return all() & ~(1 << (keys.size() - 1 - i));
  }

  private int all() {
    return keys.isEmpty() ? -1 : (1 << keys.size()) - 1;
  }

  /** Runs the read (cached like any lake read) and splits its answer per count. */
  public Answer read(GoldenStore store) {
    StringBuilder q = new StringBuilder();
    Object[] params = sql(q);
    return answer(store.query(q.toString(), params));
  }

  /** Starts the read on the store's pool; {@link Answer#of} waits for it. */
  public java.util.concurrent.CompletableFuture<Answer> async(GoldenStore store) {
    StringBuilder q = new StringBuilder();
    Object[] params = sql(q);
    return store.async(q.toString(), params).thenApply(this::answer);
  }

  Answer answer(ArrayNode rows) {
    Answer a = new Answer();
    for (int i = 0; i < counts.size(); i++) {
      Count c = counts.get(i);
      Map<String, JsonNode> per = new LinkedHashMap<>();
      a.values.put(c.name(), per);
      int want = c.key() == null ? all() : mask(c.key());
      List<JsonNode> mine = new ArrayList<>();
      for (JsonNode r : rows) {
        if (r.path("gs").asInt() == want) {
          mine.add(r);
        }
      }
      if (c.key() != null) {
        int n = i;
        String k = "k" + c.key();
        // largest first; equal counts by key, as the read orders them
        mine.sort((x, y) -> {
          int byCount = Long.compare(y.path("n" + n).asLong(), x.path("n" + n).asLong());
          return byCount != 0 ? byCount : x.path(k).asText("").compareTo(y.path(k).asText(""));
        });
      }
      int kept = 0;
      for (JsonNode r : mine) {
        JsonNode v = r.path("n" + i);
        if (c.key() == null) {
          per.put("", v);
        } else if (v.asLong() > 0 && kept < c.limit()) {
          per.put(r.path("k" + c.key()).asText(""), v);
          kept++;
        }
      }
    }
    return a;
  }

  /** The counts of one read: a number per name, or the values of a card. */
  public static final class Answer {
    private final Map<String, Map<String, JsonNode>> values = new LinkedHashMap<>();

    public static Answer of(java.util.concurrent.CompletableFuture<Answer> f) {
      try {
        return f.join();
      } catch (java.util.concurrent.CompletionException e) {
        if (e.getCause() instanceof RuntimeException r) {
          throw r;
        }
        throw e;
      }
    }

    /** A count (0 for an empty or missing table). */
    public long number(String name) {
      JsonNode v = values.getOrDefault(name, Map.of()).get("");
      return v == null ? 0 : v.asLong(0);
    }

    /** An aggregate's text, or null. */
    public String text(String name) {
      JsonNode v = values.getOrDefault(name, Map.of()).get("");
      return v == null || v.isNull() ? null : v.asText();
    }

    /** A card: key → count, largest first. */
    public Map<String, Long> card(String name) {
      Map<String, Long> out = new LinkedHashMap<>();
      values.getOrDefault(name, Map.of()).forEach((k, v) -> out.put(k, v.asLong()));
      return out;
    }
  }
}
