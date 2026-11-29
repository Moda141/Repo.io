package com.nahdetmisr.repoio.auth;

/** Roles of M1 slice 1. Role → domain grants and the full role catalog arrive with M5 (ADR-0009). */
public enum Role {
  ADMIN, REQUESTER, STEWARD;

  public static final String ADMIN_NAME = "ADMIN";
  public static final String REQUESTER_NAME = "REQUESTER";
  public static final String STEWARD_NAME = "STEWARD";
}
