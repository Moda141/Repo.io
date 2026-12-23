package com.nahdetmisr.repoio.auth;

import com.nahdetmisr.repoio.api.FieldError;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.api.UserRef;
import com.nahdetmisr.repoio.users.User;
import com.nahdetmisr.repoio.users.UserStore;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.ws.rs.CookieParam;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.util.List;
import java.util.Optional;

/** Sign-in with local accounts (ADR-0026). */
@Path("/api/v1/auth")
@Produces(MediaType.APPLICATION_JSON)
public class AuthResource {
  static final int MAX_FAILURES = 5;
  private static final String SIGNIN_FAILED = "The user name or password is not correct.";
  private static final String LOCKED =
      "Too many failed attempts. Try again in 15 minutes, or ask an administrator to reset your password.";

  private final UserStore users;
  private final SessionService sessions;
  private final PasswordHasher hasher;
  private final boolean dev;
  /** Verified when the user name is unknown, so both cases take the same time. */
  private final String dummyHash;

  public AuthResource(UserStore users, SessionService sessions, PasswordHasher hasher, boolean dev) {
    this.users = users;
    this.sessions = sessions;
    this.hasher = hasher;
    this.dev = dev;
    this.dummyHash = hasher.hash(hasher.temporaryPassword());
  }

  public record SignInRequest(String username, String password) {}

  public record ChangePasswordRequest(String currentPassword, String newPassword) {}

  public record SessionView(UserRef user, List<Role> roles, boolean mustChangePassword, boolean changeLaterAllowed) {}

  @POST
  @Path("/signin")
  public Response signIn(SignInRequest req, @Context HttpServletRequest http) {
    String username = req == null || req.username() == null ? "" : req.username().trim().toLowerCase();
    String password = req == null || req.password() == null ? "" : req.password();
    if (username.isEmpty() || password.isEmpty()) {
      throw new ProblemException(400, "missing_credentials", "Enter your user name and password.");
    }
    String client = http == null ? null : http.getRemoteAddr();
    int failures = users.recentFailures(username).size();
    if (failures >= MAX_FAILURES) {
      users.audit(username, null, "signin", false, "locked", client);
      throw new ProblemException(401, "locked", LOCKED);
    }
    Optional<User> user = users.byUsername(username).filter(User::maySignIn);
    boolean ok = hasher.verify(password, user.map(User::passwordHash).orElse(dummyHash)) && user.isPresent();
    if (!ok) {
      users.audit(username, user.map(User::id).orElse(null), "signin", false, null, client);
      if (failures + 1 >= MAX_FAILURES) {
        throw new ProblemException(401, "locked", LOCKED);
      }
      throw new ProblemException(401, "signin_failed", SIGNIN_FAILED);
    }
    User u = user.get();
    users.audit(username, u.id(), "signin", true, null, client);
    users.markSignedIn(u.id());
    String token = sessions.start(u.id());
    return Response.ok(view(u)).header(HttpHeaders.SET_COOKIE, SessionService.cookie(token, dev)).build();
  }

  @POST
  @Path("/signout")
  public Response signOut(@CookieParam(SessionService.COOKIE) String token, @Context SecurityContext sc,
      @Context HttpServletRequest http) {
    UserPrincipal p = (UserPrincipal) sc.getUserPrincipal();
    sessions.end(token);
    users.audit(p.username(), p.id(), "signout", true, null, http == null ? null : http.getRemoteAddr());
    return Response.noContent().header(HttpHeaders.SET_COOKIE, SessionService.clearCookie(dev)).build();
  }

  @POST
  @Path("/password")
  public Response changePassword(ChangePasswordRequest req, @Context SecurityContext sc,
      @Context HttpServletRequest http) {
    UserPrincipal p = (UserPrincipal) sc.getUserPrincipal();
    User u = users.byId(p.id()).orElseThrow(() -> new ProblemException(401, "not_signed_in", "Sign in first."));
    String client = http == null ? null : http.getRemoteAddr();
    if (req == null || req.currentPassword() == null || !hasher.verify(req.currentPassword(), u.passwordHash())) {
      users.audit(u.username(), u.id(), "password_change", false, "wrong current password", client);
      throw new ProblemException(401, "wrong_password", "The current password is not correct.");
    }
    Optional<FieldError> e = PasswordPolicy.check(req.newPassword(), req.currentPassword(), u.username());
    if (e.isPresent()) {
      throw new ProblemException(400, "password_policy", e.get().message(), List.of(e.get()));
    }
    users.setPassword(u.id(), hasher.hash(req.newPassword()), false);
    users.audit(u.username(), u.id(), "password_change", true, null, client);
    return Response.noContent().build();
  }

  @GET
  @Path("/me")
  public SessionView me(@Context SecurityContext sc) {
    UserPrincipal p = (UserPrincipal) sc.getUserPrincipal();
    return view(users.byId(p.id()).orElseThrow(() -> new ProblemException(401, "not_signed_in", "Sign in first.")));
  }

  private SessionView view(User u) {
    return new SessionView(new UserRef(u.id(), u.username(), u.displayName()), Role.effective(u.roles()).stream().sorted().toList(),
        u.mustChangePassword(), dev && u.mustChangePassword());
  }
}
