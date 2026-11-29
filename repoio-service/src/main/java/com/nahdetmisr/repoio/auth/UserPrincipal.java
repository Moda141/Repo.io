package com.nahdetmisr.repoio.auth;

import java.security.Principal;
import java.util.Set;
import java.util.UUID;

/** The signed-in user of a request. */
public record UserPrincipal(UUID id, String username, String displayName, Set<Role> roles,
    boolean mustChangePassword) implements Principal {

  @Override
  public String getName() {
    return username;
  }

  public boolean has(Role r) {
    return roles.contains(r);
  }
}
