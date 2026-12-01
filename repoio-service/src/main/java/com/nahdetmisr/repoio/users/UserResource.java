package com.nahdetmisr.repoio.users;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.PasswordHasher;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.SessionService;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.SecurityContext;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Users for Admins: list, Excel import, roles, password reset (ADR-0026). */
@Path("/api/v1/users")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed(Role.ADMIN_NAME)
public class UserResource {
  public static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  private final UserStore users;
  private final UserImporter importer;
  private final PasswordHasher hasher;
  private final SessionService sessions;

  public UserResource(UserStore users, UserImporter importer, PasswordHasher hasher, SessionService sessions) {
    this.users = users;
    this.importer = importer;
    this.hasher = hasher;
    this.sessions = sessions;
  }

  public record RolesRequest(List<Role> roles) {}

  public record TemporaryPassword(String username, String temporaryPassword) {}

  @GET
  public List<User> list() {
    return users.list();
  }

  /** Who can be picked as an owner or assignee: active users, names and titles only (stewards and admins). */
  public record DirectoryEntry(String username, String displayName, String displayNameAr, String jobTitleEn, String jobTitleAr,
      Set<Role> roles) {}

  @GET
  @Path("/directory")
  @RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
  public List<DirectoryEntry> directory() {
    return users.list().stream().filter(User::active)
        .map(u -> new DirectoryEntry(u.username(), u.displayName(), u.displayNameAr(), u.jobTitleEn(), u.jobTitleAr(), u.roles())).toList();
  }

  @POST
  @Path("/import")
  @Consumes({XLSX, "text/csv", MediaType.APPLICATION_OCTET_STREAM})
  public UserImporter.Report importUsers(byte[] body, @HeaderParam(HttpHeaders.CONTENT_TYPE) String type,
      @QueryParam("commit") @DefaultValue("false") boolean commit, @Context SecurityContext sc) {
    if (body == null || body.length == 0) {
      throw ProblemException.badRequest("empty_file", "Upload the users template as Excel (.xlsx) or CSV.");
    }
    boolean excel = type != null && type.startsWith(XLSX)
        || body.length > 1 && body[0] == 'P' && body[1] == 'K';
    return importer.run(body, excel, commit, sc.getUserPrincipal().getName());
  }

  @PUT
  @Path("/{id}/roles")
  @Consumes(MediaType.APPLICATION_JSON)
  public User setRoles(@PathParam("id") UUID id, RolesRequest req, @Context SecurityContext sc) {
    User u = users.byId(id).orElseThrow(() -> ProblemException.notFound("No such user."));
    if (req == null || req.roles() == null) {
      throw ProblemException.badRequest("roles_required", "Send the list of roles.");
    }
    Set<Role> roles = req.roles().isEmpty() ? EnumSet.noneOf(Role.class) : EnumSet.copyOf(req.roles());
    UserPrincipal me = (UserPrincipal) sc.getUserPrincipal();
    if (u.id().equals(me.id()) && !roles.contains(Role.ADMIN)) {
      throw ProblemException.conflict("last_admin_guard", "You cannot remove your own administrator role.");
    }
    users.setRoles(id, roles);
    return users.byId(id).orElseThrow();
  }

  @POST
  @Path("/{id}/resetPassword")
  public TemporaryPassword resetPassword(@PathParam("id") UUID id, @Context SecurityContext sc) {
    User u = users.byId(id).orElseThrow(() -> ProblemException.notFound("No such user."));
    String temp = hasher.temporaryPassword();
    users.setPassword(id, hasher.hash(temp), true);
    sessions.endAll(id);
    users.audit(u.username(), id, "password_reset", true, "by " + sc.getUserPrincipal().getName(), null);
    return new TemporaryPassword(u.username(), temp);
  }
}
