package com.nahdetmisr.repoio.auth;

import com.nahdetmisr.repoio.api.ProblemExceptionMapper;
import com.nahdetmisr.repoio.users.User;
import com.nahdetmisr.repoio.users.UserStore;
import jakarta.annotation.Priority;
import jakarta.ws.rs.Priorities;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerRequestFilter;
import jakarta.ws.rs.core.Cookie;
import jakarta.ws.rs.core.SecurityContext;
import jakarta.ws.rs.ext.Provider;
import java.security.Principal;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Every API call needs a live session, except signing in. While a password change is required (outside dev) only
 * the password, current-user and sign-out calls are open.
 */
@Provider
@Priority(Priorities.AUTHENTICATION)
public class AuthFilter implements ContainerRequestFilter {
  private static final Set<String> PUBLIC = Set.of("api/v1/auth/signin");
  private static final Set<String> OPEN_WHILE_CHANGE_REQUIRED = Set.of(
      "api/v1/auth/password", "api/v1/auth/me", "api/v1/auth/signout");

  private final SessionService sessions;
  private final UserStore users;
  private final boolean dev;

  public AuthFilter(SessionService sessions, UserStore users, boolean dev) {
    this.sessions = sessions;
    this.users = users;
    this.dev = dev;
  }

  @Override
  public void filter(ContainerRequestContext ctx) {
    String path = ctx.getUriInfo().getPath();
    if (path.startsWith("/")) {
      path = path.substring(1);
    }
    if (PUBLIC.contains(path)) {
      return;
    }
    Cookie c = ctx.getCookies().get(SessionService.COOKIE);
    Optional<UUID> userId = sessions.resolve(c == null ? null : c.getValue());
    Optional<User> user = userId.flatMap(users::byId).filter(User::maySignIn);
    if (user.isEmpty()) {
      ctx.abortWith(ProblemExceptionMapper.of(401, "not_signed_in", "Sign in first.", null));
      return;
    }
    User u = user.get();
    if (u.mustChangePassword() && !dev && !OPEN_WHILE_CHANGE_REQUIRED.contains(path)) {
      ctx.abortWith(ProblemExceptionMapper.of(403, "password_change_required",
          "Change your password before you continue.", null));
      return;
    }
    UserPrincipal p = new UserPrincipal(u.id(), u.username(), u.displayName(), Role.effective(u.roles()), u.mustChangePassword());
    boolean secure = ctx.getSecurityContext().isSecure();
    ctx.setSecurityContext(new SecurityContext() {
      @Override public Principal getUserPrincipal() { return p; }
      @Override public boolean isUserInRole(String role) {
        try {
          return p.has(Role.valueOf(role));
        } catch (IllegalArgumentException e) {
          return false;
        }
      }
      @Override public boolean isSecure() { return secure; }
      @Override public String getAuthenticationScheme() { return "session"; }
    });
  }
}
