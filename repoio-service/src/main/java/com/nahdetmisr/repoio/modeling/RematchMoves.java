package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nahdetmisr.repoio.golden.GoldenStore;
import com.nahdetmisr.repoio.golden.Lake;
import java.util.ArrayList;
import java.util.List;

/**
 * What one move of a re-match preview does (openspec/changes/rematch-move-compare): the preview's cluster the record
 * joins, where its members are now, what stays in and leaves the golden records it moves between, and the scores the
 * preview gave the record. Reads the shadow tables and the live cross-reference through Trino, side by side; returns
 * keys, master IDs, counts and scores only, never record values.
 */
public final class RematchMoves {
  /** Members listed (a cluster is a handful of records; the counts cover all of them). */
  static final int MEMBERS = 100;
  /** The record's scores listed, best first. */
  static final int SCORES = 10;

  public record Member(String sourceKey, String now) {}

  public record Side(String masterId, long now, long withRecord) {}

  public record Score(String other, String kind, double probability, Double weight, String decision) {}

  public record Together(long total, long fromTo, long fromFrom, long fromOther, long unlinked, List<Member> members) {}

  public record Move(String sourceKey, String cluster, Side from, Side to, Together together, List<Score> scores) {}

  private final Lake lake;

  public RematchMoves(Lake lake) {
    this.lake = lake;
  }

  /** The move of sourceKey in the preview of domain d (a validated table name); null when the preview has no such record. */
  public Move read(String d, String sourceKey, String from, String to) {
    String cluster = "(SELECT cluster_id FROM rematch." + d + "_xref WHERE source_key = ?)";
    var clusterF = lake.async("SELECT cluster_id FROM rematch." + d + "_xref WHERE source_key = ?", sourceKey);
    var membersF = lake.async("SELECT s.source_key, x.master_id FROM rematch." + d + "_xref s LEFT JOIN golden." + d
        + "_xref x ON x.source_key = s.source_key WHERE s.cluster_id = " + cluster + " ORDER BY s.source_key", sourceKey);
    var fromF = from == null ? null : side(d, cluster, sourceKey, from);
    var toF = to == null ? null : side(d, cluster, sourceKey, to);
    var scoresF = lake.async("SELECT left_uid, right_uid, match_probability, match_weight, decision FROM rematch." + d
        + "_pairs WHERE left_uid = ? OR right_uid = ? ORDER BY match_probability DESC LIMIT " + SCORES,
        "n:" + sourceKey, "n:" + sourceKey);
    ArrayNode c = GoldenStore.get(clusterF);
    if (c.isEmpty()) {
      return null;
    }
    String clusterId = c.get(0).path("cluster_id").asText();
    long fromTo = 0;
    long fromFrom = 0;
    long fromOther = 0;
    long unlinked = 0;
    List<Member> members = new ArrayList<>();
    ArrayNode all = GoldenStore.get(membersF);
    for (JsonNode m : all) {
      String now = m.path("master_id").isNull() || m.path("master_id").isMissingNode() ? null : m.path("master_id").asText();
      switch (where(now, from, to)) {
        case "unlinked" -> unlinked++;
        case "to" -> fromTo++;
        case "from" -> fromFrom++;
        default -> fromOther++;
      }
      if (members.size() < MEMBERS) {
        members.add(new Member(m.path("source_key").asText(), now));
      }
    }
    List<Score> scores = new ArrayList<>();
    for (JsonNode p : GoldenStore.get(scoresF)) {
      String l = p.path("left_uid").asText();
      String other = l.equals("n:" + sourceKey) ? p.path("right_uid").asText() : l;
      // the other side: another record of the same batch (n:<source key>) or a cluster built before it (g:<cluster>)
      boolean isCluster = other.startsWith("g:");
      String id = other.length() > 2 ? other.substring(2) : other;
      scores.add(new Score(isCluster && id.equals(clusterId) ? "joined" : id, isCluster ? "cluster" : "record",
          p.path("match_probability").asDouble(), p.path("match_weight").isNumber() ? p.path("match_weight").asDouble() : null,
          p.path("decision").asText(null)));
    }
    return new Move(sourceKey, clusterId, fromF == null ? null : side(from, fromF), toF == null ? null : side(to, toF),
        new Together(all.size(), fromTo, fromFrom, fromOther, unlinked, members), scores);
  }

  private java.util.concurrent.CompletableFuture<ArrayNode> side(String d, String cluster, String sourceKey, String master) {
    return lake.async("SELECT count(*) AS n, count_if(s.cluster_id = " + cluster + ") AS w FROM golden." + d + "_xref x "
        + "LEFT JOIN rematch." + d + "_xref s ON s.source_key = x.source_key WHERE x.master_id = ?", sourceKey, master);
  }

  private static Side side(String master, java.util.concurrent.CompletableFuture<ArrayNode> f) {
    ArrayNode r = GoldenStore.get(f);
    JsonNode row = r.isEmpty() ? null : r.get(0);
    return new Side(master, row == null ? 0 : row.path("n").asLong(), row == null ? 0 : row.path("w").asLong());
  }

  /** Where a member of the cluster is now: not linked yet, in To, in From, or in another golden record. */
  static String where(String now, String from, String to) {
    return now == null ? "unlinked" : now.equals(to) ? "to" : now.equals(from) ? "from" : "other";
  }
}
