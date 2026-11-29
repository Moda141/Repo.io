package com.nahdetmisr.repoio.db;

import io.dropwizard.db.DataSourceFactory;
import org.flywaydb.core.Flyway;

/** Applies the forward-only control-plane migrations (bootstrap/sql/migrations/flyway) at start-up. */
public final class Migrations {
  private Migrations() {}

  public static void migrate(DataSourceFactory db) {
    Flyway.configure()
        .dataSource(db.getUrl(), db.getUser(), db.getPassword())
        .locations("classpath:db/migration")
        .validateMigrationNaming(true)
        .load()
        .migrate();
  }
}
