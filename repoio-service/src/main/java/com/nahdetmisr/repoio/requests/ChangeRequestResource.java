package com.nahdetmisr.repoio.requests;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.PATCH;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.EntityTag;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.net.URI;
import java.util.List;
import java.util.UUID;

/** Change requests API (M1 slice 1). */
@Path("/api/v1/changeRequests")
@Produces(MediaType.APPLICATION_JSON)
public class ChangeRequestResource {
  private final ChangeRequestService service;
  private final RequestComments comments;

  public ChangeRequestResource(ChangeRequestService service, RequestComments comments) {
    this.service = service;
    this.comments = comments;
  }

  public record NewComment(String body) {}

  public record TransitionRequest(String comment) {}

  @GET
  public List<ChangeRequest> list(@QueryParam("domain") String domain, @QueryParam("state") String state,
      @QueryParam("mine") @DefaultValue("false") boolean mine,
      @QueryParam("waitingForMe") @DefaultValue("false") boolean waitingForMe, @Context SecurityContext sc) {
    return service.list(me(sc), domain, state, mine, waitingForMe);
  }

  @POST
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed(Role.REQUESTER_NAME)
  public Response create(ChangeRequestService.NewRequest in, @Context SecurityContext sc) {
    ChangeRequest cr = service.create(me(sc), in);
    return Response.created(URI.create("/api/v1/changeRequests/" + cr.id())).tag(tag(cr)).entity(cr).build();
  }

  @GET
  @Path("/{id}")
  public Response get(@PathParam("id") UUID id, @Context SecurityContext sc) {
    ChangeRequest cr = service.get(me(sc), id);
    return Response.ok(cr).tag(tag(cr)).build();
  }

  @PATCH
  @Path("/{id}")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response update(@PathParam("id") UUID id, @HeaderParam("If-Match") String ifMatch,
      ChangeRequestService.Update in, @Context SecurityContext sc) {
    return ok(service.update(me(sc), id, version(ifMatch), in));
  }

  @POST
  @Path("/{id}/submit")
  public Response submit(@PathParam("id") UUID id, @HeaderParam("If-Match") String ifMatch, TransitionRequest t,
      @Context SecurityContext sc) {
    return ok(service.submit(me(sc), id, version(ifMatch), comment(t)));
  }

  @POST
  @Path("/{id}/withdraw")
  public Response withdraw(@PathParam("id") UUID id, @HeaderParam("If-Match") String ifMatch, TransitionRequest t,
      @Context SecurityContext sc) {
    return ok(service.withdraw(me(sc), id, version(ifMatch), comment(t)));
  }

  @POST
  @Path("/{id}/approve")
  public Response approve(@PathParam("id") UUID id, @HeaderParam("If-Match") String ifMatch, TransitionRequest t,
      @Context SecurityContext sc) {
    return ok(service.approve(me(sc), id, version(ifMatch), comment(t)));
  }

  @POST
  @Path("/{id}/reject")
  public Response reject(@PathParam("id") UUID id, @HeaderParam("If-Match") String ifMatch, TransitionRequest t,
      @Context SecurityContext sc) {
    return ok(service.reject(me(sc), id, version(ifMatch), comment(t)));
  }

  @GET
  @Path("/{id}/history")
  public List<HistoryEntry> history(@PathParam("id") UUID id, @Context SecurityContext sc) {
    return service.history(me(sc), id);
  }

  @GET
  @Path("/{id}/comments")
  public List<RequestComments.Comment> comments(@PathParam("id") UUID id, @Context SecurityContext sc) {
    service.get(me(sc), id);
    return comments.of(id);
  }

  @POST
  @Path("/{id}/comments")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response comment(@PathParam("id") UUID id, NewComment in, @Context SecurityContext sc) {
    service.get(me(sc), id);
    String body = in == null || in.body() == null ? "" : in.body().trim();
    if (body.isEmpty() || body.length() > RequestComments.MAX) {
      throw ProblemException.badRequest("bad_comment", "Write a comment of at most " + RequestComments.MAX + " characters.");
    }
    comments.add(id, me(sc).id(), body);
    return Response.status(201).entity(comments.of(id)).build();
  }

  private static Response ok(ChangeRequest cr) {
    return Response.ok(cr).tag(tag(cr)).build();
  }

  private static EntityTag tag(ChangeRequest cr) {
    return new EntityTag(String.valueOf(cr.version()));
  }

  private static String comment(TransitionRequest t) {
    return t == null ? null : t.comment();
  }

  /** If-Match: "3" or W/"3" or 3. */
  static Integer version(String ifMatch) {
    if (ifMatch == null || ifMatch.isBlank()) {
      return null;
    }
    String v = ifMatch.trim();
    if (v.startsWith("W/")) {
      v = v.substring(2);
    }
    v = v.replace("\"", "").trim();
    try {
      return Integer.valueOf(v);
    } catch (NumberFormatException e) {
      throw new ProblemException(412, "stale_version", "If-Match must be the request's version, e.g. \"3\".");
    }
  }

  private static UserPrincipal me(SecurityContext sc) {
    return (UserPrincipal) sc.getUserPrincipal();
  }
}
