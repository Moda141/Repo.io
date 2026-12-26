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
 * Golden records of every domain (M3), read from Iceberg through Trino. Columns come from the domain's repoio-spec
 * schema and its repository's published model; sensitivity and masking rules from that model (ADR-0028), else from
 * the schema. Masking (ADR-0022): restricted values are masked for everyone; confidential (and personal) values need
 * the STEWARD or ADMIN role until repository access lands (M5). The console never receives a value it may not show.
 */
@Path("/api/v1/goldenRecords/{domain}")
@Produces(MediaType.APPLICATION_JSON)
public class GoldenRecordResource {
  private static final ObjectMapper M = new ObjectMapper();
  private static final String SYSTEM_COLS = "json_format(CAST(source_keys AS JSON)) AS source_keys, quality_score, "
      + "status, rule_version, model_version, version, CAST(created_at AS varchar) AS created_at, "
      + "CAST(changed_at AS varchar) AS changed_at, merged_into";

  private final Lake store;
  private final io.repoio.modeling.ModelAttributes attributes;

  public GoldenRecordResource(Lake store, io.repoio.modeling.ModelAttributes attributes) {
    this.store = store;
    this.attributes = attributes;
  }

  /**
   * One page of golden records, filtered on the server (the console never holds more than a page). Filters: q (name,
   * English name, master ID or phone), status, source (a source system feeding the record), quality (low under 80%,
   * mid 80-90%, high from 90%), eq (field=value on a field that is not sensitive), like (masterId~text or the name),
   * tab with open (the master IDs with an open change request: openCr keeps them, unchanged leaves them out).
   * facet asks for counts per value of not-sensitive fields; each facet, bySource and byQuality apply the other
   * filters, as a visual filter card does.
   */
  @GET
  public ObjectNode list(@PathParam("domain") String domain, @QueryParam("q") String q,
      @QueryParam("status") String status, @QueryParam("offset") @DefaultValue("0") int offset,
      @QueryParam("limit") @DefaultValue("50") int limit, @QueryParam("source") List<String> source,
      @QueryParam("quality") String quality, @QueryParam("eq") List<String> eq, @QueryParam("like") List<String> like,
      @QueryParam("tab") String tab, @QueryParam("open") List<String> open, @QueryParam("facet") List<String> facet,
      @Context SecurityContext sc) {
    Domains.Domain d = attributes.golden(domain);
    int lim = Math.max(1, Math.min(limit, 500));
    int off = Math.max(0, offset);
    GoldenListQuery query = new GoldenListQuery(d, q, status, clean(source), quality, clean(eq), clean(like), tab, clean(open),
        GoldenListQuery.Searchable.of(d, attributes.published(d.name()), privileged(me(sc))));
    GoldenListQuery.Where all = query.where(null);
    // without filters, the totals and cards come from the stream's summary and the page from the newest records
    // (console-read-path §3), not from reading every record; a page past the newest it lists reads the table
    Summary sum = query.parts().isEmpty() ? summary(d) : null;
    if (sum != null && sum.covers(off, lim)) {
      var rowsF = store.async(json(d), "SELECT " + cols(d, "") + ", " + SYSTEM_COLS + " FROM golden." + d.name()
          + " WHERE changed_at >= CAST(? AS timestamp(6) with time zone) ORDER BY changed_at DESC, master_id OFFSET " + off + " LIMIT " + lim,
          sum.cutoff);
      java.util.function.Consumer<ObjectNode> facets = clean(facet).isEmpty() ? o -> { } : facets(d, query, clean(facet), sum);
      ObjectNode out = M.createObjectNode();
      out.put("domain", d.name());
      out.put("total", sum.total);
      out.put("offset", off);
      out.put("summaryAt", sum.builtAt);
      ArrayNode items = out.putArray("items");
      GoldenStore.get(rowsF).forEach(r -> items.add(record(d, (ObjectNode) r, me(sc))));
      facets.accept(out);
      return out;
    }
    // the page, its total and the filter cards are independent reads: run side by side (performance-baseline, step 3)
    var rowsF = store.async(json(d), "SELECT " + cols(d, "") + ", " + SYSTEM_COLS + " FROM golden." + d.name()
        + all.sql() + " ORDER BY changed_at DESC, master_id OFFSET " + off + " LIMIT " + lim, all.params().toArray());
    var totalF = store.async("SELECT count(*) AS n FROM golden." + d.name() + all.sql(), all.params().toArray());
    java.util.function.Consumer<ObjectNode> facets = clean(facet).isEmpty() ? o -> { } : facets(d, query, clean(facet), null);
    ObjectNode out = M.createObjectNode();
    out.put("domain", d.name());
    ArrayNode total = GoldenStore.get(totalF);
    out.put("total", total.isEmpty() ? 0 : total.get(0).path("n").asLong());
    out.put("offset", off);
    ArrayNode items = out.putArray("items");
    GoldenStore.get(rowsF).forEach(r -> items.add(record(d, (ObjectNode) r, me(sc))));
    facets.accept(out);
    return out;
  }

