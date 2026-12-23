package com.nahdetmisr.repoio.modeling;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.golden.Lake;
import com.nahdetmisr.repoio.repositories.Repository;
import com.nahdetmisr.repoio.repositories.RepositoryStore;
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
import java.util.List;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;

/**
 * Models: draft → published, assigned to their repository, with the attributes and sensitivity their owners define
 * (ADR-0028), their match rules and which source wins; and what a model's match rules would do on the staged records.
 * Stewards and admins; the mastering job reads published models. Nothing here touches records.
 */
@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class ModelResource {
  private final ModelStore models;
  private final RepositoryStore repositories;
  private final Catalogue catalogue;
  private final Lake lake;

  public ModelResource(Jdbi jdbi, RepositoryStore repositories, Catalogue catalogue, Lake lake) {
    this.models = new ModelStore(jdbi, catalogue);
    this.repositories = repositories;
    this.catalogue = catalogue;
    this.lake = lake;
  }

  @GET
  @Path("/models")
  public List<Model> models(@QueryParam("repository") UUID repository, @QueryParam("domain") String domain) {
    return models.all(repository, domain);
  }

  @GET
  @Path("/models/{id}")
  public Model model(@PathParam("id") UUID id) {
    return models.get(id);
  }

  @POST
  @Path("/models")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response createModel(Model.Input in, @Context SecurityContext sc) {
    if (in == null || in.repositoryId() == null) {
      throw ProblemException.badRequest("repository_required", "Pick the repository the model is for.");
    }
    Repository repo = repositories.byId(in.repositoryId()).orElseThrow(() -> ProblemException.badRequest("unknown_repository", "No such repository."));
    // A model starts with the attributes its owner adds, none by default (ADR-0028)
    return Response.status(201).entity(models.create(repo, in, definitions(repo.domain(), in.attributes()), sc.getUserPrincipal().getName())).build();
  }

  @PUT
  @Path("/models/{id}")
  @Consumes(MediaType.APPLICATION_JSON)
  public Model updateModel(@PathParam("id") UUID id, Model.Input in, @Context SecurityContext sc) {
    return models.update(id, in, in.attributes() == null ? null : definitions(models.get(id).domain(), in.attributes()),
        sc.getUserPrincipal().getName());
  }

  /** Publishes a draft and assigns it to its repository: the mastering job then merges raw with it. */
  @POST
  @Path("/models/{id}/publish")
  public Model publish(@PathParam("id") UUID id, @Context SecurityContext sc) {
    return models.publish(id, sc.getUserPrincipal().getName());
  }

  /** What the model's match rules would do on the staged records: stopword suggestions and the cost of each blocking key. */
  @GET
  @Path("/models/{id}/match-profile")
  public MatchProfile.Profile matchProfile(@PathParam("id") UUID id, @QueryParam("share") Double share) {
    Model m = models.get(id);
    double s = share == null ? 0.005 : share;
    if (!(s > 0 && s < 1)) {
      throw ProblemException.badRequest("bad_share", "share is the part of the records a word is held by, between 0 and 1.");
    }
    try {
      return MatchProfile.read(lake, m.domain(), m.attributes(), m.match(), s);
    } catch (ProblemException e) {
      throw e;
    } catch (RuntimeException e) {
      throw new ProblemException(409, "no_staged_records", "Nothing is staged for " + m.domain() + " yet: load a source first.");
    }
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
}
