package com.nahdetmisr.repoio.connections;

import java.util.Map;

/**
 * Where connection credentials live (ADR-0030, CLAUDE.md rule 13): never in a database. OpenBao on Local Docker and
 * the trial VM; Azure Key Vault in production, behind the same interface.
 */
public interface SecretStore {
  /** Whether the store is configured; without it a connection cannot be saved or tested. */
  boolean available();

  void put(String ref, Map<String, String> values);

  /** The values under the reference, or an empty map when there are none. */
  Map<String, String> get(String ref);

  void delete(String ref);
}
