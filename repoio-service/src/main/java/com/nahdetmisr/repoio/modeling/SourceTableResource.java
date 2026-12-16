package com.nahdetmisr.repoio.modeling;

import static com.nahdetmisr.repoio.modeling.ModelingSupport.M;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.repositories.Repository;
import com.nahdetmisr.repoio.repositories.RepositoryStore;
import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.io.IOException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/**
 * A domain's suggested attributes, the source fields ingest has seen and the source tables as ingest stored them, with
 * a profile of each column (split from ModelingResource, CLAUDE.md rule 18). Stewards and admins; the attributes to
 * every signed-in user. Nothing here touches records.
 */
@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class SourceTableResource {
  public record SourceField(String sourceSystem, String field, String sample, OffsetDateTime seenAt) {}

  /** A source's table as ingest stored it (raw.&lt;domain&gt;), to check a migration: counts, fields and how full each is. */
  public record SourceTable(String domain, String sourceSystem, String rawTable, Long records, Long rows, Long batches,
      Long rowsRead, Long rowsRejected, OffsetDateTime lastReceived, int profiled, List<SourceColumn> columns,
      List<Map<String, Object>> sample) {}

  /** filled: share of the profiled records with a value; mappedTo: "repository.attribute" of deployed flows. */
  public record SourceColumn(String field, String sample, Double filled, List<String> mappedTo, String sensitivity) {}

  /** An attribute list as the names and types matching reads (a SQL function applied to a jsonb array). */
  private static final String TYPED = "repoio_typed_attributes";

  private static final int PROFILE = 1000;
  private static final int SAMPLE = 25;

  private final Jdbi jdbi;
  private final Catalogue catalogue;
  private final com.nahdetmisr.repoio.golden.Lake lake;

  public SourceTableResource(Jdbi jdbi, Catalogue catalogue, com.nahdetmisr.repoio.golden.Lake lake) {
    this.jdbi = jdbi;
    this.catalogue = catalogue;
    this.lake = lake;
  }

  // ------------------------------------------------------------------ catalogue and source fields
  @GET
  @Path("/domains/{domain}/attributes")
  @PermitAll
  public Catalogue.Domain attributes(@PathParam("domain") String domain) {
    return domain(domain);
  }

  @GET
  @Path("/domains/{domain}/source-fields")
  public List<SourceField> sourceFields(@PathParam("domain") String domain, @QueryParam("source") String source) {
    domain(domain);
    return jdbi.withHandle(h -> h.createQuery("SELECT source_system, field, sample, seen_at FROM source_field WHERE domain = :d "
        + "AND (CAST(:s AS text) IS NULL OR source_system = CAST(:s AS text)) ORDER BY source_system, field")
        .bind("d", domain).bind("s", source == null || source.isBlank() ? null : source)
        .map((rs, ctx) -> new SourceField(rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class)))
        .list());
  }

  /**
   * The source tables of a domain: one per source system that sent records, with the raw table's counts (records = source
   * keys, rows = every version kept), the ingest runs' counts, and a profile of the latest records (how full each field
   * is, a sample). Values of fields mapped to a restricted attribute are masked by its rule; stewards and admins only.
   */
  @GET
  @Path("/domains/{domain}/source-tables")
  public List<SourceTable> sourceTables(@PathParam("domain") String domain, @QueryParam("system") String only,
      @QueryParam("profile") @DefaultValue("false") boolean profile) {
    domain(domain);
    // the raw table's counts: for the catalog, from the stream's summary of the domain when it has one (console-read-path);
    // for a table's own page (profile) and without a summary, read from the raw table, in Trino while the control-plane
    // reads below run (performance-baseline)
    String rawCounts = "SELECT source_system, count(DISTINCT source_key) AS records, count(*) AS row_count, "
        + "CAST(max(received_at) AS varchar) AS last_received FROM raw." + domain + " GROUP BY source_system";
    var countsF = !lake.configured() ? null : profile ? lake.async(rawCounts) : lake.async("SELECT k AS source_system, n AS records, CAST(v AS bigint) AS row_count, "
        + "CAST(at AS varchar) AS last_received, kind FROM golden." + domain + "_summary WHERE kind IN ('rawSource', 'total')")
        .handle((rows, err) -> err != null || rows.isEmpty() ? null : rows)
        .thenCompose(rows -> {
          if (rows != null) {
            ArrayNode raw = M.createArrayNode();
            rows.forEach(r -> {
              if ("rawSource".equals(r.path("kind").asText())) {
                raw.add(r);
              }
            });
            return java.util.concurrent.CompletableFuture.completedFuture(raw);
          }
          return lake.async(rawCounts);
        });
    Map<String, List<SourceField>> fields = new java.util.TreeMap<>();
    sourceFields(domain, null).forEach(f -> fields.computeIfAbsent(f.sourceSystem(), k -> new ArrayList<>()).add(f));
    // deployed mappings: source field → repository.attribute, and the sensitivity of that attribute
    Map<String, Map<String, List<String>>> mapped = new LinkedHashMap<>();
    Map<String, Map<String, Catalogue.AttributeDef>> sens = new LinkedHashMap<>();
    Map<String, long[]> runs = new LinkedHashMap<>();
    jdbi.useHandle(h -> {
      h.createQuery("SELECT f.source_system, f.mapping::text, r.name, m.attributes::text FROM sync_flow f JOIN repository r ON r.id = f.repository_id "
          + "LEFT JOIN data_model m ON m.id = r.model_id WHERE f.domain = :d AND f.status = 'deployed'").bind("d", domain)
          .map((rs, ctx) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4)}).list().forEach(x -> {
            Map<String, Catalogue.AttributeDef> defs = new LinkedHashMap<>();
            if (x[3] != null) {
              catalogue.defs(domain, Catalogue.parse(x[3])).forEach(a -> defs.put(a.name(), a));
            }
            json(x[1]).forEach((attr, field) -> {
              mapped.computeIfAbsent(x[0], k -> new LinkedHashMap<>()).computeIfAbsent(field, k -> new ArrayList<>()).add(x[2] + "." + attr);
              if (defs.containsKey(attr)) {
                sens.computeIfAbsent(x[0], k -> new LinkedHashMap<>()).merge(field, defs.get(attr),
                    (a, b) -> Catalogue.LEVELS.indexOf(a.sensitivity()) >= Catalogue.LEVELS.indexOf(b.sensitivity()) ? a : b);
              }
            });
          });
      h.createQuery("SELECT source_system, count(*), coalesce(sum(total_rows), 0), coalesce(sum(rejected_rows), 0) FROM ingest_batch "
          + "WHERE domain = :d GROUP BY source_system").bind("d", domain)
          .map((rs, ctx) -> Map.entry(rs.getString(1), new long[] {rs.getLong(2), rs.getLong(3), rs.getLong(4)})).list()
          .forEach(e -> runs.put(e.getKey(), e.getValue()));
    });
    Set<String> systems = new java.util.TreeSet<>(fields.keySet());
    systems.addAll(runs.keySet());
    Map<String, JsonNode> counts = new LinkedHashMap<>();
    if (countsF != null) {
      try {
        com.nahdetmisr.repoio.golden.GoldenStore.get(countsF).forEach(r -> counts.put(r.path("source_system").asText(), r));
      } catch (RuntimeException e) {
        // no raw table yet: nothing has been ingested for this domain
      }
    }
    systems.addAll(counts.keySet());
    if (only != null && !only.isBlank()) {
      systems.retainAll(Set.of(only));
    }
    // the latest records of every source system, profiled below: one read each, side by side; only when asked (the
    // table page), since ordering the raw table by time reads all of it (console-read-path)
    Map<String, java.util.concurrent.CompletableFuture<ArrayNode>> latest = new LinkedHashMap<>();
    if (profile) {
      counts.keySet().stream().filter(systems::contains).forEach(sys -> latest.put(sys, lake.async("SELECT source_key, record FROM raw."
          + domain + " WHERE source_system = ? ORDER BY received_at DESC LIMIT " + PROFILE, sys)));
    }
    List<SourceTable> out = new ArrayList<>();
    for (String sys : systems) {
      JsonNode c = counts.get(sys);
      long[] run = runs.getOrDefault(sys, new long[] {0, 0, 0});
      Map<String, Catalogue.AttributeDef> masks = sens.getOrDefault(sys, Map.of());
      // profile the latest records: how full each field is, and a sample
      List<Map<String, Object>> sample = new ArrayList<>();
      Map<String, Integer> filled = new LinkedHashMap<>();
      int profiled = 0;
      if (c != null && latest.containsKey(sys)) {
        try {
          for (JsonNode r : com.nahdetmisr.repoio.golden.GoldenStore.get(latest.get(sys))) {
            JsonNode rec = r.path("record").isTextual() ? M.readTree(r.path("record").asText()) : r.path("record");
            profiled++;
            rec.fields().forEachRemaining(e -> {
              if (!e.getValue().isNull() && !e.getValue().asText("").isBlank()) {
                filled.merge(e.getKey(), 1, Integer::sum);
              }
            });
            if (sample.size() < SAMPLE) {
              Map<String, Object> row = new LinkedHashMap<>();
              rec.fields().forEachRemaining(e -> {
                Catalogue.AttributeDef a = masks.get(e.getKey());
                String v = e.getValue().isValueNode() ? e.getValue().asText() : e.getValue().toString();
                row.put(e.getKey(), a != null && "restricted".equals(a.sensitivity())
                    ? com.nahdetmisr.repoio.golden.GoldenMasking.maskText(v, a.mask()) : v);
              });
              sample.add(row);
            }
          }
        } catch (IOException | RuntimeException e) {
          // the profile is a convenience: counts and fields still answer
        }
      }
      final int n = profiled;
      List<SourceColumn> cols = new ArrayList<>();
      Set<String> names = new java.util.LinkedHashSet<>();
      fields.getOrDefault(sys, List.of()).forEach(f -> names.add(f.field()));
      names.addAll(filled.keySet());
      Map<String, String> samples = new LinkedHashMap<>();
      fields.getOrDefault(sys, List.of()).forEach(f -> samples.put(f.field(), f.sample()));
      for (String f : names) {
        Catalogue.AttributeDef a = masks.get(f);
        String s = samples.get(f);
        if (s != null && a != null && "restricted".equals(a.sensitivity())) {
          s = com.nahdetmisr.repoio.golden.GoldenMasking.maskText(s, a.mask());
        }
        cols.add(new SourceColumn(f, s, n == 0 ? null : Math.round(1000.0 * filled.getOrDefault(f, 0) / n) / 10.0,
            mapped.getOrDefault(sys, Map.of()).getOrDefault(f, List.of()), a == null ? "none" : a.sensitivity()));
      }
      out.add(new SourceTable(domain, sys, "raw." + domain, c == null ? null : c.path("records").asLong(),
          c == null ? null : c.path("row_count").asLong(), run[0], run[1], run[2],
          c == null ? null : utc(c.path("last_received").asText(null)),
          n, cols, sample));
    }
    return out;
  }

  /** A lake timestamp (UTC, no zone: "2026-12-01 02:56:13.123") as an offset time; null when absent or unreadable. */
  private static OffsetDateTime utc(String t) {
    if (t == null || t.isBlank()) {
      return null;
    }
    try {
      // Trino writes a zoned timestamp with its zone ("... UTC"), the lake's are all UTC
      return java.time.LocalDateTime.parse(t.trim().replaceAll(" UTC$", "").replace(' ', 'T').replaceAll("\\.\\d+$", ""))
          .atOffset(java.time.ZoneOffset.UTC);
    } catch (java.time.format.DateTimeParseException e) {
      return null;
    }
  }

  private static Map<String, String> json(String s) {
    try {
      return s == null ? Map.of() : M.readValue(s, new com.fasterxml.jackson.core.type.TypeReference<Map<String, String>>() {});
    } catch (IOException e) {
      return Map.of();
    }
  }


  private Catalogue.Domain domain(String name) {
    return ModelingSupport.domain(catalogue, name);
  }
}
