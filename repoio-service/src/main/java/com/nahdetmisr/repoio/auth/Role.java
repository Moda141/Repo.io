package com.nahdetmisr.repoio.auth;

import java.util.Collection;
import java.util.EnumSet;
import java.util.Set;

/** Roles of M1 slice 1. Role → domain grants and the full role catalog arrive with M5 (ADR-0009). */
public enum Role {
  ADMIN, REQUESTER, STEWARD;

  public static final String ADMIN_NAME = "ADMIN";
  public static final String REQUESTER_NAME = "REQUESTER";
  public static final String STEWARD_NAME = "STEWARD";

  /**
   * What these assigned roles allow: an administrator may do what every other role may (ADR-0009, amendment 2026-12-23).
   * Nobody decides their own work, an administrator included: that is checked where the decision is taken.
   */
  public static Set<Role> effective(Collection<Role> assigned) {
    return assigned.contains(ADMIN) ? EnumSet.allOf(Role.class) : assigned.isEmpty() ? EnumSet.noneOf(Role.class) : EnumSet.copyOf(assigned);
  }
}
