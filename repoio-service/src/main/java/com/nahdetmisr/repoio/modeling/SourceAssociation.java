package com.nahdetmisr.repoio.modeling;

import com.nahdetmisr.repoio.api.ProblemException;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** A link between two source tables (openspec/changes/source-table-model-view). */
public record SourceAssociation(UUID id, Table from, Table to, String relation, List<Pair> pairs, List<String> bring, String createdBy,
    OffsetDateTime createdAt, String updatedBy, OffsetDateTime updatedAt) {
  static final int MAX_PAIRS = 5;
  static final int MAX_BRING = 50;
  private static final Set<String> RELATIONS = Set.of("one_to_one", "many_to_one", "one_to_many");

  /** bring: the columns of {@code to} shown on {@code from}; null on a link saved before they could be chosen. */
  SourceAssociation bringing(List<String> columns) {
    return new SourceAssociation(id, from, to, relation, pairs, columns, createdBy, createdAt, updatedBy, updatedAt);
  }

  /** raw.&lt;domain&gt; of one source system. */
  public record Table(String domain, String source) {
    @Override
    public String toString() {
      return "raw." + domain + " (" + source + ")";
    }
  }

  /** A column on each side; minSimilarity: percent, fuzzy pairs only. */
  public record Pair(String from, String to, String compare, Integer minSimilarity) {
    boolean isFuzzy() {
      return "fuzzy".equals(compare);
    }

    @Override
    public String toString() {
      return from + (isFuzzy() ? " ~" + minSimilarity + "% " : " = ") + to;
    }
  }

  /** What the console sends to save or to check. */
  public record Draft(Table from, Table to, String relation, List<Pair> pairs, List<String> bring) {

    /** The draft with its pairs made plain; refuses what cannot be a link. Whether tables and columns exist is asked apart. */
    Draft valid() {
      if (from == null || to == null || from.equals(to)) {
        throw ProblemException.badRequest("bad_tables", "A link joins two different source tables.");
      }
      if (relation == null || !RELATIONS.contains(relation)) {
        throw ProblemException.badRequest("bad_relation", "The relation is one_to_one, many_to_one or one_to_many.");
      }
      if (pairs == null || pairs.isEmpty() || pairs.size() > MAX_PAIRS) {
        throw ProblemException.badRequest("bad_pairs", "A link has 1 to " + MAX_PAIRS + " column pairs.");
      }
      Set<String> seen = new HashSet<>();
      List<Pair> plain = pairs.stream().map(p -> {
        if (p == null || p.from() == null || p.to() == null || !Set.of("exact", "fuzzy").contains(String.valueOf(p.compare()))) {
          throw ProblemException.badRequest("bad_pairs", "Each pair names a column on both sides and compares exact or fuzzy.");
        }
        if (!seen.add(p.from() + "\u0000" + p.to())) {
          throw ProblemException.badRequest("bad_pairs", "The same two columns are paired twice.");
        }
        if (p.isFuzzy() && (p.minSimilarity() == null || p.minSimilarity() < 50 || p.minSimilarity() > 100)) {
          throw ProblemException.badRequest("bad_similarity", "A fuzzy pair needs a least similarity of 50 to 100 percent.");
        }
        return p.isFuzzy() ? p : new Pair(p.from(), p.to(), "exact", null);
      }).toList();
      List<String> columns = bring == null ? null : bring.stream().distinct().toList();
      if (columns != null && (columns.size() > MAX_BRING || columns.contains(null))) {
        throw ProblemException.badRequest("bad_columns", "A link brings at most " + MAX_BRING + " columns.");
      }
      return new Draft(from, to, relation, plain, columns);
    }

    String summary() {
      return relation + ": " + String.join(", ", pairs.stream().map(Pair::toString).toList())
          + (bring == null || bring.isEmpty() ? "" : "; brings " + String.join(", ", bring));
    }
  }
}
