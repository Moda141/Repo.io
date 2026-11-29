package com.nahdetmisr.repoio.repositories;

import com.nahdetmisr.repoio.api.ProblemException;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.List;

/** Read access to the repository registry. */
@Path("/api/v1/repositories")
@Produces(MediaType.APPLICATION_JSON)
public class RepositoryResource {
  private final RepositoryStore store;

  public RepositoryResource(RepositoryStore store) {
    this.store = store;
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
  public Repository get(@PathParam("name") String name) {
    return store.byName(name).orElseThrow(() -> ProblemException.notFound("No such repository."));
  }
}
