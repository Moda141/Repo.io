package com.nahdetmisr.repoio.modeling;

import static com.nahdetmisr.repoio.modeling.ModelingSupport.M;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.audit;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.blank;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.json;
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
 * Data sync flows: a source's field → attribute mapping and filters into a repository, draft → deployed (split from
 * ModelingResource, CLAUDE.md rule 18). Stewards and admins; the mastering job reads deployed flows. Nothing here
 * touches records.
 */
@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class FlowResource {
  private static final Pattern SOURCE = Pattern.compile("^[a-z0-9][a-z0-9_-]{0,39}$");

  public record Flow(UUID id, UUID repositoryId, String domain, String name, String sourceSystem, String keyField,
      Map<String, String> mapping, List<FlowFilter> filters, String status, int version, String createdBy,
      OffsetDateTime updatedAt, OffsetDateTime deployedAt) {}

  /** One condition on a source field; a flow keeps the records every condition holds for (p1-trial). */
  public record FlowFilter(String col, String op, String val, String val2) {}

  public record FlowInput(UUID repositoryId, String name, String sourceSystem, String keyField, Map<String, String> mapping,
      List<FlowFilter> filters) {}

  private static final java.util.Set<String> FILTER_OPS = java.util.Set.of("eq", "ne", "in", "notIn", "between");

  private final Jdbi jdbi;
  private final RepositoryStore repositories;
  private final Catalogue catalogue;

  public FlowResource(Jdbi jdbi, RepositoryStore repositories, Catalogue catalogue) {
    this.jdbi = jdbi;
    this.repositories = repositories;
    this.catalogue = catalogue;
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

  private Catalogue.Domain domain(String name) {
    return ModelingSupport.domain(catalogue, name);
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

  private Flow findFlow(Handle h, UUID id) {
    return h.createQuery("SELECT * FROM sync_flow WHERE id = :id").bind("id", id).map((rs, ctx) -> flow(rs)).findOne()
        .orElseThrow(() -> ProblemException.notFound("No such flow."));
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

}
