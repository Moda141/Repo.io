package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

/**
 * The thresholds that cost least on the pairs stewards decided (openspec/changes/threshold-suggestion, ADR-0013 §1). The
 * search only; {@link ThresholdSuggestionResource} reads what it works on. Likelihoods are in steps of 0.01 (0 to 100).
 */
final class ThresholdSuggestion {
  static final int ENOUGH = 50;
  static final int ENOUGH_OF_EACH = 10;
  static final double LARGEST_GAP = 0.25;
  /** The limits of the thresholds on the model's page. */
  private static final int REVIEW_MIN = 50;
  private static final int AUTO_MIN = 60;
  private static final int AUTO_MAX = 99;
  private static final ObjectMapper M = new ObjectMapper();

  private final long[] confirmed = new long[101];
  private final long[] rejected = new long[101];
  private final double wrongMerge;
  private final double missed;

  /** scored: [step, confirmed, rejected] counts; the costs in reviews. */
  ThresholdSuggestion(JsonNode scored, double wrongMerge, double missed) {
    for (JsonNode s : scored) {
      int step = Math.max(0, Math.min(100, s.path(0).asInt()));
      confirmed[step] += s.path(1).asLong();
      rejected[step] += s.path(2).asLong();
    }
    this.wrongMerge = wrongMerge;
    this.missed = missed;
  }

  private record Outcome(int review, int auto, long wrong, long apart, long reviews, double cost) {}

  ObjectNode suggest(double currentReview, double currentAuto) {
    long yes = java.util.stream.LongStream.of(confirmed).sum();
    long no = java.util.stream.LongStream.of(rejected).sum();
    ObjectNode out = M.createObjectNode();
    out.put("confirmed", yes);
    out.put("rejected", no);
    out.put("needed", ENOUGH);
    out.put("neededOfEach", ENOUGH_OF_EACH);
    int review = step(currentReview);
    int auto = step(currentAuto);
    if (yes + no < ENOUGH || yes < ENOUGH_OF_EACH || no < ENOUGH_OF_EACH) {
      return out.put("state", "few_decisions");
    }
    double gap = gap(yes + no);
    out.put("gap", Math.round(gap * 100) / 100.0);
    out.set("current", json(outcome(review, auto)));
    if (gap > LARGEST_GAP) {
      return out.put("state", "poor_likelihood");
    }
    Outcome best = best(review, auto);
    if (best == null) {
      return out.put("state", "no_evidence_in_range");
    }
    out.set("suggested", json(best));
    return out.put("state", "ok");
  }

  /** Every pair of thresholds within the evidence; equal costs go to the pair nearest the current one. */
  private Outcome best(int review, int auto) {
    int low = 0;
    while (confirmed[low] + rejected[low] == 0) {
      low++;
    }
    int high = 100;
    while (confirmed[high] + rejected[high] == 0) {
      high--;
    }
    Outcome best = null;
    // one step above the highest decided likelihood: nothing decided would merge alone
    for (int a = Math.max(AUTO_MIN, low); a <= Math.min(AUTO_MAX, high + 1); a++) {
      for (int r = Math.max(REVIEW_MIN, low); r < a; r++) {
        Outcome o = outcome(r, a);
        if (best == null || o.cost < best.cost - 1e-9
            || Math.abs(o.cost - best.cost) <= 1e-9 && far(o, review, auto) < far(best, review, auto)) {
          best = o;
        }
      }
    }
    return best;
  }

  private static int far(Outcome o, int review, int auto) {
    return Math.abs(o.review - review) + Math.abs(o.auto - auto);
  }

  private Outcome outcome(int review, int auto) {
    long wrong = 0;
    long apart = 0;
    long reviews = 0;
    for (int i = 0; i <= 100; i++) {
      if (i >= auto) {
        wrong += rejected[i];
      } else if (i >= review) {
        reviews += confirmed[i] + rejected[i];
      } else {
        apart += confirmed[i];
      }
    }
    return new Outcome(review, auto, wrong, apart, reviews, wrong * wrongMerge * missed + apart * missed + reviews);
  }

  /** How far the likelihood is from the share stewards confirmed, over tenths, weighted by their pairs. */
  private double gap(long all) {
    double sum = 0;
    for (int t = 0; t < 10; t++) {
      double said = 0;
      long yes = 0;
      for (int i = t * 10; i < (t == 9 ? 101 : t * 10 + 10); i++) {
        said += (confirmed[i] + rejected[i]) * i / 100.0;
        yes += confirmed[i];
      }
      sum += Math.abs(said - yes);
    }
    return sum / all;
  }

  private static int step(double threshold) {
    return (int) Math.round(threshold * 100);
  }

  private static ObjectNode json(Outcome o) {
    return M.createObjectNode().put("review", o.review / 100.0).put("autoMerge", o.auto / 100.0).put("wrongMerges", o.wrong)
        .put("missedDuplicates", o.apart).put("reviews", o.reviews).put("cost", o.cost);
  }
}
