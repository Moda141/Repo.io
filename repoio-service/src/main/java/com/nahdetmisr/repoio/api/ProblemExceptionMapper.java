package com.nahdetmisr.repoio.api;

import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.ExceptionMapper;
import jakarta.ws.rs.ext.Provider;

/** Renders ProblemException as problem details. */
@Provider
public class ProblemExceptionMapper implements ExceptionMapper<ProblemException> {
  public static final MediaType PROBLEM_JSON = new MediaType("application", "problem+json");

  @Override
  public Response toResponse(ProblemException e) {
    return of(e.status(), e.code(), e.getMessage(), e.errors());
  }

  public static Response of(int status, String code, String detail, java.util.List<FieldError> errors) {
    Response.Status s = Response.Status.fromStatusCode(status);
    String title = s != null ? s.getReasonPhrase() : String.valueOf(status);
    return Response.status(status).type(PROBLEM_JSON)
        .entity(new Problem("about:blank", title, status, detail, code, errors)).build();
  }
}
