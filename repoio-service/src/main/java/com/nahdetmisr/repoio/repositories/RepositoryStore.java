package com.nahdetmisr.repoio.repositories;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;
import org.jdbi.v3.core.mapper.RowMapper;

/** The repository registry (control plane). */
public class RepositoryStore {
  public static final List<String> DOMAINS = List.of("customer", "vendor", "product", "author", "employee", "store");

  private static final RowMapper<Repository> MAP = (rs, ctx) -> new Repository(rs.getObject("id", UUID.class),
      rs.getString("name"), rs.getString("domain"), rs.getString("display_name"), rs.getString("display_name_ar"),
      rs.getString("id_prefix"), rs.getString("status"));

  private final Jdbi jdbi;

  public RepositoryStore(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  public List<Repository> list(String domain) {
    return jdbi.withHandle(h -> h.createQuery("SELECT * FROM repository WHERE (CAST(:d AS text) IS NULL OR domain = CAST(:d AS text)) ORDER BY name")
        .bind("d", domain).map(MAP).list());
  }

  public Optional<Repository> byName(String name) {
    return jdbi.withHandle(h -> h.createQuery("SELECT * FROM repository WHERE name = :n").bind("n", name).map(MAP).findOne());
  }

  public Optional<Repository> byId(UUID id) {
    return jdbi.withHandle(h -> h.createQuery("SELECT * FROM repository WHERE id = :id").bind("id", id).map(MAP).findOne());
  }
}
