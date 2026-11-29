package com.nahdetmisr.repoio.entities;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

/** The entity contracts and payload validation for every domain. Creates nothing. */
@Path("/api/v1")
public class EntityResource {
  private static final ObjectMapper M = new ObjectMapper();
  private final Domains domains;

  public EntityResource(Domains domains) {
    this.domains = domains;
  }

  @GET
  @Path("/domains")
  @Produces(MediaType.APPLICATION_JSON)
  public ArrayNode list() {
    ArrayNode out = M.createArrayNode();
    for (Domains.Domain d : domains.all()) {
      out.addObject().put("name", d.name()).put("entity", d.validator().schema().path("title").asText())
          .put("masterIdPattern", d.masterId().pattern()).put("example", d.example());
    }
    return out;
  }

  @GET
  @Path("/schemas/{domain}")
  @Produces({"application/schema+json", MediaType.APPLICATION_JSON})
  public Response schema(@PathParam("domain") String domain,
      @QueryParam("resolved") @DefaultValue("false") boolean resolved) {
    Domains.Domain d = domains.get(domain);
    return Response.ok(resolved ? d.resolved() : d.validator().schema()).type("application/schema+json").build();
  }

  @POST
  @Path("/entities/{domain}/validate")
  @Consumes(MediaType.APPLICATION_JSON)
  @Produces(MediaType.APPLICATION_JSON)
  public EntityValidator.Report validate(@PathParam("domain") String domain, JsonNode payload,
      @QueryParam("partial") @DefaultValue("false") boolean partial) {
    return domains.get(domain).validator().validate(payload, partial);
  }

  /** M1 slice 1 path, kept so existing clients keep working. */
  @POST
  @Path("/customers/validate")
  @Consumes(MediaType.APPLICATION_JSON)
  @Produces(MediaType.APPLICATION_JSON)
  public EntityValidator.Report validateCustomer(JsonNode payload,
      @QueryParam("partial") @DefaultValue("false") boolean partial) {
    return validate("customer", payload, partial);
  }
}
