package com.nahdetmisr.repoio.dq;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.GoldenMasking;
import com.nahdetmisr.repoio.golden.Lake;
import com.nahdetmisr.repoio.modeling.ModelAttributes;
import com.nahdetmisr.repoio.modeling.SourceMappings;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.BiFunction;
import org.jdbi.v3.core.Jdbi;

/**
 * The records a test page shows: a sample to try a test on, and a few that failed the last run. A sensitive value is
 * masked for everyone here (Mohamed, 2026-12-22); the values a test reads go only to the evaluator.
 */
public class DqRecords {
  private static final ObjectMapper M = new ObjectMapper();
  private static final int EXAMPLES = 5;

  /** examples: a few failing values, masked; null for an empty value. */
  public record Preview(int sample, int checked, int failed, List<String> examples) {}

  /** held: waiting in Quarantine now. */
  public record Failing(String sourceKey, String name, String value, boolean held) {}

  /** held: how many records wait in Quarantine because of this test. */
  public record Failures(long held, List<Failing> records) {}

  private final Lake lake;
  private final ModelAttributes models;
  private final Jdbi jdbi;
  private final DqEvaluator evaluator;

  public DqRecords(Lake lake, ModelAttributes models, Jdbi jdbi, DqEvaluator evaluator) {
    this.lake = lake;
    this.models = models;
    this.jdbi = jdbi;
    this.evaluator = evaluator;
  }

  Preview preview(DqTestStore.Target t, Map<String, Object> params, int sample) {
    List<String> cols = DqDefinition.columns(t.column(), params);
    List<Map<String, String>> rows = new ArrayList<>();
    if ("repository".equals(t.level())) {
      Domains.Domain d = models.golden(t.domain());
      lake.query("SELECT " + select(d, cols) + " FROM staged." + d.name() + " LIMIT " + sample).forEach(r -> {
        Map<String, String> row = new LinkedHashMap<>();
        for (int i = 0; i < cols.size(); i++) {
          row.put(cols.get(i), text(r.get("c" + i)));
        }
        rows.add(row);
      });
    } else {
      lake.query("SELECT record FROM raw." + t.domain() + " WHERE source_system = ? LIMIT " + sample, t.source()).forEach(r -> {
        JsonNode rec = record(r.get("record"));
        Map<String, String> row = new LinkedHashMap<>();
        cols.forEach(c -> row.put(c, text(rec.get(c))));
        rows.add(row);
      });
    }
    Map<String, Object> test = new LinkedHashMap<>(Map.of("check", t.check(), "column", t.column(), "params", params));
    test.put("source", t.source());
    DqEvaluator.Outcome o = evaluator.evaluate(test, rows);
    BiFunction<String, String, String> mask = masking(t);
    List<String> examples = new ArrayList<>();
    o.failed().stream().limit(EXAMPLES).forEach(i -> examples.add(mask.apply(t.column(), rows.get(i).get(t.column()))));
    return new Preview(rows.size(), o.checked(), o.failed().size(), examples);
  }

  /** The records behind the keys the last run kept, as they are now. */
  Failures failing(DqTestStore.Test t, List<String> keys) {
    DqTestStore.Target g = new DqTestStore.Target(t.domain(), t.level(), t.source(), t.column(), t.check());
    BiFunction<String, String, String> mask = masking(g);
    Object[] in = keys.toArray();
    String marks = "(" + String.join(", ", Collections.nCopies(in.length, "?")) + ")";
    Map<String, Failing> out = new LinkedHashMap<>();
    if ("source".equals(t.level())) {
      if (in.length > 0) {
        Object[] p = new Object[in.length + 1];
        p[0] = t.source();
        System.arraycopy(in, 0, p, 1, in.length);
        lake.query("SELECT source_key, max_by(record, received_at) AS record FROM raw." + t.domain() + " WHERE source_system = ? AND source_key IN " + marks
            + " GROUP BY source_key ORDER BY source_key", p).forEach(r -> {
              String k = text(r.get("source_key"));
              out.put(k, new Failing(k, null, mask.apply(t.column(), text(record(r.get("record")).get(t.column()))), false));
            });
      }
      return new Failures(0, List.copyOf(out.values()));
    }
    Domains.Domain d = models.golden(t.domain());
    var held = lake.async("SELECT count(*) AS n FROM quarantine." + d.name() + " WHERE status = 'open' AND contains(dq_failures, ?)", "test_" + t.id());
    if (in.length > 0) {
      String what = "SELECT source_key, " + select(d, List.of(d.nameColumn(), t.column()));
      var staged = lake.async(what + " FROM staged." + d.name() + " WHERE source_key IN " + marks + " ORDER BY source_key", in);
      var open = lake.async(what + " FROM quarantine." + d.name() + " WHERE status = 'open' AND source_key IN " + marks, in);
      java.util.function.BiConsumer<JsonNode, Boolean> add = (r, h) -> {
        String k = text(r.get("source_key"));
        out.put(k, new Failing(k, mask.apply(d.nameColumn(), text(r.get("c0"))), mask.apply(t.column(), text(r.get("c1"))), h));
      };
      com.nahdetmisr.repoio.golden.GoldenStore.get(staged).forEach(r -> add.accept(r, false));
      com.nahdetmisr.repoio.golden.GoldenStore.get(open).forEach(r -> add.accept(r, true));  // the held version is the current one
    }
    return new Failures(com.nahdetmisr.repoio.golden.GoldenStore.get(held).path(0).path("n").asLong(), List.copyOf(out.values()));
  }

  /** Names come from the domain's own fields, never from the caller. */
  private static String select(Domains.Domain d, List<String> cols) {
    List<String> out = new ArrayList<>();
    for (int i = 0; i < cols.size(); i++) {
      Domains.Field f = d.byColumn(cols.get(i));
      if (f == null) {
        throw DqDefinition.bad("The repository has no column " + cols.get(i) + " yet.");
      }
      out.add((f.array() ? "array_join(" + f.column() + ", ', ')" : f.column()) + " AS c" + i);
    }
    return String.join(", ", out);
  }

  /** column, value → the value as shown: sensitive ones masked by the attribute's rule. */
  private BiFunction<String, String, String> masking(DqTestStore.Target t) {
    if ("source".equals(t.level())) {
      SourceMappings m = jdbi.withHandle(h -> SourceMappings.of(h, models.catalogue(), t.domain()));
      return (c, v) -> m.hidden(t.source(), c, v);
    }
    Domains.Domain d = models.golden(t.domain());
    return (c, v) -> {
      Domains.Field f = d.byColumn(c);
      return v == null || f == null || f.classification() == null ? v : GoldenMasking.maskText(v, f.mask() == null ? "full" : f.mask());
    };
  }

  private static JsonNode record(JsonNode n) {
    try {
      return n == null || n.isNull() ? M.createObjectNode() : n.isTextual() ? M.readTree(n.asText()) : n;
    } catch (java.io.IOException e) {
      return M.createObjectNode();
    }
  }

  private static String text(JsonNode n) {
    return n == null || n.isNull() || n.isMissingNode() ? null : n.isValueNode() ? n.asText() : n.toString();
  }
}
