package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.node.ArrayNode;
import java.util.Set;
import java.util.concurrent.CompletableFuture;

/**
 * Read access to the lake (Iceberg through Trino): what the service's reads depend on, so a resource or a read can be
 * tested and the engine replaced without touching them (CLAUDE.md rule 18). GoldenStore is the Trino implementation,
 * with its result cache and timing.
 */
public interface Lake {
  /** Whether a lake is configured; without one, reads that need it answer empty or 503. */
  boolean configured();

  /** Runs a read on the request's thread pool, side by side with the request's other reads. */
  CompletableFuture<ArrayNode> async(String sql, Object... params);

  /** As async, reading the named columns as JSON. */
  CompletableFuture<ArrayNode> async(Set<String> json, String sql, Object... params);

  /** Runs a read and waits for it. */
  ArrayNode query(String sql, Object... params);

  /** As query, reading the named columns as JSON. */
  ArrayNode query(Set<String> json, String sql, Object... params);
}
