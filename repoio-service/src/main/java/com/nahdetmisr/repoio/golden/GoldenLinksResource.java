package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.entities.Domains;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;

/**
 * The helicopter view's links (openspec/changes/ontology-helicopter-view §6): an attribute of a domain whose value names
 * another golden record — its master ID, its source key ({@code c4c:1001}) or the source system's own ID ({@code 1001})
 * — resolved to the active golden record of any domain it names. The user picks the attribute (a read the user starts,
 * CLAUDE.md rule 17); only master IDs come back, never the attribute's values. Governed relationships (the relationship
 * builder, deferred) are a separate source and will join the same lines.
 */
@Path("/api/v1/goldenRecords/{domain}/links")
@Produces(MediaType.APPLICATION_JSON)
public class GoldenLinksResource {
  private static final ObjectMapper M = new ObjectMapper();
  /** The most links one answer lists; the console draws them for the records on screen and counts the rest. */
  static final int LIMIT = 50_000;

  private final Lake store;
  private final com.nahdetmisr.repoio.modeling.ModelAttributes attributes;

  public GoldenLinksResource(Lake store, com.nahdetmisr.repoio.modeling.ModelAttributes attributes) {
    this.store = store;
    this.attributes = attributes;
  }

  @GET
  public ObjectNode links(@PathParam("domain") String domain, @QueryParam("field") String field) {
    Domains.Domain d = attributes.golden(domain);
    Domains.Field f = field == null ? null : GoldenMapQuery.shareable(d, field);
    if (f == null) {
      throw ProblemException.badRequest("unknown_link", "Link by a single-valued attribute of the model: " + field);
    }
    ObjectNode out = M.createObjectNode();
    out.put("domain", d.name()).put("field", f.json());
    ArrayNode links = out.putArray("links");
    ObjectNode by = out.putObject("byDomain");
    boolean truncated = false;
    for (String to : Domains.NAMES) {
      ArrayNode rows;
      try {
        rows = store.query(sql(d.name(), f.column(), to, LIMIT - links.size() + 1));
      } catch (RuntimeException e) {
        continue;  // that domain has no golden table yet
      }
      for (JsonNode r : rows) {
        if (links.size() >= LIMIT) {
          truncated = true;
          break;
        }
        links.addArray().add(r.path("f").asText()).add(to).add(r.path("t").asText());
        by.put(to, by.path(to).asLong(0) + 1);
      }
    }
    out.put("truncated", truncated);
    return out;
  }

  /** The links from {@code from}'s column to the active golden records of {@code to}, as (f, t) master ID pairs. */
  static String sql(String from, String column, String to, int limit) {
    String act = "(status IS NULL OR status <> 'Deactivated')";
    return "WITH a AS (SELECT master_id AS f, trim(CAST(" + column + " AS varchar)) AS v FROM golden." + from + " WHERE " + act
        + " AND " + column + " IS NOT NULL), "
        + "live AS (SELECT master_id FROM golden." + to + " WHERE " + act + "), "
        + "k AS (SELECT master_id, master_id AS k FROM live "
        + "UNION ALL SELECT x.master_id, x.source_key FROM golden." + to + "_xref x "
        + "UNION ALL SELECT x.master_id, substr(x.source_key, strpos(x.source_key, ':') + 1) FROM golden." + to + "_xref x) "
        + "SELECT DISTINCT a.f, k.master_id AS t FROM a JOIN k ON k.k = a.v JOIN live l ON l.master_id = k.master_id "
        + "WHERE a.v <> '' AND a.f <> k.master_id LIMIT " + Math.max(1, limit);
  }
}