  /**
   * Starts the filter cards: every card, the tab total and the open count from one read of the golden table (each card
   * leaves out its own filter, as a visual filter card does), and the per-source card from a second (it unnests the
   * record's sources). The returned step waits for them and writes them into the answer.
   */
  private java.util.function.Consumer<ObjectNode> facets(Domains.Domain d, GoldenListQuery query, List<String> facet, Summary sum) {
    Counts c = query.counts("golden." + d.name());
    if (!query.open.isEmpty()) {
      c.flag("isOpen", "master_id IN (" + marks(query.open.size()) + ")", query.open.toArray());
    }
    c.flag("qualityKnown", "quality_score IS NOT NULL");
    List<String> cards = new ArrayList<>();
    for (String name : facet) {
      Domains.Field field = query.fieldOrNull(name);  // a field the model does not have (or a sensitive one) has no card
      if (field != null && !cards.contains(name)) {
        cards.add(name);
        c.card("facet:" + name, field.column(), List.of(), query.applied(c, "eq:" + name), 50);
      }
    }
    if (sum == null) {  // with the summary (no filters), the quality and source cards and the tab total are its counts
      List<String> quality = new ArrayList<>(query.applied(c, "quality"));
      quality.add("qualityKnown");
      c.card("byQuality", "CASE WHEN quality_score >= 90 THEN 'high' WHEN quality_score >= 80 THEN 'mid' ELSE 'low' END",
          List.of(), quality, 3);
      c.count("tabTotal", query.applied(c, "tab"));
    }
    if (!query.open.isEmpty()) {
      List<String> open = new ArrayList<>(query.applied(c, "tab"));
      open.add("isOpen");
      c.count("openCount", open);
    }
    // the attribute cards and the open count still read the table; nothing to read when there are none
    var countsF = sum != null && cards.isEmpty() && query.open.isEmpty() ? null : c.async(store);
    var sourceF = sum != null ? null : sourceCard(d, query);
    return out -> {
      Counts.Answer a = countsF == null ? null : Counts.Answer.of(countsF);
      ObjectNode f = out.putObject("facets");
      for (String name : facet) {
        if (query.fieldOrNull(name) != null && a != null) {
          ObjectNode counts = f.putObject(name);
          a.card("facet:" + name).forEach(counts::put);
        }
      }
      ObjectNode bySource = out.putObject("bySource");
      ObjectNode byQuality = out.putObject("byQuality");
      if (sum != null) {
        sum.source.forEach(bySource::put);
        sum.quality.forEach(byQuality::put);
        out.put("tabTotal", sum.total);
      } else {
        GoldenStore.get(sourceF).forEach(r -> bySource.put(r.path("s").asText(), r.path("n").asLong()));
        a.card("byQuality").forEach(byQuality::put);
        out.put("tabTotal", a.number("tabTotal"));
      }
      out.put("openCount", query.open.isEmpty() || a == null ? 0 : a.number("openCount"));
    };
  }

