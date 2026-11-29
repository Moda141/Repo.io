package com.nahdetmisr.repoio.api;

import java.util.List;

/** Thrown by resources and services; rendered as application/problem+json. */
public class ProblemException extends RuntimeException {
  private final int status;
  private final String code;
  private final List<FieldError> errors;

  public ProblemException(int status, String code, String detail) {
    this(status, code, detail, null);
  }

  public ProblemException(int status, String code, String detail, List<FieldError> errors) {
    super(detail);
    this.status = status;
    this.code = code;
    this.errors = errors;
  }

  public int status() { return status; }
  public String code() { return code; }
  public List<FieldError> errors() { return errors; }

  public static ProblemException badRequest(String code, String detail) { return new ProblemException(400, code, detail); }
  public static ProblemException notFound(String detail) { return new ProblemException(404, "not_found", detail); }
  public static ProblemException forbidden(String code, String detail) { return new ProblemException(403, code, detail); }
  public static ProblemException conflict(String code, String detail) { return new ProblemException(409, code, detail); }
}
