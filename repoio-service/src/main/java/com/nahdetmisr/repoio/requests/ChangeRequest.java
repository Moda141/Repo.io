package com.nahdetmisr.repoio.requests;

import com.fasterxml.jackson.databind.JsonNode;
import com.nahdetmisr.repoio.api.UserRef;
import java.time.OffsetDateTime;
import java.util.UUID;

/** A change request as the API returns it (json/schema/entity/changeRequest.json). */
public record ChangeRequest(UUID id, String crNumber, String type, String domain, String repository,
    String masterId, Long baseVersion, UserRef requester, String priority, String state, JsonNode payload,
    String reason, String template, Integer templateVersion, JsonNode custom, String notDuplicate, int version, OffsetDateTime createdAt, OffsetDateTime updatedAt) {}