  private java.util.concurrent.CompletableFuture<ArrayNode> sourceCard(Domains.Domain d, GoldenListQuery query) {
    GoldenListQuery.Where ws = query.where("source");
    return store.async("SELECT split_part(k, ':', 1) AS s, count(DISTINCT master_id) AS n FROM golden." + d.name()
        + " CROSS JOIN UNNEST(source_keys) AS u(k)" + ws.sql() + " GROUP BY 1", ws.params().toArray());
  }

  /** The stream's summary of the domain (console-read-path §3), or null when it is not built yet or not readable. */
  private Summary summary(Domains.Domain d) {
    try {
      return Summary.of(store.query("SELECT kind, k, n, v, CAST(at AS varchar) AS at, CAST(built_at AS varchar) AS built "
          + "FROM golden." + d.name() + "_summary"));
    } catch (RuntimeException e) {
      return null;  // an older stream without the summary: the tables are read as before
    }
  }

  @GET
  @Path("/stats")
  public ObjectNode stats(@PathParam("domain") String domain) {
    Domains.Domain d = attributes.golden(domain);
    String n = d.name();
    ObjectNode out = M.createObjectNode();
    Summary sum = summary(d);
    if (sum != null) {  // the stream's summary (console-read-path §3), not four reads of whole tables
      out.put("domain", n);
      out.put("total", sum.total);
      out.put("active", sum.status("Active"));
      out.put("deactivated", sum.status("Deactivated"));
      out.put("absent", sum.status("Absent"));
      if (sum.avgQuality == null) {
        out.putNull("avgQuality");
      } else {
        out.put("avgQuality", sum.avgQuality);
      }
      out.put("lastChange", sum.lastChange);
      out.put("openPairs", sum.openPairs);
      out.put("matchedPairs", sum.pairs);
      out.put("quarantined", sum.quarantined);
      out.put("rawRecords", sum.raw);
      out.put("summaryAt", sum.builtAt);
      return out;
    }
    var gF = store.async("SELECT count(*) AS total, count_if(status = 'Active') AS active, "
        + "count_if(status = 'Deactivated') AS deactivated, count_if(status = 'Absent') AS absent, avg(quality_score) AS avg_quality, "
        + "CAST(max(changed_at) AS varchar) AS last_change FROM golden." + n);
    var pairsF = store.async("SELECT count_if(status = 'open') AS open_pairs, count(*) AS pairs FROM matched." + n + "_pairs");
    var qF = store.async("SELECT count_if(status = 'open') AS quarantined FROM quarantine." + n);
    var rawF = store.async("SELECT count(*) AS raw FROM raw." + n);
    ArrayNode g = GoldenStore.get(gF);
    ArrayNode pairs = GoldenStore.get(pairsF);
    ArrayNode q = GoldenStore.get(qF);
    ArrayNode raw = GoldenStore.get(rawF);
    JsonNode a = g.isEmpty() ? M.createObjectNode() : g.get(0);
    out.put("domain", n);
    out.put("total", a.path("total").asLong(0));
    out.put("active", a.path("active").asLong(0));
    out.put("deactivated", a.path("deactivated").asLong(0));
    out.put("absent", a.path("absent").asLong(0));  // left out of a replace upload (openspec/changes/upload-replace)
    out.set("avgQuality", a.path("avg_quality").isMissingNode() ? M.nullNode() : a.path("avg_quality"));
    out.set("lastChange", a.path("last_change").isMissingNode() ? M.nullNode() : a.path("last_change"));
    out.put("openPairs", pairs.isEmpty() ? 0 : pairs.get(0).path("open_pairs").asLong(0));
    out.put("matchedPairs", pairs.isEmpty() ? 0 : pairs.get(0).path("pairs").asLong(0));
    out.put("quarantined", q.isEmpty() ? 0 : q.get(0).path("quarantined").asLong(0));
    out.put("rawRecords", raw.isEmpty() ? 0 : raw.get(0).path("raw").asLong(0));
    return out;
  }

