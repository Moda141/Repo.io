package com.nahdetmisr.repoio.modeling;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.golden.Lake;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Draft;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Pair;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Table;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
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
import java.util.Map;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;

/**
 * The links between source tables that a table's data model view draws (openspec/changes/source-table-model-view): the
 * HTTP side. Stewards and admins, as the source tables themselves. The links are SourceAssociationStore's, the
 * suggestions and the check SourceLinkFinder's.
 */
@Path("/api/v1/source-associations")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class SourceAssociationResource {
  private final SourceAssociationStore store;
  private final SourceLinkFinder finder;
  private final Catalogue catalogue;
  private final Lake lake;
  private final Jdbi jdbi;

  public SourceAssociationResource(Jdbi jdbi, Catalogue catalogue, Lake lake) {
    this.store = new SourceAssociationStore(jdbi);
    this.finder = new SourceLinkFinder(lake);
    this.catalogue = catalogue;
    this.lake = lake;
    this.jdbi = jdbi;
  }

  /** The links of one table, or every link when none is named (the data model). */
  @GET
  public List<SourceAssociation> list(@QueryParam("domain") String domain, @QueryParam("source") String source) {
    return chosen(domain == null && source == null ? store.all() : store.of(table(domain, source)));
  }

  private List<SourceAssociation> chosen(List<SourceAssociation> links) {
    if (links.stream().allMatch(a -> a.bring() != null)) {
      return links;
    }
    Map<Table, Map<String, String>> tables = store.columns();
    return links.stream().map(a -> SourceLinkedColumns.chosen(a, tables)).toList();
  }

  /** The columns the table's links bring from the other tables, with the table's latest records completed by them. */
  @GET
  @Path("/columns")
  public SourceLinkedColumns.Answer columns(@QueryParam("domain") String domain, @QueryParam("source") String source) {
    Table t = table(domain, source);
    readable();
    Map<String, SourceMappings> seen = new java.util.HashMap<>();
    return new SourceLinkedColumns(lake).read(t, chosen(store.of(t)),
        d -> seen.computeIfAbsent(d, k -> jdbi.withHandle(h -> SourceMappings.of(h, catalogue, k))));
  }

  @POST
  public Response create(Draft in, @Context SecurityContext sc) {
    return Response.status(201).entity(store.create(known(in), sc.getUserPrincipal().getName())).build();
  }

  @PUT
  @Path("/{id}")
  public SourceAssociation update(@PathParam("id") UUID id, Draft in, @Context SecurityContext sc) {
    return store.update(id, known(in), sc.getUserPrincipal().getName());
  }

  @DELETE
  @Path("/{id}")
  public Response delete(@PathParam("id") UUID id, @Context SecurityContext sc) {
    store.delete(id, sc.getUserPrincipal().getName());
    return Response.noContent().build();
  }

  /** The likely links to every other source table, best first. Nothing is saved. */
  @GET
  @Path("/suggestions")
  public List<SourceLinkFinder.Suggestion> suggestions(@QueryParam("domain") String domain, @QueryParam("source") String source) {
    Table from = table(domain, source);
    readable();
    return finder.suggest(from, store.columns());
  }

  /** What a link, saved or not, does on the latest records of its first table. */
  @POST
  @Path("/check")
  public SourceLinkFinder.Check check(Draft in) {
    Draft d = known(in);
    readable();
    return finder.check(d);
  }

  private void readable() {
    if (!lake.configured()) {
      throw new ProblemException(503, "lake_unavailable", "The source tables are read through Trino, which is not configured here.");
    }
  }

  private Table table(String domain, String source) {
    if (domain == null || source == null || source.isBlank()) {
      throw ProblemException.badRequest("bad_tables", "Name the source table: its domain and its source system.");
    }
    return new Table(ModelingSupport.domain(catalogue, domain).name(), source.trim());
  }

  /** A valid draft whose tables and columns ingest has seen: what reaches a query is a name we know. */
  private Draft known(Draft in) {
    if (in == null) {
      throw ProblemException.badRequest("bad_tables", "A link joins two different source tables.");
    }
    Draft d = in.valid();
    Map<Table, Map<String, String>> tables = store.columns();
    for (Table t : List.of(d.from(), d.to())) {
      if (!tables.containsKey(table(t.domain(), t.source()))) {
        throw ProblemException.badRequest("unknown_table", "No records were received for " + t + ".");
      }
    }
    for (Pair p : d.pairs()) {
      column(tables, d.from(), p.from());
      column(tables, d.to(), p.to());
    }
    if (d.bring() != null) {
      d.bring().forEach(c -> column(tables, d.to(), c));
    }
    return d;
  }

  private static void column(Map<Table, Map<String, String>> tables, Table t, String column) {
    if (!tables.get(t).containsKey(column) || !SourceLinkFinder.readable(column)) {
      throw ProblemException.badRequest("unknown_column", t + " has no column " + column + ".");
    }
  }
}
