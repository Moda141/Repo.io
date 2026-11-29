package com.nahdetmisr.repoio.customers;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

/** The Customer contract and payload validation. Creates nothing. */
@Path("/api/v1")
public class CustomerResource {
  private final CustomerValidator validator;

  public CustomerResource(CustomerValidator validator) {
    this.validator = validator;
  }

  @GET
  @Path("/schemas/customer")
  @Produces({"application/schema+json", MediaType.APPLICATION_JSON})
  public Response schema() {
    return Response.ok(validator.schema()).type("application/schema+json").build();
  }

  @POST
  @Path("/customers/validate")
  @Consumes(MediaType.APPLICATION_JSON)
  @Produces(MediaType.APPLICATION_JSON)
  public CustomerValidator.Report validate(JsonNode payload,
      @QueryParam("partial") @DefaultValue("false") boolean partial) {
    return validator.validate(payload, partial);
  }
}
