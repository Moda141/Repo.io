package com.nahdetmisr.repoio.search;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.GoldenMasking;
import com.nahdetmisr.repoio.modeling.Catalogue;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.StreamSupport;

/**
 * Finds golden records in the search projection (ADR-0014): by the beginnings of the words of their name, by master ID, by
 * source key, and by phone. It answers which record it is; the record itself is read from Iceberg by its own page.
 */
public class GoldenSearch {
  private static final ObjectMapper M = new ObjectMapper();

  /** Posts a search to the index; empty when it cannot answer. */
  public interface Index {
    Optional<JsonNode> search(List<String> domains, JsonNode body);
  }

  /** available: false when the index did not answer. */
  public record Found(boolean available, int total, List<Hit> hits) {}

  private final Index index;
  private final Function<String, List<Catalogue.AttributeDef>> models;

  public GoldenSearch(Index index, Function<String, List<Catalogue.AttributeDef>> models) {
    this.index = index;
    this.models = models;
  }

  public Found find(String q, List<String> domains, String source, int limit, boolean privileged) {
    // a domain whose names are sensitive is searched by those who may read them
    List<String> open = domains.stream().filter(d -> models.apply(d).stream().filter(a -> "name".equals(a.type())).findFirst()
        .map(a -> "none".equals(a.sensitivity()) || privileged && "confidential".equals(a.sensitivity())).orElse(false)).toList();
    if (open.isEmpty()) {
      return new Found(true, 0, List.of());
    }
    boolean phones = privileged || open.stream().allMatch(d -> phoneRule(d) == null);
    Optional<JsonNode> r = index.search(open, body(q, source, limit, phones));
    if (r.isEmpty()) {
      return new Found(false, 0, List.of());
    }
    List<Hit> hits = new ArrayList<>();
    double best = Math.max(1, r.get().path("hits").path("max_score").asDouble(1));
    r.get().path("hits").path("hits").forEach(h -> hits.add(hit(h, best)));
    return new Found(true, r.get().path("hits").path("total").path("value").asInt(), hits);
  }

  static ObjectNode body(String q, String source, int limit, boolean phones) {
    ObjectNode b = M.createObjectNode();
    b.put("size", limit).put("track_total_hits", true);
    ObjectNode bool = b.putObject("query").putObject("bool");
    if (source != null) {
      bool.putArray("filter").addObject().putObject("prefix").putObject("sourceKeys").put("value", source.toLowerCase(java.util.Locale.ROOT) + ":");
    }
    ArrayNode should = bool.putArray("should");
    String text = q.trim();
    if (text.isEmpty()) {
      bool.putArray("must").addObject().putObject("match_all");
      return b;
    }
    bool.put("minimum_should_match", 1);
    String code = text.toLowerCase(java.util.Locale.ROOT);
    constant(should, "id", "term", "masterId", code, 100);
    constant(should, "key", "term", "sourceKeys", code, 60);
    if (code.startsWith("gr-") && code.length() >= 6) {
      constant(should, "idStart", "prefix", "masterId", code, 40);
    }
    String digits = digits(text);
    if (phones && digits.length() >= 6 && text.replaceAll("[\\d٠-٩۰-۹+()\\s.-]", "").isEmpty()) {
      constant(should, "phone", "prefix", "phones", digits, 60);
      constant(should, "phoneEnd", "prefix", "phonesEnd", new StringBuilder(digits).reverse().toString(), 50);
    }
    // every word begins a word of the name; whole words count more
    ObjectNode name = should.addObject().putObject("bool").put("_name", "name");
    name.putArray("must").addObject().putObject("match").putObject("name").put("query", text).put("operator", "and");
    name.putArray("should").addObject().putObject("match").putObject("name.words").put("query", text).put("boost", 3);
    return b;
  }

  private static void constant(ArrayNode should, String name, String kind, String field, String value, double boost) {
    ObjectNode c = should.addObject().putObject("constant_score");
    c.put("boost", boost).put("_name", name);
    c.putObject("filter").putObject(kind).putObject(field).put("value", value);
  }

  /** A phone as the index holds it: +20, 0020, spaces and Arabic digits do not matter. */
  static String digits(String s) {
    StringBuilder b = new StringBuilder();
    s.chars().filter(Character::isDigit).forEach(c -> b.append(Character.digit(c, 10)));
    String d = b.toString().replaceFirst("^0020", "20");
    return d.length() > 4 && d.matches("20[1-9]\\d*") ? "0" + d.substring(2) : d;
  }

  private Hit hit(JsonNode h, double best) {
    JsonNode s = h.path("_source");
    String domain = h.path("_index").asText().split("-")[1], rule = phoneRule(domain);
    List<String> by = StreamSupport.stream(h.path("matched_queries").spliterator(), false).map(JsonNode::asText).toList();
    double score = by.contains("id") ? 100 : by.contains("phone") || by.contains("phoneEnd") || by.contains("key") ? 60 : by.contains("idStart") ? 40
        : 11 + 9 * h.path("_score").asDouble() / best;
    if (!"Active".equals(s.path("status").asText())) {
      score *= 0.8;  // a deactivated record is found after the active ones
    }
    List<String> phones = strings(s.path("phones")).stream().map(p -> rule == null ? p : GoldenMasking.maskText(p, rule)).toList();
    return new Hit("golden", s.path("masterId").asText(), text(s, "name"), null, domain, null, null, text(s, "status"), text(s, "place"),
        s.path("quality").isNumber() ? s.path("quality").asDouble() : null, phones, strings(s.path("sourceKeys")),
        s.path("changedAt").isTextual() ? OffsetDateTime.parse(s.path("changedAt").asText()) : null, score);
  }

  /** How the domain's phones are shown, or null when none of them is sensitive. */
  private String phoneRule(String domain) {
    return models.apply(domain).stream().filter(a -> "phone".equals(a.type()) && "confidential".equals(a.sensitivity())).findFirst()
        .map(a -> a.mask() == null ? "phone" : a.mask()).orElse(null);
  }

  private static String text(JsonNode n, String k) {
    return n.path(k).isTextual() ? n.path(k).asText() : null;
  }

  private static List<String> strings(JsonNode a) {
    return StreamSupport.stream(a.spliterator(), false).map(JsonNode::asText).toList();
  }

  public static List<String> all() {
    return List.copyOf(Domains.NAMES);
  }
}
