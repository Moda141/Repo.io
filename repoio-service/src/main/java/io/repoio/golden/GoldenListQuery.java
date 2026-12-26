package io.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.repoio.api.ProblemException;
import io.repoio.auth.Role;
import io.repoio.auth.UserPrincipal;
import io.repoio.entities.Domains;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.SecurityContext;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * The golden records list's filters as SQL; where(skip) leaves one dimension out ("source", "quality", "tab" or
 * "eq:field"). Split from GoldenRecordResource (CLAUDE.md rule 18).
 */
final class GoldenListQuery {
  final Domains.Domain d;
  final String q;
  final String status;
  final List<String> source;
  final String quality;
  final List<String> eq;
  final List<String> like;
  final String tab;
  final List<String> open;
  final Searchable may;

  /** What this caller may search by: the values they are shown unmasked. */
  record Searchable(boolean name, boolean phone) {
    static final Searchable ALL = new Searchable(true, true);

    /** Phones are found through one key made of every phone attribute, so all of them must be readable. */
    static Searchable of(Domains.Domain d, List<io.repoio.modeling.Catalogue.AttributeDef> model, boolean privileged) {
      Domains.Field name = d.byColumn(d.nameColumn());
      List<io.repoio.modeling.Catalogue.AttributeDef> phones = model.stream().filter(a -> "phone".equals(a.type())).toList();
      return new Searchable(name == null || GoldenMasking.readable(name.classification(), privileged),
          phones.isEmpty() ? privileged : phones.stream().allMatch(a -> GoldenMasking.readable(a.sensitivity(), privileged)));
    }
  }

  GoldenListQuery(Domains.Domain d, String q, String status, List<String> source, String quality, List<String> eq, List<String> like,
      String tab, List<String> open, Searchable may) {
    this.d = d;
    this.q = q;
    this.status = status;
    this.source = source;
    this.quality = quality;
    this.eq = eq;
    this.like = like;
    this.tab = tab;
    this.open = open;
    this.may = may;
    eq.forEach(e -> field(e.substring(0, Math.max(0, e.indexOf('=')))));
  }

  /** A field a filter or a facet may use: by its JSON name or column, not an array, not sensitive. */
  Domains.Field fieldOrNull(String name) {
    Domains.Field f = d.fields().stream().filter(x -> x.json().equals(name) || x.column().equals(name)).findFirst().orElse(null);
    String c = f == null ? null : f.classification();
    return f == null || f.array() || !(c == null || "none".equals(c) || "public".equals(c) || "internal".equals(c)) ? null : f;
  }

  Domains.Field field(String name) {
    Domains.Field f = fieldOrNull(name);
    if (f == null) {
      throw ProblemException.badRequest("unknown_filter", "Filter on a field of the model that is not sensitive: " + name);
    }
    return f;
  }

  /** A named filter: the names a card may leave out are "source", "quality", "eq:<field>" and "tab". */
  private record Part(String name, String sql, List<Object> params) {
  }

