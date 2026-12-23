package com.nahdetmisr.repoio.api;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.annotation.security.PermitAll;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

/** The API's own contract, for the console's API reference (J16) and for clients. Any signed-in user reads it. */
@Path("/api/v1/openapi")
@Produces(MediaType.APPLICATION_JSON)
@PermitAll
public class ApiContractResource {
  private final JsonNode contract = ApiContract.read();

  @GET
  public JsonNode contract() {
    return contract;
  }
}
