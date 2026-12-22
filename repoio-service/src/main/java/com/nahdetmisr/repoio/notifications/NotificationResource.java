package com.nahdetmisr.repoio.notifications;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import jakarta.annotation.security.PermitAll;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.util.List;

/** The signed-in person's own tray (openspec/changes/request-comments-notifications). */
@Path("/api/v1/notifications")
@Produces(MediaType.APPLICATION_JSON)
@PermitAll
public class NotificationResource {
  /** key: one notification; none: everything until now. */
  public record Read(String key) {}

  private final NotificationStore store;

  public NotificationResource(NotificationStore store) {
    this.store = store;
  }

  @GET
  public List<NotificationStore.Notification> list(@Context SecurityContext sc) {
    UserPrincipal me = (UserPrincipal) sc.getUserPrincipal();
    return store.of(me.id(), me.getName(), me.has(Role.STEWARD));
  }

  @POST
  @Path("/read")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response read(Read in, @Context SecurityContext sc) {
    UserPrincipal me = (UserPrincipal) sc.getUserPrincipal();
    if (in == null || in.key() == null) {
      store.readAll(me.id());
    } else if (in.key().isBlank() || in.key().length() > 200) {
      throw ProblemException.badRequest("bad_key", "Send the notification's key.");
    } else {
      store.read(me.id(), in.key());
    }
    return Response.noContent().build();
  }
}
