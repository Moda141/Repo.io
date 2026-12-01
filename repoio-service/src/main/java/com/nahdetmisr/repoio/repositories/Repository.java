package com.nahdetmisr.repoio.repositories;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/** A repository of golden records inside a domain (ADR-0001). Draft until a model is published into it. */
public record Repository(UUID id, String name, String domain, String displayName, String displayNameAr,
    String idPrefix, String status, UUID modelId, String owner, List<String> owners, String description,
    OffsetDateTime createdAt) {}
