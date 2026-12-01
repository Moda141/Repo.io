package com.nahdetmisr.repoio.repositories;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.modeling.ModelAttributes;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.util.List;
import java.util.regex.Pattern;

/** The repository registry: list, read, and create (a repository starts as a draft until a model is published). */
@Path("/api/v1/repositories")
@Produces(MediaType.APPLICATION_JSON)
public class RepositoryResource {
  private static final Pattern NAME = Pattern.compile("^[a-z0-9][a-z0-9-]{1,59}$");

  /** owners: usernames of active users; empty means the creator. */
  public record NewRepository(String name, String domain, String displayName, String displayNameAr, String description,
      List<String> owners) {}

  private final RepositoryStore store;
  private final Domains domains;
  private final ModelAttributes attributes;

  public RepositoryResource(RepositoryStore store, Domains domains, ModelAttributes attributes) {
    this.store = store;
    this.domains = domains;
    this.attributes = attributes;
  }

  @GET
  public List<Repository> list(@QueryParam("domain") String domain) {
    if (domain != null && !RepositoryStore.DOMAINS.contains(domain)) {
      throw ProblemException.badRequest("unknown_domain", "Unknown domain: " + domain);
    }
    return store.list(domain);
  }

  @GET
  @Path("/{name}")
  public Repository get(@PathParam("name") String idOrName) {
    return store.find(idOrName).orElseThrow(() -> ProblemException.notFound("No such repository."));
  }

  /** The repository's contract: the JSON Schema of its published model (openspec/changes/repository-attributes, rule 8). */
  @GET
  @Path("/{name}/schema")
  public ObjectNode schema(@PathParam("name") String idOrName) {
    Repository r = get(idOrName);
    ModelAttributes.Published p = attributes.ofModel(r.modelId());
    if (p == null) {
      throw ProblemException.notFound("Repository " + r.name() + " has no published model yet.");
    }
    return ModelAttributes.schema(r.name(), p);
  }

  @POST
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
  public Response create(NewRepository in, @Context SecurityContext sc) {
    if (in == null || in.domain() == null || !RepositoryStore.DOMAINS.contains(in.domain())) {
      throw ProblemException.badRequest("unknown_domain", "Pick one of the domains: " + String.join(", ", RepositoryStore.DOMAINS) + ".");
    }
    String name = in.name() == null ? "" : in.name().trim();
    if (!NAME.matcher(name).matches()) {
      throw ProblemException.badRequest("bad_name", "The technical name takes lowercase letters, digits and -, 2 to 60 characters.");
    }
    if (store.byName(name).isPresent()) {
      throw ProblemException.conflict("name_taken", "A repository named " + name + " already exists.");
    }
    String display = in.displayName() == null || in.displayName().isBlank() ? name : in.displayName().trim();
    String me = sc.getUserPrincipal().getName();
    List<String> asked = in.owners() == null ? List.of() : in.owners().stream().filter(o -> o != null && !o.isBlank())
        .map(String::trim).distinct().toList();
    List<String> owners = asked.isEmpty() ? List.of(me) : asked;
    if (!asked.isEmpty()) {
      List<String> known = store.activeUsers(asked);
      List<String> unknown = asked.stream().filter(o -> !known.contains(o)).toList();
      if (!unknown.isEmpty()) {
        throw ProblemException.badRequest("unknown_owner", "Not active users of the platform: " + String.join(", ", unknown) + ".");
      }
    }
    Repository r = store.create(name, in.domain(), display, blank(in.displayNameAr()), domains.get(in.domain()).prefix(),
        me, owners, blank(in.description()));
    return Response.status(201).entity(r).build();
  }

  private static String blank(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
