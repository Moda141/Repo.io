package com.nahdetmisr.repoio.requests;

import com.nahdetmisr.repoio.api.UserRef;
import java.time.OffsetDateTime;

/** One transition of a change request (append-only). */
public record HistoryEntry(OffsetDateTime at, UserRef actor, String fromState, String toState, String comment) {}
