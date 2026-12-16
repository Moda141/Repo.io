package com.nahdetmisr.repoio.modeling;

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
 * The user's side of mastering (openspec/changes/model-driven-mastering, openspec/changes/repository-attributes): the
 * suggested attributes of a domain, the source fields ingest has seen, models (draft → published, assigned to their
 * repository) with the attributes and sensitivity their owners define (ADR-0028), and Data sync flows (source field →
 * attribute mapping, draft → deployed). Only the people who create repositories (stewards and admins until repository
 * access lands in M5) change them. The mastering job reads published models and deployed flows from these tables;
 * nothing here touches records.
 */
@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class ModelingResource {
  private static final ObjectMapper M = new ObjectMapper();
  private static final Pattern SOURCE = Pattern.compile("^[a-z0-9][a-z0-9_-]{0,39}$");

  /** A model; availableComparisons are the ones its attributes allow (repoio_stream.model.comparisons_for). */
  public record Model(UUID id, UUID repositoryId, String domain, String name, String nameAr, String description,
      int version, String status, List<Catalogue.AttributeDef> attributes, List<String> required, List<String> comparisons,
      List<Catalogue.Comparison> availableComparisons, double autoMerge, double review, List<String> sourcePriority,
      String createdBy, OffsetDateTime createdAt, OffsetDateTime updatedAt, String publishedBy, OffsetDateTime publishedAt,
      MatchRules match) {}

  public record ModelInput(UUID repositoryId, String name, String nameAr, String description,
      List<Catalogue.AttributeDef> attributes, List<String> required, List<String> comparisons, Double autoMerge,
      Double review, List<String> sourcePriority, MatchRules match) {}

  public record Flow(UUID id, UUID repositoryId, String domain, String name, String sourceSystem, String keyField,
      Map<String, String> mapping, List<FlowFilter> filters, String status, int version, String createdBy,
      OffsetDateTime updatedAt, OffsetDateTime deployedAt) {}

  /** One condition on a source field; a flow keeps the records every condition holds for (p1-trial). */
  public record FlowFilter(String col, String op, String val, String val2) {}

  public record FlowInput(UUID repositoryId, String name, String sourceSystem, String keyField, Map<String, String> mapping,
      List<FlowFilter> filters) {}

  private static final java.util.Set<String> FILTER_OPS = java.util.Set.of("eq", "ne", "in", "notIn", "between");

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
  private final RepositoryStore repositories;
  private final Catalogue catalogue;
  private final com.nahdetmisr.repoio.golden.GoldenStore lake;

  public ModelingResource(Jdbi jdbi, RepositoryStore repositories, Catalogue catalogue, com.nahdetmisr.repoio.golden.GoldenStore lake) {
    this.jdbi = jdbi;
    this.repositories = repositories;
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
                    ? com.nahdetmisr.repoio.golden.GoldenRecordResource.maskText(v, a.mask()) : v);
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
          s = com.nahdetmisr.repoio.golden.GoldenRecordResource.maskText(s, a.mask());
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

  // ------------------------------------------------------------------ models
  @GET
  @Path("/models")
  public List<Model> models(@QueryParam("repository") UUID repository, @QueryParam("domain") String domain) {
    return jdbi.withHandle(h -> h.createQuery("SELECT * FROM data_model WHERE (CAST(:r AS uuid) IS NULL OR repository_id = CAST(:r AS uuid)) "
        + "AND (CAST(:d AS text) IS NULL OR domain = CAST(:d AS text)) ORDER BY domain, name, version DESC")
        .bind("r", repository).bind("d", domain).map((rs, ctx) -> model(rs)).list());
  }

  @GET
  @Path("/models/{id}")
  public Model model(@PathParam("id") UUID id) {
    return jdbi.withHandle(h -> findModel(h, id));
  }

  @POST
  @Path("/models")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response createModel(ModelInput in, @Context SecurityContext sc) {
    if (in == null || in.repositoryId() == null) {
      throw ProblemException.badRequest("repository_required", "Pick the repository the model is for.");
    }
    Repository repo = repositories.byId(in.repositoryId()).orElseThrow(() -> ProblemException.badRequest("unknown_repository", "No such repository."));
    String name = text(in.name(), "Name the model.");
    // A model starts with the attributes its owner adds, none by default (ADR-0028)
    List<Catalogue.AttributeDef> attrs = definitions(repo.domain(), in.attributes());
    UUID id = UUID.randomUUID();
    String who = sc.getUserPrincipal().getName();
    jdbi.useTransaction(h -> {
      if (h.createQuery("SELECT count(*) FROM data_model WHERE repository_id = :r AND status = 'draft'").bind("r", repo.id())
          .mapTo(Integer.class).one() > 0) {
        throw ProblemException.conflict("draft_exists", "The repository already has a draft model: edit it or publish it first.");
      }
      int version = h.createQuery("SELECT coalesce(max(version), 0) + 1 FROM data_model WHERE repository_id = :r").bind("r", repo.id())
          .mapTo(Integer.class).one();
      h.createUpdate("INSERT INTO data_model (id, repository_id, domain, name, name_ar, description, version, status, attributes, required, "
          + "comparisons, auto_merge, review, source_priority, match_rules, created_by) VALUES (:id, :r, :d, :n, :na, :desc, :v, 'draft', "
          + "CAST(:a AS jsonb), CAST(:req AS jsonb), CAST(:c AS jsonb), :am, :rv, CAST(:sp AS jsonb), CAST(:mr AS jsonb), :who)")
          .bind("id", id).bind("r", repo.id()).bind("d", repo.domain()).bind("n", name).bind("na", blank(in.nameAr()))
          .bind("desc", blank(in.description())).bind("v", version).bind("a", json(attrs)).bind("req", json(names(in.required())))
          .bind("c", json(list(in.comparisons())))
          .bind("am", in.autoMerge() == null ? 0.95 : in.autoMerge()).bind("rv", in.review() == null ? 0.80 : in.review())
          .bind("sp", json(list(in.sourcePriority()))).bind("mr", json(in.match() == null ? MatchRules.empty() : in.match()))
          .bind("who", who).execute();
      audit(h, who, "model", repo.name() + " · " + name + " v" + version, "create", attrs.size() + " attributes");
    });
    return Response.status(201).entity(model(id)).build();
  }

  @PUT
  @Path("/models/{id}")
  @Consumes(MediaType.APPLICATION_JSON)
  public Model updateModel(@PathParam("id") UUID id, ModelInput in, @Context SecurityContext sc) {
    String who = sc.getUserPrincipal().getName();
    jdbi.useTransaction(h -> {
      Model m = findModel(h, id);
      if (!m.status().equals("draft")) {
        throw ProblemException.conflict("published", "A published model does not change: create version " + (m.version() + 1) + ".");
      }
      List<Catalogue.AttributeDef> attrs = in.attributes() == null ? m.attributes() : definitions(m.domain(), in.attributes());
      h.createUpdate("UPDATE data_model SET name = :n, name_ar = :na, description = :desc, attributes = CAST(:a AS jsonb), "
          + "required = CAST(:req AS jsonb), comparisons = CAST(:c AS jsonb), auto_merge = :am, review = :rv, "
          + "source_priority = CAST(:sp AS jsonb), match_rules = CAST(:mr AS jsonb), "
          // learned weights belong to the roles and attributes they were trained on (openspec/changes/match-training)
          // (names and types: an edited label or sensitivity keeps them)
          + "match_weights = CASE WHEN match_rules = CAST(:mr AS jsonb) AND " + TYPED + "(attributes) = " + TYPED + "(CAST(:a AS jsonb)) "
          + "THEN match_weights ELSE '{}'::jsonb END, updated_at = now() WHERE id = :id")
          .bind("id", id).bind("n", in.name() == null ? m.name() : text(in.name(), "Name the model."))
          .bind("na", in.nameAr() == null ? m.nameAr() : blank(in.nameAr()))
          .bind("desc", in.description() == null ? m.description() : blank(in.description())).bind("a", json(attrs))
          .bind("req", json(in.required() == null ? m.required() : names(in.required())))
          .bind("c", json(in.comparisons() == null ? m.comparisons() : in.comparisons()))
          .bind("am", in.autoMerge() == null ? m.autoMerge() : in.autoMerge())
          .bind("rv", in.review() == null ? m.review() : in.review())
          .bind("sp", json(in.sourcePriority() == null ? m.sourcePriority() : in.sourcePriority()))
          .bind("mr", json(in.match() == null ? m.match() : in.match())).execute();
      audit(h, who, "model", m.name() + " v" + m.version(), "update", sensitivity(attrs));
    });
    return model(id);
  }

  /** Publishes a draft and assigns it to its repository: the mastering job then merges raw with it. */
  @POST
  @Path("/models/{id}/publish")
  public Model publish(@PathParam("id") UUID id, @Context SecurityContext sc) {
    String who = sc.getUserPrincipal().getName();
    jdbi.useTransaction(h -> {
      Model m = findModel(h, id);
      if (!m.status().equals("draft")) {
        throw ProblemException.conflict("not_draft", "Only a draft is published.");
      }
      List<String> problems = new java.util.ArrayList<>(
          catalogue.validate(m.domain(), m.attributes(), m.required(), m.comparisons(), m.autoMerge(), m.review()));
      problems.addAll(m.match().problems(m.attributes()));
      if (!problems.isEmpty()) {
        throw ProblemException.badRequest("model_incomplete", String.join(" ", problems));
      }
      String other = h.createQuery("SELECT name FROM repository WHERE domain = :d AND model_id IS NOT NULL AND id <> :r LIMIT 1")
          .bind("d", m.domain()).bind("r", m.repositoryId()).mapTo(String.class).findOne().orElse(null);
      if (other != null) {
        throw ProblemException.conflict("domain_has_receiving_repository", "Repository " + other + " already receives the "
            + m.domain() + " domain's records; one receiving repository per domain for now.");
      }
      // Lowering an attribute's sensitivity is recorded with the level it had (openspec/changes/repository-attributes, rule 5)
      List<String> lowered = h.createQuery("SELECT attributes::text FROM data_model WHERE repository_id = :r AND status = 'published'")
          .bind("r", m.repositoryId()).mapTo(String.class).findOne()
          .map(prev -> lowered(catalogue.defs(m.domain(), Catalogue.parse(prev)), m.attributes())).orElse(List.of());
      h.createUpdate("UPDATE data_model SET status = 'retired' WHERE repository_id = :r AND status = 'published'")
          .bind("r", m.repositoryId()).execute();
      h.createUpdate("UPDATE data_model SET status = 'published', published_by = :who, published_at = now(), updated_at = now() WHERE id = :id")
          .bind("who", who).bind("id", id).execute();
      h.createUpdate("UPDATE repository SET model_id = :id, status = 'active' WHERE id = :r").bind("id", id).bind("r", m.repositoryId()).execute();
      audit(h, who, "model", m.name() + " v" + m.version(), "publish", "assigned to its repository; " + sensitivity(m.attributes())
          + (lowered.isEmpty() ? "" : "; sensitivity lowered: " + String.join(", ", lowered)));
    });
    return model(id);
  }

  // ------------------------------------------------------------------ Data sync flows
  /** What the model's match rules would do on the staged records: stopword suggestions and the cost of each blocking key. */
  @GET
  @Path("/models/{id}/match-profile")
  public MatchProfile.Profile matchProfile(@PathParam("id") UUID id, @QueryParam("share") Double share) {
    Model m = model(id);
    double s = share == null ? 0.005 : share;
    if (!(s > 0 && s < 1)) {
      throw ProblemException.badRequest("bad_share", "share is the part of the records a word is held by, between 0 and 1.");
    }
    try {
      return MatchProfile.read(lake, m.domain(), m.attributes(), m.match(), s);
    } catch (RuntimeException e) {
      if (e instanceof ProblemException) {
        throw e;
      }
      throw new ProblemException(409, "no_staged_records", "Nothing is staged for " + m.domain() + " yet: load a source first.");
    }
  }

  @GET
  @Path("/flows")
  public List<Flow> flows(@QueryParam("repository") UUID repository) {
    return jdbi.withHandle(h -> h.createQuery("SELECT * FROM sync_flow WHERE (CAST(:r AS uuid) IS NULL OR repository_id = CAST(:r AS uuid)) "
        + "ORDER BY name").bind("r", repository).map((rs, ctx) -> flow(rs)).list());
  }

  @GET
  @Path("/flows/{id}")
  public Flow flow(@PathParam("id") UUID id) {
    return jdbi.withHandle(h -> findFlow(h, id));
  }

  @POST
  @Path("/flows")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response createFlow(FlowInput in, @Context SecurityContext sc) {
    if (in == null || in.repositoryId() == null) {
      throw ProblemException.badRequest("repository_required", "Pick the target repository.");
    }
    Repository repo = repositories.byId(in.repositoryId()).orElseThrow(() -> ProblemException.badRequest("unknown_repository", "No such repository."));
    String source = in.sourceSystem() == null ? "" : in.sourceSystem().trim();
    if (!SOURCE.matcher(source).matches()) {
      throw ProblemException.badRequest("bad_source", "Pick the source system (for example c4c or excel).");
    }
    Map<String, String> mapping = mapping(in.mapping());
    List<FlowFilter> filters = filters(in.filters());
    UUID id = UUID.randomUUID();
    String who = sc.getUserPrincipal().getName();
    String name = in.name() == null || in.name().isBlank() ? source + " → " + repo.name() : in.name().trim();
    jdbi.useTransaction(h -> {
      if (h.createQuery("SELECT count(*) FROM sync_flow WHERE repository_id = :r AND source_system = :s").bind("r", repo.id())
          .bind("s", source).mapTo(Integer.class).one() > 0) {
        throw ProblemException.conflict("flow_exists", "A flow from " + source + " into " + repo.name() + " exists: edit it.");
      }
      h.createUpdate("INSERT INTO sync_flow (id, repository_id, domain, name, source_system, key_field, mapping, filters, status, created_by) "
          + "VALUES (:id, :r, :d, :n, :s, :k, CAST(:m AS jsonb), CAST(:f AS jsonb), 'draft', :who)")
          .bind("id", id).bind("r", repo.id()).bind("d", repo.domain()).bind("n", name).bind("s", source)
          .bind("k", blank(in.keyField())).bind("m", json(mapping)).bind("f", json(filters)).bind("who", who).execute();
      audit(h, who, "flow", name, "create", null);
    });
    return Response.status(201).entity(flow(id)).build();
  }

  @PUT
  @Path("/flows/{id}")
  @Consumes(MediaType.APPLICATION_JSON)
  public Flow updateFlow(@PathParam("id") UUID id, FlowInput in, @Context SecurityContext sc) {
    String who = sc.getUserPrincipal().getName();
    jdbi.useTransaction(h -> {
      Flow f = findFlow(h, id);
      Map<String, String> mapping = in.mapping() == null ? f.mapping() : mapping(in.mapping());
      // the filters are kept unless the client sends new ones (an older client sends none)
      List<FlowFilter> filters = in.filters() == null ? f.filters() : filters(in.filters());
      h.createUpdate("UPDATE sync_flow SET name = :n, key_field = :k, mapping = CAST(:m AS jsonb), filters = CAST(:f AS jsonb), "
          + "status = 'draft', version = version + 1, updated_at = now() WHERE id = :id")
          .bind("id", id).bind("n", in.name() == null || in.name().isBlank() ? f.name() : in.name().trim())
          .bind("k", in.keyField() == null ? f.keyField() : blank(in.keyField())).bind("m", json(mapping))
          .bind("f", json(filters)).execute();
      audit(h, who, "flow", f.name(), "update", "changes not deployed");
    });
    return flow(id);
  }

  /** Deploys a flow: its source's records in raw are merged with the repository's published model. */
  @POST
  @Path("/flows/{id}/deploy")
  public Flow deploy(@PathParam("id") UUID id, @Context SecurityContext sc) {
    String who = sc.getUserPrincipal().getName();
    jdbi.useTransaction(h -> {
      Flow f = findFlow(h, id);
      // The repository's model (published, or the draft being built) names the attribute every record needs
      String nameAttr = h.createQuery("SELECT attributes::text FROM data_model WHERE repository_id = :r ORDER BY version DESC LIMIT 1")
          .bind("r", f.repositoryId()).mapTo(String.class).findOne()
          .map(a -> Catalogue.nameAttribute(catalogue.defs(f.domain(), Catalogue.parse(a)))).orElse(null);
      if (nameAttr == null) {
        throw ProblemException.badRequest("no_name_attribute", "Add the repository's name attribute (type name) to its model first.");
      }
      if (!f.mapping().containsKey(nameAttr)) {
        throw ProblemException.badRequest("name_not_mapped", "Map a source field to the name attribute (" + nameAttr + ").");
      }
      h.createUpdate("UPDATE sync_flow SET status = 'deployed', deployed_at = now(), updated_at = now() WHERE id = :id").bind("id", id).execute();
      audit(h, who, "flow", f.name(), "deploy", f.mapping().size() + " fields mapped"
          + (f.filters().isEmpty() ? "" : ", " + f.filters().size() + " filters"));
    });
    return flow(id);
  }

  // ------------------------------------------------------------------ helpers
  private Catalogue.Domain domain(String name) {
    Catalogue.Domain d = catalogue.get(name);
    if (d == null) {
      throw ProblemException.notFound("Unknown domain: " + name);
    }
    return d;
  }

  /** The definitions as saved: every field filled, and refused when one is malformed. */
  private List<Catalogue.AttributeDef> definitions(String domain, List<Catalogue.AttributeDef> in) {
    List<Catalogue.AttributeDef> defs = catalogue.defs(domain, in);
    List<String> problems = Catalogue.definitionProblems(defs);
    if (!problems.isEmpty()) {
      throw ProblemException.badRequest("bad_attribute", String.join(" ", problems));
    }
    return defs;
  }

  /** attribute → source field, keyed by technical name (a path from an older client becomes its column) */
  private static Map<String, String> mapping(Map<String, String> in) {
    Map<String, String> out = new LinkedHashMap<>();
    if (in != null) {
      in.forEach((attr, field) -> {
        if (attr != null && field != null && !field.isBlank()) {
          out.put(Catalogue.snake(attr.trim()), field.trim());
        }
      });
    }
    return out;
  }

  /** The filters as saved: a field, a known operator and a value (two for between); at most 20. */
  private static List<FlowFilter> filters(List<FlowFilter> in) {
    List<FlowFilter> out = new java.util.ArrayList<>();
    for (FlowFilter x : in == null ? List.<FlowFilter>of() : in) {
      if (x == null) {
        continue;
      }
      String col = x.col() == null ? "" : x.col().trim(), op = x.op() == null ? "" : x.op().trim();
      String val = x.val() == null ? "" : x.val().trim(), val2 = x.val2() == null ? "" : x.val2().trim();
      if (col.isEmpty() || !FILTER_OPS.contains(op) || val.isEmpty() || "between".equals(op) && val2.isEmpty()) {
        throw ProblemException.badRequest("bad_filter", "Each filter needs a source field, an operator (eq, ne, in, notIn, between) "
            + "and a value; between needs two values.");
      }
      out.add(new FlowFilter(col, op, val, "between".equals(op) ? val2 : null));
    }
    if (out.size() > 20) {
      throw ProblemException.badRequest("bad_filter", "A flow has at most 20 filters.");
    }
    return out;
  }

  private static List<String> names(List<String> l) {
    return list(l).stream().map(n -> Catalogue.snake(n.trim())).toList();
  }

  private static String sensitivity(List<Catalogue.AttributeDef> defs) {
    List<String> s = new ArrayList<>();
    defs.stream().filter(a -> !"none".equals(a.sensitivity())).forEach(a -> s.add(a.name() + "=" + a.sensitivity()));
    return defs.size() + " attributes" + (s.isEmpty() ? "" : " (sensitive: " + String.join(", ", s) + ")");
  }

  private static List<String> lowered(List<Catalogue.AttributeDef> before, List<Catalogue.AttributeDef> after) {
    List<String> out = new ArrayList<>();
    for (Catalogue.AttributeDef a : after) {
      before.stream().filter(b -> b.name().equals(a.name())).findFirst().ifPresent(b -> {
        if (Catalogue.LEVELS.indexOf(a.sensitivity()) < Catalogue.LEVELS.indexOf(b.sensitivity())) {
          out.add(a.name() + " " + b.sensitivity() + " → " + a.sensitivity());
        }
      });
    }
    return out;
  }

  private Model findModel(Handle h, UUID id) {
    return h.createQuery("SELECT * FROM data_model WHERE id = :id").bind("id", id).map((rs, ctx) -> model(rs)).findOne()
        .orElseThrow(() -> ProblemException.notFound("No such model."));
  }

  private Flow findFlow(Handle h, UUID id) {
    return h.createQuery("SELECT * FROM sync_flow WHERE id = :id").bind("id", id).map((rs, ctx) -> flow(rs)).findOne()
        .orElseThrow(() -> ProblemException.notFound("No such flow."));
  }

  private static void audit(Handle h, String actor, String kind, String target, String action, String detail) {
    h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, :k, :t, :x, :d)")
        .bind("a", actor).bind("k", kind).bind("t", target).bind("x", action).bind("d", detail).execute();
  }

  private Model model(ResultSet rs) throws SQLException {
    String domain = rs.getString("domain");
    List<Catalogue.AttributeDef> attrs = catalogue.defs(domain, Catalogue.parse(rs.getString("attributes")));
    return new Model(rs.getObject("id", UUID.class), rs.getObject("repository_id", UUID.class), domain,
        rs.getString("name"), rs.getString("name_ar"), rs.getString("description"), rs.getInt("version"), rs.getString("status"),
        attrs, strings(rs.getString("required")), strings(rs.getString("comparisons")), catalogue.comparisons(domain, attrs),
        rs.getDouble("auto_merge"), rs.getDouble("review"), strings(rs.getString("source_priority")), rs.getString("created_by"),
        rs.getObject("created_at", OffsetDateTime.class), rs.getObject("updated_at", OffsetDateTime.class),
        rs.getString("published_by"), rs.getObject("published_at", OffsetDateTime.class), matchRules(rs.getString("match_rules")));
  }

  private static MatchRules matchRules(String json) throws SQLException {
    if (json == null || json.isBlank()) {
      return MatchRules.empty();
    }
    try {
      return M.readValue(json, MatchRules.class);
    } catch (JsonProcessingException e) {
      throw new SQLException(e);
    }
  }

  private static Flow flow(ResultSet rs) throws SQLException {
    Map<String, String> mapping;
    List<FlowFilter> filters;
    try {
      mapping = M.readValue(rs.getString("mapping"), new TypeReference<LinkedHashMap<String, String>>() {});
      String f = rs.getString("filters");
      filters = f == null ? List.of() : M.readValue(f, new TypeReference<List<FlowFilter>>() {});
    } catch (JsonProcessingException e) {
      throw new SQLException(e);
    }
    return new Flow(rs.getObject("id", UUID.class), rs.getObject("repository_id", UUID.class), rs.getString("domain"),
        rs.getString("name"), rs.getString("source_system"), rs.getString("key_field"), mapping, filters, rs.getString("status"),
        rs.getInt("version"), rs.getString("created_by"), rs.getObject("updated_at", OffsetDateTime.class),
        rs.getObject("deployed_at", OffsetDateTime.class));
  }

  private static List<String> strings(String json) throws SQLException {
    try {
      return M.readValue(json, new TypeReference<List<String>>() {});
    } catch (JsonProcessingException e) {
      throw new SQLException(e);
    }
  }

  private static String json(Object o) {
    try {
      return M.writeValueAsString(o);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  private static List<String> list(List<String> l) {
    return l == null ? List.of() : l;
  }

  private static String text(String s, String problem) {
    if (s == null || s.isBlank()) {
      throw ProblemException.badRequest("name_required", problem);
    }
    return s.trim();
  }

  private static String blank(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
