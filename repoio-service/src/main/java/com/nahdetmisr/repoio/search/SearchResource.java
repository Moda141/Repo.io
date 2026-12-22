package com.nahdetmisr.repoio.search;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import com.nahdetmisr.repoio.entities.Domains;
import jakarta.annotation.security.PermitAll;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.SecurityContext;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** The top bar's search (ADR-0014, openspec/changes/global-search): one question over everything the caller may open. */
@Path("/api/v1/search")
@Produces(MediaType.APPLICATION_JSON)
@PermitAll
public class SearchResource {
  static final Set<String> TYPES = Set.of("golden", "request", "repository", "table", "test", "list", "template", "person");

  /** hits: the best first, at most limit of each type; counts: all that were found; goldenAvailable: false when golden records cannot be searched now. */
  public record Results(List<Hit> hits, Map<String, Integer> counts, boolean goldenAvailable) {}

  private final CatalogSearch catalog;
  private final GoldenSearch golden;

  public SearchResource(CatalogSearch catalog, GoldenSearch golden) {
    this.catalog = catalog;
    this.golden = golden;
  }

  @GET
  public Results search(@QueryParam("q") @DefaultValue("") String text, @QueryParam("type") String type, @QueryParam("domain") String domain,
      @QueryParam("source") String source, @QueryParam("owner") String owner, @QueryParam("limit") @DefaultValue("5") int limit, @Context SecurityContext sc) {
    String q = text.trim();
    if (q.length() > 100) {
      throw ProblemException.badRequest("too_long", "Search with at most 100 characters.");
    }
    if (type != null && !TYPES.contains(type) || domain != null && !Domains.NAMES.contains(domain) || limit < 1 || limit > 50) {
      throw ProblemException.badRequest("bad_filter", "Choose a known type and domain, and from 1 to 50 results of each type.");
    }
    UserPrincipal me = (UserPrincipal) sc.getUserPrincipal();
    boolean privileged = me.has(Role.STEWARD) || me.has(Role.ADMIN);
    List<Hit> hits = new ArrayList<>();
    Map<String, Integer> counts = new LinkedHashMap<>();
    boolean available = true;
    if (!"golden".equals(type)) {
      CatalogSearch.Found c = catalog.find(new CatalogSearch.Query(q, type, domain, source, owner, limit, me.id(), privileged));
      hits.addAll(c.hits());
      counts.putAll(c.counts());
    }
    if ((type == null || "golden".equals(type)) && owner == null) {
      if (q.isEmpty() && type == null) {
        counts.put("golden", catalog.goldenDocuments());  // browsing needs the number only
      } else {
        GoldenSearch.Found g = golden.find(q, domain == null ? GoldenSearch.all() : List.of(domain), source, limit, privileged);
        available = g.available();
        hits.addAll(g.hits());
        counts.put("golden", g.total());
      }
    }
    counts.values().removeIf(n -> n == 0);
    hits.sort(Comparator.comparingDouble(Hit::score).reversed());
    return new Results(hits, counts, available);
  }
}
