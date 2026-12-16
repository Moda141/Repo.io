package com.nahdetmisr.repoio.modeling;

import static com.nahdetmisr.repoio.modeling.ModelingSupport.M;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.audit;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.blank;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.json;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.list;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.lowered;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.matchRules;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.names;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.sensitivity;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.strings;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.text;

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
 * Models: draft → published, assigned to their repository, with the attributes and sensitivity their owners define
 * (ADR-0028) and their match rules; and what a model's match rules would do on the staged records (split from
 * ModelingResource, CLAUDE.md rule 18). Stewards and admins; the mastering job reads published models. Nothing here
 * touches records.
 */
@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class ModelResource {
  /** A model; availableComparisons are the ones its attributes allow (repoio_stream.model.comparisons_for). */
  public record Model(UUID id, UUID repositoryId, String domain, String name, String nameAr, String description,
      int version, String status, List<Catalogue.AttributeDef> attributes, List<String> required, List<String> comparisons,
      List<Catalogue.Comparison> availableComparisons, double autoMerge, double review, List<String> sourcePriority,
      String createdBy, OffsetDateTime createdAt, OffsetDateTime updatedAt, String publishedBy, OffsetDateTime publishedAt,
      MatchRules match) {}

  public record ModelInput(UUID repositoryId, String name, String nameAr, String description,
      List<Catalogue.AttributeDef> attributes, List<String> required, List<String> comparisons, Double autoMerge,
      Double review, List<String> sourcePriority, MatchRules match) {}

  /** An attribute list as the names and types matching reads (a SQL function applied to a jsonb array). */
  private static final String TYPED = "repoio_typed_attributes";

  private final Jdbi jdbi;
  private final RepositoryStore repositories;
  private final Catalogue catalogue;
  private final com.nahdetmisr.repoio.golden.Lake lake;

  public ModelResource(Jdbi jdbi, RepositoryStore repositories, Catalogue catalogue, com.nahdetmisr.repoio.golden.Lake lake) {
    this.jdbi = jdbi;
    this.repositories = repositories;
    this.catalogue = catalogue;
    this.lake = lake;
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

  private Catalogue.Domain domain(String name) {
    return ModelingSupport.domain(catalogue, name);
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


  private Model findModel(Handle h, UUID id) {
    return h.createQuery("SELECT * FROM data_model WHERE id = :id").bind("id", id).map((rs, ctx) -> model(rs)).findOne()
        .orElseThrow(() -> ProblemException.notFound("No such model."));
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

}