  List<Part> parts() {
    List<Part> out = new ArrayList<>();
    if (status != null && !status.isBlank()) {
      out.add(new Part("status", "status = ?", List.of(status.trim())));
    }
    if (q != null && !q.isBlank()) {
      List<Object> p = new ArrayList<>();
      String term = q.trim();
      String lk = "%" + term.toLowerCase() + "%";
      StringBuilder c = new StringBuilder("(master_id = ?");
      p.add(term);
      if (may.name()) {
        c.append(" OR lower(").append(d.nameColumn()).append(") LIKE ?");
        p.add(lk);
      }
      if (may.name() && d.byColumn(d.nameColumn() + "_en") != null) {
        c.append(" OR lower(coalesce(").append(d.nameColumn()).append("_en, '')) LIKE ?");
        p.add(lk);
      }
      String digits = term.replaceAll("[^0-9]", "");
      if (may.phone() && !digits.isEmpty()) {
        c.append(" OR phone_key LIKE ?");
        p.add("%" + (digits.startsWith("0") ? digits.substring(1) : digits));
      }
      out.add(new Part("q", c.append(")").toString(), p));
    }
    if (!source.isEmpty()) {
      out.add(new Part("source", "any_match(source_keys, k -> split_part(k, ':', 1) IN (" + marks(source.size()) + "))",
          List.copyOf(source)));
    }
    if (quality != null && !quality.isBlank()) {
      out.add(new Part("quality", "high".equals(quality) ? "quality_score >= 90" : "mid".equals(quality)
          ? "quality_score >= 80 AND quality_score < 90" : "quality_score < 80", List.of()));
    }
    for (String e : eq) {
      int i = e.indexOf('=');
      String name = e.substring(0, i);
      String col = field(name).column(), value = e.substring(i + 1);
      // an empty value means "no value": the column is NULL or empty (a group of the helicopter view with no value)
      out.add(value.isEmpty()
          ? new Part("eq:" + name, "(" + col + " IS NULL OR CAST(" + col + " AS varchar) = '')", List.of())
          : new Part("eq:" + name, "CAST(" + col + " AS varchar) = ?", List.of(value)));
    }
    for (String l : like) {
      int i = l.indexOf('~');
      String name = i < 0 ? "" : l.substring(0, i);
      String col = "masterId".equals(name) ? "master_id" : "name".equals(name) ? d.nameColumn() : null;
      if ("name".equals(name) && !may.name()) {
        throw ProblemException.badRequest("unknown_filter", "The names of this domain are sensitive: you cannot search by them.");
      }
      if (col == null) {
        throw ProblemException.badRequest("unknown_filter", "like takes masterId~text or name~text.");
      }
      out.add(new Part("like", "lower(coalesce(" + col + ", '')) LIKE ?", List.of("%" + l.substring(i + 1).toLowerCase() + "%")));
    }
    if (!open.isEmpty() && ("openCr".equals(tab) || "unchanged".equals(tab))) {
      out.add(new Part("tab", "master_id " + ("openCr".equals(tab) ? "" : "NOT ") + "IN (" + marks(open.size()) + ")", List.copyOf(open)));
    } else if ("openCr".equals(tab)) {
      out.add(new Part("tab", "1 = 0", List.of()));
    }
    return out;
  }

  private static boolean skippable(String name) {
    return name.equals("source") || name.equals("quality") || name.equals("tab") || name.startsWith("eq:");
  }

  Where where(String skip) {
    StringBuilder w = new StringBuilder();
    List<Object> p = new ArrayList<>();
    for (Part x : parts()) {
      if (x.name().equals(skip)) {
        continue;
      }
      w.append(w.length() == 0 ? " WHERE " : " AND ").append(x.sql());
      p.addAll(x.params());
    }
    return new Where(w.toString(), p);
  }

  /** The filters every card applies go in the read's WHERE; those a card leaves out become its flags. */
  Counts counts(String table) {
    StringBuilder w = new StringBuilder();
    List<Object> p = new ArrayList<>();
    List<Part> flags = new ArrayList<>();
    for (Part x : parts()) {
      if (skippable(x.name())) {
        flags.add(x);
      } else {
        w.append(w.length() == 0 ? " WHERE " : " AND ").append(x.sql());
        p.addAll(x.params());
      }
    }
    Counts c = new Counts(table, w.toString(), p);
    flags.forEach(x -> c.flag(x.name(), x.sql(), x.params().toArray()));
    return c;
  }

  /** The flag names a count applies when it leaves out skip (null: none left out). */
  List<String> applied(Counts c, String skip) {
    return parts().stream().map(Part::name).filter(GoldenListQuery::skippable).filter(n -> !n.equals(skip)).filter(c::has).toList();
  }

  /** A WHERE clause and its parameters. */
  record Where(String sql, List<Object> params) {
  }

  static List<String> clean(List<String> l) {
    return l == null ? List.of() : l.stream().filter(x -> x != null && !x.isBlank()).map(String::trim).toList();
  }

  static String marks(int n) {
    return String.join(", ", java.util.Collections.nCopies(n, "?"));
  }
}
