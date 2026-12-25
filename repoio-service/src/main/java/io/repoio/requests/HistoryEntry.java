package io.repoio.requests;

import io.repoio.api.UserRef;
import java.time.OffsetDateTime;

/** One transition of a change request (append-only). */
public record HistoryEntry(OffsetDateTime at, UserRef actor, String fromState, String toState, String comment) {}
