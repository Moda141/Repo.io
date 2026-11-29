package com.nahdetmisr.repoio;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.UUID;
import org.testcontainers.containers.PostgreSQLContainer;

/** One real Postgres 15 for all integration tests (CLAUDE.md rule 2: no mocks). */
public final class TestDb {
  public static final PostgreSQLContainer<?> PG = new PostgreSQLContainer<>("postgres:15.10");

  static {
    PG.start();
  }

  private TestDb() {}

  /** A new, empty database in the same server, for tests that need a first start. */
  public static String freshDatabase() {
    String name = "fresh_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    try (Connection c = DriverManager.getConnection(PG.getJdbcUrl(), PG.getUsername(), PG.getPassword());
        Statement s = c.createStatement()) {
      s.execute("CREATE DATABASE " + name);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
    return PG.getJdbcUrl().replaceAll("/[^/?]+(\\?|$)", "/" + name + "$1");
  }
}
