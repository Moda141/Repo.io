package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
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
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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
      String createdBy, OffsetDateTime createdAt, OffsetDateTime updatedAt, String publishedBy, OffsetDateTime publishedAt) {}

  public record ModelInput(UUID repositoryId, String name, String nameAr, String description,
      List<Catalogue.AttributeDef> attributes, List<String> required, List<String> comparisons, Double autoMerge,
      Double review, List<String> sourcePriority) {}

  public record Flow(UUID id, UUID repositoryId, String domain, String name, String sourceSystem, String keyField,
      Map<String, String> mapping, String status, int version, String createdBy, OffsetDateTime updatedAt,
      OffsetDateTime deployedAt) {}

  public record FlowInput(UUID repositoryId, String name, String sourceSystem, String keyField, Map<String, String> mapping) {}

  public record SourceField(String sourceSystem, String field, String sample, OffsetDateTime seenAt) {}

  private final Jdbi jdbi;
  private final RepositoryStore repositories;
  private final Catalogue catalogue;

  public ModelingResource(Jdbi jdbi, RepositoryStore repositories, Catalogue catalogue) {
    this.jdbi = jdbi;
    this.repositories = repositories;
    this.catalogue = catalogue;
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
          + "comparisons, auto_merge, review, source_priority, created_by) VALUES (:id, :r, :d, :n, :na, :desc, :v, 'draft', "
          + "CAST(:a AS jsonb), CAST(:req AS jsonb), CAST(:c AS jsonb), :am, :rv, CAST(:sp AS jsonb), :who)")
          .bind("id", id).bind("r", repo.id()).bind("d", repo.domain()).bind("n", name).bind("na", blank(in.nameAr()))
          .bind("desc", blank(in.description())).bind("v", version).bind("a", json(attrs)).bind("req", json(names(in.required())))
          .bind("c", json(list(in.comparisons())))
          .bind("am", in.autoMerge() == null ? 0.95 : in.autoMerge()).bind("rv", in.review() == null ? 0.80 : in.review())
          .bind("sp", json(list(in.sourcePriority()))).bind("who", who).execute();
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
          + "source_priority = CAST(:sp AS jsonb), updated_at = now() WHERE id = :id")
          .bind("id", id).bind("n", in.name() == null ? m.name() : text(in.name(), "Name the model."))
          .bind("na", in.nameAr() == null ? m.nameAr() : blank(in.nameAr()))
          .bind("desc", in.description() == null ? m.description() : blank(in.description())).bind("a", json(attrs))
          .bind("req", json(in.required() == null ? m.required() : names(in.required())))
          .bind("c", json(in.comparisons() == null ? m.comparisons() : in.comparisons()))
          .bind("am", in.autoMerge() == null ? m.autoMerge() : in.autoMerge())
          .bind("rv", in.review() == null ? m.review() : in.review())
          .bind("sp", json(in.sourcePriority() == null ? m.sourcePriority() : in.sourcePriority())).execute();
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
      List<String> problems = catalogue.validate(m.domain(), m.attributes(), m.required(), m.comparisons(), m.autoMerge(), m.review());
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
    UUID id = UUID.randomUUID();
    String who = sc.getUserPrincipal().getName();
    String name = in.name() == null || in.name().isBlank() ? source + " → " + repo.name() : in.name().trim();
    jdbi.useTransaction(h -> {
      if (h.createQuery("SELECT count(*) FROM sync_flow WHERE repository_id = :r AND source_system = :s").bind("r", repo.id())
          .bind("s", source).mapTo(Integer.class).one() > 0) {
        throw ProblemException.conflict("flow_exists", "A flow from " + source + " into " + repo.name() + " exists: edit it.");
      }
      h.createUpdate("INSERT INTO sync_flow (id, repository_id, domain, name, source_system, key_field, mapping, status, created_by) "
          + "VALUES (:id, :r, :d, :n, :s, :k, CAST(:m AS jsonb), 'draft', :who)")
          .bind("id", id).bind("r", repo.id()).bind("d", repo.domain()).bind("n", name).bind("s", source)
          .bind("k", blank(in.keyField())).bind("m", json(mapping)).bind("who", who).execute();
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
      h.createUpdate("UPDATE sync_flow SET name = :n, key_field = :k, mapping = CAST(:m AS jsonb), status = 'draft', "
          + "version = version + 1, updated_at = now() WHERE id = :id")
          .bind("id", id).bind("n", in.name() == null || in.name().isBlank() ? f.name() : in.name().trim())
          .bind("k", in.keyField() == null ? f.keyField() : blank(in.keyField())).bind("m", json(mapping)).execute();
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
      audit(h, who, "flow", f.name(), "deploy", f.mapping().size() + " fields mapped");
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
        rs.getString("published_by"), rs.getObject("published_at", OffsetDateTime.class));
  }

  private static Flow flow(ResultSet rs) throws SQLException {
    Map<String, String> mapping;
    try {
      mapping = M.readValue(rs.getString("mapping"), new TypeReference<LinkedHashMap<String, String>>() {});
    } catch (JsonProcessingException e) {
      throw new SQLException(e);
    }
    return new Flow(rs.getObject("id", UUID.class), rs.getObject("repository_id", UUID.class), rs.getString("domain"),
        rs.getString("name"), rs.getString("source_system"), rs.getString("key_field"), mapping, rs.getString("status"),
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
