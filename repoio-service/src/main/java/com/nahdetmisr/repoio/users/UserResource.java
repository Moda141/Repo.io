package com.nahdetmisr.repoio.users;

import com.nahdetmisr.repoio.api.FieldError;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.PasswordHasher;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.SessionService;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import jakarta.annotation.security.PermitAll;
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
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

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

  /**
   * A colleague as every signed-in user sees them (the quick view of a person, openspec/changes/person-quick-view): never the
   * mobile, the sign-ins or the reason of a lock, which stay with the administrators' list.
   */
  public record DirectoryEntry(String username, String displayName, String displayNameAr, String jobTitleEn, String jobTitleAr,
      String email, String teamId, String managerEmail, boolean active, Set<Role> roles) {
    static DirectoryEntry of(User u) {
      return new DirectoryEntry(u.username(), u.displayName(), u.displayNameAr(), u.jobTitleEn(), u.jobTitleAr(), u.email(), u.teamId(),
          u.managerEmail(), u.maySignIn(), Role.effective(u.roles()));
    }
  }

  /** Who can be picked as an owner or assignee: the users who may sign in; with all=true everybody, as names in a history are. */
  @GET
  @Path("/directory")
  @PermitAll
  public List<DirectoryEntry> directory(@QueryParam("all") @DefaultValue("false") boolean all) {
    return users.list().stream().filter(u -> all || u.maySignIn()).map(DirectoryEntry::of).toList();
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

  /** The Create user form (p1-trial): checked like an import row; the answer carries the one-time temporary password. */
  @POST
  @Consumes(MediaType.APPLICATION_JSON)
  public Response create(Map<String, String> body, @Context SecurityContext sc) {
    if (body == null) {
      throw ProblemException.badRequest("empty_user", "Send the new user's values.");
    }
    UserImporter.RowResult r = importer.createOne(body, sc.getUserPrincipal().getName());
    if (!"created".equals(r.status())) {
      return invalid(r.errors());
    }
    return Response.status(201).entity(Map.of("user", users.byId(r.userId()).orElseThrow(), "temporaryPassword", r.temporaryPassword())).build();
  }

  public record HistoryEntry(java.time.OffsetDateTime at, String event, boolean success, String detail) {}

  /** A user's history: sign-ins, password changes and resets, creation and role changes (newest first). */
  @GET
  @Path("/{id}/history")
  public List<HistoryEntry> history(@PathParam("id") UUID id) {
    person(id);
    return users.jdbi().withHandle(h -> h.createQuery("SELECT at, event, success, detail FROM auth_event WHERE user_id = :id "
            + "ORDER BY at DESC LIMIT 200").bind("id", id)
        .map((rs, ctx) -> new HistoryEntry(rs.getObject("at", java.time.OffsetDateTime.class), rs.getString("event"),
            rs.getBoolean("success"), rs.getString("detail"))).list());
  }

  /** The user behind an id; the platform's own account is no user. */
  private User person(UUID id) {
    return users.byId(id).filter(u -> !UserStore.SYSTEM.equals(u.username())).orElseThrow(() -> ProblemException.notFound("No such user."));
  }

  /** Corrects a user's names, job titles, mobile, team and manager (openspec/changes/user-lifecycle). */
  @PUT
  @Path("/{id}")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response update(@PathParam("id") UUID id, Map<String, String> body, @Context SecurityContext sc) {
    User u = person(id);
    if (body == null) {
      throw ProblemException.badRequest("empty_user", "Send the user's values.");
    }
    UserProfile.Change c = UserProfile.of(u, body);
    if (!c.errors().isEmpty()) {
      return invalid(c.errors());
    }
    if (!c.changed().isEmpty()) {
      users.jdbi().useTransaction(h -> {
        users.updateProfile(h, id, c.values());
        users.audit(h, u.username(), id, "profile", true, String.join(", ", c.changed()) + " by " + sc.getUserPrincipal().getName(), null);
      });
    }
    return Response.ok(person(id)).build();
  }

  private static Response invalid(List<FieldError> errors) {
    return Response.status(400).type("application/problem+json").entity(Map.of("status", 400, "code", "invalid_user",
        "detail", errors.stream().map(FieldError::message).collect(Collectors.joining(" ")), "errors", errors)).build();
  }

  @PUT
  @Path("/{id}/roles")
  @Consumes(MediaType.APPLICATION_JSON)
  public User setRoles(@PathParam("id") UUID id, RolesRequest req, @Context SecurityContext sc) {
    User u = person(id);
    if (req == null || req.roles() == null) {
      throw ProblemException.badRequest("roles_required", "Send the list of roles.");
    }
    Set<Role> roles = req.roles().isEmpty() ? EnumSet.noneOf(Role.class) : EnumSet.copyOf(req.roles());
    UserPrincipal me = (UserPrincipal) sc.getUserPrincipal();
    if (u.id().equals(me.id()) && !roles.contains(Role.ADMIN)) {
      throw ProblemException.conflict("last_admin_guard", "You cannot remove your own administrator role.");
    }
    users.setRoles(id, roles);
    users.audit(u.username(), id, "roles", true, "roles " + (roles.isEmpty() ? "none" : roles.toString()) + " by " + me.getName(), null);
    return users.byId(id).orElseThrow();
  }

  public record LockRequest(String reason) {}

  /** Locks a user (openspec/changes/system-settings §Users): signed out at once, no sign-in until unlocked. */
  @POST
  @Path("/{id}/lock")
  @Consumes(MediaType.APPLICATION_JSON)
  public User lock(@PathParam("id") UUID id, LockRequest req, @Context SecurityContext sc) {
    User u = person(id);
    String reason = req == null || req.reason() == null ? "" : req.reason().trim();
    if (reason.isEmpty() || reason.length() > 300) {
      throw ProblemException.badRequest("reason_required", "Say why the user is locked, in at most 300 characters.");
    }
    if (id.equals(((UserPrincipal) sc.getUserPrincipal()).id())) {
      throw ProblemException.conflict("own_account", "You cannot lock your own account.");
    }
    if (!users.setActive(id, false)) {
      throw ProblemException.conflict("last_admin_guard", "The last active administrator cannot be locked.");
    }
    sessions.endAll(id);
    users.audit(u.username(), id, "lock", true, reason + " (by " + sc.getUserPrincipal().getName() + ")", null);
    return users.byId(id).orElseThrow();
  }

  @POST
  @Path("/{id}/unlock")
  public User unlock(@PathParam("id") UUID id, @Context SecurityContext sc) {
    User u = person(id);
    users.setActive(id, true);
    users.audit(u.username(), id, "unlock", true, "by " + sc.getUserPrincipal().getName(), null);
    return users.byId(id).orElseThrow();
  }

  /** Days as YYYY-MM-DD; none: no limit on that side. */
  public record ValidityRequest(String validFrom, String validTo) {}

  /** The days a user may sign in (openspec/changes/user-validity); outside them an open session ends with its next call. */
  @PUT
  @Path("/{id}/validity")
  @Consumes(MediaType.APPLICATION_JSON)
  public User setValidity(@PathParam("id") UUID id, ValidityRequest req, @Context SecurityContext sc) {
    User u = person(id);
    Validity v = Validity.of(req == null ? null : req.validFrom(), req == null ? null : req.validTo());
    if (id.equals(((UserPrincipal) sc.getUserPrincipal()).id())) {
      throw ProblemException.conflict("own_account", "You cannot change the validity of your own account.");
    }
    if (!users.setValidity(id, v)) {
      throw ProblemException.conflict("last_admin_guard", "Keep at least one active administrator without validity dates.");
    }
    users.audit(u.username(), id, "validity", true, new Validity(u.validFrom(), u.validTo()) + " → " + v + " (by " + sc.getUserPrincipal().getName() + ")", null);
    return users.byId(id).orElseThrow();
  }

  @POST
  @Path("/{id}/resetPassword")
  public TemporaryPassword resetPassword(@PathParam("id") UUID id, @Context SecurityContext sc) {
    User u = person(id);
    String temp = hasher.temporaryPassword();
    users.setPassword(id, hasher.hash(temp), true);
    sessions.endAll(id);
    users.audit(u.username(), id, "password_reset", true, "by " + sc.getUserPrincipal().getName(), null);
    return new TemporaryPassword(u.username(), temp);
  }
}
