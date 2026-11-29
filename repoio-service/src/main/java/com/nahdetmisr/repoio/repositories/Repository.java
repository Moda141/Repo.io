package com.nahdetmisr.repoio.repositories;

import java.util.UUID;

/** A repository of golden records inside a domain (ADR-0001). */
public record Repository(UUID id, String name, String domain, String displayName, String displayNameAr,
    String idPrefix, String status) {}
