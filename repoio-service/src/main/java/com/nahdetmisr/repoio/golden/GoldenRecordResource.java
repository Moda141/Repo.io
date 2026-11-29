package com.nahdetmisr.repoio.golden;

import com.nahdetmisr.repoio.api.ProblemExceptionMapper;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

/**
 * Golden records are read from Iceberg (data plane), which lands in M2/M3. Until then this endpoint answers 501 and
 * never returns data (CLAUDE.md rules 2 and 12).
 */
@Path("/api/v1/goldenRecords")
@Produces(MediaType.APPLICATION_JSON)
public class GoldenRecordResource {

  @GET
  @Path("/customer/{masterId}")
  public Response customer(@PathParam("masterId") String masterId) {
    return ProblemExceptionMapper.of(501, "not_implemented",
        "Golden record reads come from Apache Iceberg and arrive with M2/M3 (docs/milestone-plan.md). "
            + "No data is served before then.", null);
  }
}
