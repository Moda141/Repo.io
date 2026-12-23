package com.nahdetmisr.repoio.stewardship;

import com.nahdetmisr.repoio.golden.Counts;
import java.util.ArrayList;
import java.util.List;

/**
 * The review queue's filters; where(skip) leaves one out ("band", "age" or "pending"). waiting: the pairs with a decision not
 * applied yet; assigned: the pairs a filter on the assignee keeps (or, with unassigned, leaves out), null for no filter.
 */
record PairQuery(String status, List<String> bands, double hiMin, double midMin, List<String> ages, int slaDays,
    String pending, String q, List<String> waiting, List<String> assigned, boolean unassigned) {
  String bandSql() {
    return "CASE WHEN match_probability >= ? THEN 'hi' WHEN match_probability >= ? THEN 'mid' ELSE 'lo' END";
  }

  /** Age band against today's date, given as a parameter (two: today, then the SLA days), so a read stays cacheable for the day. */
  String ageSql() {
    return "CASE WHEN date_diff('day', CAST(created_at AS date), CAST(? AS date)) <= 1 THEN 'new' "
        + "WHEN date_diff('day', CAST(created_at AS date), CAST(? AS date)) <= ? THEN 'near' ELSE 'over' END";
  }

  List<Object> ageParams() {
    String today = java.time.LocalDate.now().toString();
    return List.of(today, today, slaDays);
  }

  /** What every count and the page apply beside the status: the search and the assignee. */
  private void always(StringBuilder w, List<Object> p) {
    if (q != null && !q.isBlank()) {
      String like = "%" + q.trim().toLowerCase() + "%";
      w.append(" AND (lower(left_uid) LIKE ? OR lower(right_uid) LIKE ? OR pair_id = ?)");
      p.addAll(List.of(like, like, q.trim()));
    }
    if (assigned != null) {
      if (assigned.isEmpty()) {
        w.append(unassigned ? "" : " AND 1 = 0");
      } else {
        w.append(" AND pair_id ").append(unassigned ? "NOT " : "").append("IN (").append(Filter.placeholders(assigned.size())).append(")");
        p.addAll(assigned);
      }
    }
  }

  /** The total and the band, age and pending cards from one read; the status, the search and the assignee apply to all of them. */
  Counts counts(String table) {
    StringBuilder w = new StringBuilder(" WHERE status = ?");
    List<Object> p = new ArrayList<>(List.of(status));
    always(w, p);
    Counts c = new Counts(table, w.toString(), p);
    List<String> bs = bands == null ? List.of() : bands.stream().filter(x -> List.of("hi", "mid", "lo").contains(x)).toList();
    if (!bs.isEmpty()) {
      List<Object> fp = new ArrayList<>(List.of(hiMin, midMin));
      fp.addAll(bs);
      c.flag("band", bandSql() + " IN (" + Filter.placeholders(bs.size()) + ")", fp.toArray());
    }
    List<String> as = ages == null ? List.of() : ages.stream().filter(x -> List.of("new", "near", "over").contains(x)).toList();
    if (!as.isEmpty()) {
      List<Object> fp = new ArrayList<>(ageParams());
      fp.addAll(as);
      c.flag("age", ageSql() + " IN (" + Filter.placeholders(as.size()) + ")", fp.toArray());
    }
    if ("only".equals(pending) || "exclude".equals(pending)) {
      c.flag("pending", waiting.isEmpty() ? ("only".equals(pending) ? "1 = 0" : "1 = 1")
          : "pair_id " + ("only".equals(pending) ? "" : "NOT ") + "IN (" + Filter.placeholders(waiting.size()) + ")", waiting.isEmpty()
          ? new Object[0] : waiting.toArray());
    }
    if (!waiting.isEmpty()) {
      c.flag("isWaiting", "pair_id IN (" + Filter.placeholders(waiting.size()) + ")", waiting.toArray());
    }
    java.util.function.Function<String, List<String>> but = skip -> java.util.stream.Stream.of("band", "age", "pending")
        .filter(x -> !x.equals(skip)).filter(c::has).toList();
    c.count("total", but.apply(null));
    c.card("byBand", bandSql(), List.of(hiMin, midMin), but.apply("band"), 3);
    c.card("byAge", ageSql(), ageParams(), but.apply("age"), 3);
    if (!waiting.isEmpty()) {
      List<String> pw = new ArrayList<>(but.apply("pending"));
      pw.add("isWaiting");
      c.count("pendingCount", pw);
    }
    return c;
  }

  Filter where(String skip) {
    StringBuilder w = new StringBuilder(" WHERE status = ?");
    List<Object> p = new ArrayList<>(List.of(status));
    List<String> bs = bands == null ? List.of() : bands.stream().filter(x -> List.of("hi", "mid", "lo").contains(x)).toList();
    if (!"band".equals(skip) && !bs.isEmpty()) {
      w.append(" AND ").append(bandSql()).append(" IN (").append(Filter.placeholders(bs.size())).append(")");
      p.add(hiMin);
      p.add(midMin);
      p.addAll(bs);
    }
    List<String> as = ages == null ? List.of() : ages.stream().filter(x -> List.of("new", "near", "over").contains(x)).toList();
    if (!"age".equals(skip) && !as.isEmpty()) {
      w.append(" AND ").append(ageSql()).append(" IN (").append(Filter.placeholders(as.size())).append(")");
      p.addAll(ageParams());
      p.addAll(as);
    }
    if (!"pending".equals(skip) && ("only".equals(pending) || "exclude".equals(pending))) {
      if (waiting.isEmpty()) {
        w.append("only".equals(pending) ? " AND 1 = 0" : "");
      } else {
        w.append(" AND pair_id ").append("only".equals(pending) ? "" : "NOT ").append("IN (").append(Filter.placeholders(waiting.size())).append(")");
        p.addAll(waiting);
      }
    }
    always(w, p);
    return new Filter(w.toString(), p);
  }
}