  @GET
  @Path("/{masterId}")
  public ObjectNode get(@PathParam("domain") String domain, @PathParam("masterId") String masterId,
      @Context SecurityContext sc) {
    Domains.Domain d = attributes.golden(domain);
    if (!d.masterId().matcher(masterId).matches()) {
      throw ProblemException.badRequest("master_id_format", "A " + d.name() + " masterId looks like " + d.example() + ".");
    }
    // the record, its sources and its changes are independent reads: side by side (console-read-path)
    var rowsF = store.async(json(d), "SELECT " + cols(d, "") + ", " + SYSTEM_COLS + " FROM golden." + d.name()
        + " WHERE master_id = ?", masterId);
    var sourcesF = store.async(json(d), "SELECT s.source_key, s.source_system, s.source_id, CAST(s.received_at AS varchar) AS received_at, "
            + cols(d, "s.").replace("s.master_id, ", "") + ", s.quality_score, "
            + "json_format(CAST(s.dq_failures AS JSON)) AS dq_failures, x.method, CAST(x.linked_at AS varchar) AS linked_at "
            + "FROM golden." + d.name() + "_xref x JOIN staged." + d.name() + " s ON s.source_key = x.source_key "
            + "WHERE x.master_id = ? ORDER BY s.received_at DESC", masterId);
    var changesF = store.async("SELECT change_id, field, old_value, new_value, source_key, rule_version, "
            + "CAST(changed_at AS varchar) AS changed_at FROM golden." + d.name() + "_change_log WHERE master_id = ? "
            + "ORDER BY changed_at DESC LIMIT 500", masterId);
    ArrayNode rows = GoldenStore.get(rowsF);
    if (rows.isEmpty()) {
      throw ProblemException.notFound("No such golden record.");
    }
    UserPrincipal me = me(sc);
    ObjectNode out = M.createObjectNode();
    out.set("record", record(d, (ObjectNode) rows.get(0), me));
    ArrayNode sources = out.putArray("sources");
    GoldenStore.get(sourcesF).forEach(r -> sources.add(record(d, (ObjectNode) r, me)));
    ArrayNode changes = out.putArray("changes");
    GoldenStore.get(changesF).forEach(r -> changes.add(maskChange(d, camel((ObjectNode) r), me)));
    return out;
  }

  private static String cols(Domains.Domain d, String alias) {
    StringBuilder b = new StringBuilder(alias + "master_id");
    for (Domains.Field f : d.fields()) {
      b.append(", ");
      if (f.array()) {
        b.append("json_format(CAST(").append(alias).append(f.column()).append(" AS JSON)) AS ").append(f.column());
      } else {
        b.append(alias).append(f.column());
      }
    }
    return b.toString();
  }

  private static Set<String> json(Domains.Domain d) {
    Set<String> s = d.fields().stream().filter(Domains.Field::array).map(Domains.Field::column)
        .collect(Collectors.toCollection(HashSet::new));
    s.add("source_keys");
    s.add("dq_failures");
    return s;
  }

  private static boolean privileged(UserPrincipal me) {
    return me.has(io.repoio.auth.Role.STEWARD) || me.has(io.repoio.auth.Role.ADMIN);
  }

  private static UserPrincipal me(SecurityContext sc) {
    return (UserPrincipal) sc.getUserPrincipal();
  }

  private static List<String> clean(List<String> l) {
    return GoldenListQuery.clean(l);
  }

  private static String marks(int n) {
    return GoldenListQuery.marks(n);
  }

  // masking lives in GoldenMasking (CLAUDE.md rule 18); these keep its earlier callers and tests working
  static ObjectNode record(Domains.Domain d, ObjectNode row, UserPrincipal me) {
    return GoldenMasking.record(d, row, me);
  }

  static JsonNode mask(JsonNode v, String classification, boolean privileged) {
    return GoldenMasking.mask(v, classification, privileged);
  }

  static JsonNode mask(JsonNode v, String classification, String rule, boolean privileged) {
    return GoldenMasking.mask(v, classification, rule, privileged);
  }

  public static String maskText(String s, String rule) {
    return GoldenMasking.maskText(s, rule);
  }

  private static ObjectNode camel(ObjectNode row) {
    return GoldenMasking.camel(row);
  }

  private static ObjectNode maskChange(Domains.Domain d, ObjectNode change, UserPrincipal me) {
    return GoldenMasking.maskChange(d, change, me);
  }
}
