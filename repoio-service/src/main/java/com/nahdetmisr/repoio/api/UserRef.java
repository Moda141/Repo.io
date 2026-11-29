package com.nahdetmisr.repoio.api;

import java.util.UUID;

/** A reference to a user (json/schema/type/userRef.json). */
public record UserRef(UUID id, String username, String displayName) {}
