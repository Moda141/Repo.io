package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeSet;

/**
 * How far a golden record can be trusted (openspec/changes/record-rating): five checks of equal weight, one star each.
 * The rule only; {@link RatingResource} reads what it is made from.
 */
final class RecordRating {
  static final double QUALITY = 85;
  static final double AGREEMENT = 0.8;
  static final int SOURCES = 2;
  static final int FRESH_DAYS = 90;
  private static final String RULE_VERSION = "1";
  private static final ObjectMapper M = new ObjectMapper();

  private RecordRating() {}

  /** row: quality_score, source_agreement, source_keys and fresh, as the golden table answers them. */
  static ObjectNode of(JsonNode row, boolean open, Instant at) {
    Map<String, Boolean> checks = new LinkedHashMap<>();
    checks.put("quality", row.path("quality_score").asDouble(0) >= QUALITY);
    checks.put("agreement", row.path("source_agreement").asDouble(0) >= AGREEMENT);
    checks.put("sources", systems(row.path("source_keys")) >= SOURCES);
    checks.put("fresh", row.path("fresh").asBoolean(false));
    checks.put("clear", !open);
    int weight = 100 / checks.size();
    int stars = (int) checks.values().stream().filter(Boolean::booleanValue).count();
    ObjectNode out = M.createObjectNode();
    out.put("stars", stars);
    out.put("score", stars * weight);
    var factors = out.putArray("factors");
    checks.forEach((key, met) -> factors.addObject().put("key", key).put("met", met).put("weight", weight));
    out.put("ruleVersion", RULE_VERSION);
    out.put("computedAt", at.toString());
    return out;
  }

  /** The source systems behind the record; a steward's correction is not one. */
  private static int systems(JsonNode keys) {
    TreeSet<String> out = new TreeSet<>();
    keys.forEach(k -> out.add(k.asText().split(":", 2)[0]));
    out.remove("steward");
    return out.size();
  }
}
