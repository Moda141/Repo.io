package com.nahdetmisr.repoio.repositories;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;
import org.jdbi.v3.core.mapper.RowMapper;

/** The repository registry (control plane). */
public class RepositoryStore {
  public static final List<String> DOMAINS = com.nahdetmisr.repoio.entities.Domains.NAMES;

  private static final RowMapper<Repository> MAP = (rs, ctx) -> new Repository(rs.getObject("id", UUID.class),
      rs.getString("name"), rs.getString("domain"), rs.getString("display_name"), rs.getString("display_name_ar"),
      rs.getString("id_prefix"), rs.getString("status"), rs.getObject("model_id", UUID.class), rs.getString("owner"),
      owners(rs.getArray("owners")), rs.getString("description"), rs.getObject("created_at", OffsetDateTime.class));

  private static List<String> owners(java.sql.Array a) throws java.sql.SQLException {
    return a == null ? List.of() : List.of((String[]) a.getArray());
  }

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

  /** By id or by name: the console links use either. */
  public Optional<Repository> find(String idOrName) {
    try {
      return byId(UUID.fromString(idOrName));
    } catch (IllegalArgumentException e) {
      return byName(idOrName);
    }
  }

  /** Usernames among these that are active users of the platform. */
  public List<String> activeUsers(List<String> usernames) {
    return jdbi.withHandle(h -> h.createQuery("SELECT username FROM app_user WHERE active AND username = ANY(:u) ORDER BY username")
        .bind("u", usernames.toArray(new String[0])).mapTo(String.class).list());
  }

  public Repository create(String name, String domain, String displayName, String displayNameAr, String prefix,
      String creator, List<String> owners, String description) {
    UUID id = UUID.randomUUID();
    jdbi.useTransaction(h -> {
      h.createUpdate("INSERT INTO repository (id, name, domain, display_name, display_name_ar, id_prefix, status, owner, owners, description) "
          + "VALUES (:id, :n, :d, :dn, :da, :p, 'draft', :o, :os, :desc)")
          .bind("id", id).bind("n", name).bind("d", domain).bind("dn", displayName).bind("da", displayNameAr)
          .bind("p", prefix).bind("o", owners.get(0)).bind("os", owners.toArray(new String[0])).bind("desc", description).execute();
      h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'repository', :t, 'create', :x)")
          .bind("a", creator).bind("t", name).bind("x", "domain " + domain + "; owners " + String.join(", ", owners)).execute();
    });
    return byId(id).orElseThrow();
  }
}
