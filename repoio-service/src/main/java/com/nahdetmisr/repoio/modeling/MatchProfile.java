package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nahdetmisr.repoio.golden.GoldenStore;
import com.nahdetmisr.repoio.golden.Lake;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.stream.Collectors;

/**
 * What a model's match rules would do on the repository's staged records, before it is published
 * (openspec/changes/match-rules-in-model §2, §3): the words common enough to suggest as stopwords, and per blocking key
 * how many records share its values — the largest block, the pairs it would compare, and how many values the shared-value
 * guard would leave out. Read-only Trino reads; it suggests, it never changes the model (ADR-0013).
 */
public final class MatchProfile {
  /** A blocking value shared by more records is left out by the stream (REPOIO_MATCH_MAX_BLOCK). */
  public static final int MAX_BLOCK = 500;

  public record Word(String word, long count) {}

  /** One blocking key: distinct values, the largest block, the pairs the stream compares (values over the guard are left
   * out, so they add none), and how many values are over the guard. */
  public record Block(String key, String kind, long values, long largest, long pairs, long overLimit) {}

  public record Profile(long total, double share, Map<String, List<Word>> stopwords, List<Block> blocks, List<String> notes) {}

  private MatchProfile() {}

  /** The column a similar-text attribute is split into words from: the stored normalised name for the name attribute. */
  static String textColumn(String attr, String nameAttr) {
    return attr.equals(nameAttr) ? "name_norm" : "lower(trim(CAST(" + attr + " AS varchar)))";
  }

  static String wordsSql(String domain, String column) {
    return "SELECT w AS word, count(*) AS n FROM (SELECT DISTINCT source_key, w FROM staged." + domain
        + " CROSS JOIN UNNEST(split(" + column + ", ' ')) AS t(w) WHERE " + column + " IS NOT NULL) "
        + "WHERE w <> '' GROUP BY w HAVING count(*) >= ? ORDER BY n DESC LIMIT 100";
  }

  /** values: an SQL expression producing the key's values, one row per (record, value). */
  static String blockSql(String values) {
    return "SELECT count(*) AS vals, coalesce(max(n), 0) AS largest, coalesce(sum(CASE WHEN n <= " + MAX_BLOCK + " THEN n * (n - 1) / 2 ELSE 0 END), 0) AS pairs, "
        + "count_if(n > " + MAX_BLOCK + ") AS over_limit FROM (SELECT v, count(*) AS n FROM (" + values + ") "
        + "WHERE v IS NOT NULL AND v <> '' GROUP BY v)";
  }

  static String identifierValues(String domain, String attr) {
    return "SELECT CAST(" + attr + " AS varchar) AS v FROM staged." + domain;
  }

  static String phoneValues(String domain, List<String> phones) {
    String arr = phones.stream().map(p -> "CAST(" + p + " AS varchar)").collect(Collectors.joining(", "));
    return "SELECT DISTINCT source_key, p AS v FROM staged." + domain + " CROSS JOIN UNNEST(ARRAY[" + arr + "]) AS t(p)";
  }

  static String wordValues(String domain, String column, List<String> stopwords) {
    String not = stopwords.isEmpty() ? "" : " AND w NOT IN (" + stopwords.stream()
        .map(w -> "'" + w.replace("'", "''") + "'").collect(Collectors.joining(", ")) + ")";
    return "SELECT DISTINCT source_key, w AS v FROM staged." + domain + " CROSS JOIN UNNEST(split(" + column + ", ' ')) AS t(w) "
        + "WHERE " + column + " IS NOT NULL" + not;
  }

  /** Reads the profile; reads run side by side. share: the part of the records a word is held by to be suggested. */
  public static Profile read(Lake lake, String domain, List<Catalogue.AttributeDef> defs, MatchRules rules, double share) {
    Map<String, Catalogue.AttributeDef> byName = new LinkedHashMap<>();
    defs.forEach(a -> byName.put(a.name(), a));
    String nameAttr = Catalogue.nameAttribute(defs);
    long total = GoldenStore.get(lake.async("SELECT count(*) AS n FROM staged." + domain)).get(0).path("n").asLong();
    long min = Math.max(2, (long) Math.ceil(total * share));
    List<String> notes = new ArrayList<>();
    Map<String, CompletableFuture<ArrayNode>> words = new LinkedHashMap<>();
    List<String> identifiers = new ArrayList<>();
    List<String> phones = new ArrayList<>();
    List<String> similar = new ArrayList<>();
    rules.rolesOf().forEach((attr, r) -> {
      Catalogue.AttributeDef a = byName.get(attr);
      if (a == null || r == null) {
        return;
      }
      if ("identifier".equals(r.role())) {
        ("phone".equals(a.type()) ? phones : identifiers).add(attr);
      } else if ("similar".equals(r.role())) {
        similar.add(attr);
      }
    });
    for (String attr : similar) {
      if ("restricted".equals(byName.get(attr).sensitivity())) {
        notes.add(attr + " is restricted: its words are not shown.");
        continue;
      }
      words.put(attr, lake.async(wordsSql(domain, textColumn(attr, nameAttr)), min));
    }
    Map<String, CompletableFuture<ArrayNode>> blocks = new LinkedHashMap<>();
    identifiers.forEach(a -> blocks.put(a + "|identifier", lake.async(blockSql(identifierValues(domain, a)))));
    if (!phones.isEmpty()) {
      blocks.put("phones|phone set", lake.async(blockSql(phoneValues(domain, phones))));
    }
    similar.forEach(a -> blocks.put(a + "|words", lake.async(blockSql(wordValues(domain, textColumn(a, nameAttr),
        rules.stopwordsOf().getOrDefault(a, List.of()))))));
    Map<String, List<Word>> suggested = new LinkedHashMap<>();
    words.forEach((attr, f) -> {
      List<Word> list = new ArrayList<>();
      GoldenStore.get(f).forEach(r -> list.add(new Word(r.path("word").asText(), r.path("n").asLong())));
      suggested.put(attr, list);
    });
    List<Block> out = new ArrayList<>();
    blocks.forEach((key, f) -> {
      JsonNode r = GoldenStore.get(f).get(0);
      String[] k = key.split("\\|", 2);
      out.add(new Block(k[0], k[1], r.path("vals").asLong(), r.path("largest").asLong(), r.path("pairs").asLong(),
          r.path("over_limit").asLong()));
    });
    if (!rules.segmentsOf().isEmpty() || rules.segmentBy() != null) {
      notes.add("Pairs are counted across the whole repository: names are compared only within a segment, so the stream "
          + "compares fewer.");
    }
    return new Profile(total, share, suggested, out, notes);
  }
}
