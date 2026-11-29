package com.nahdetmisr.repoio;

import io.dropwizard.testing.ConfigOverride;
import io.dropwizard.testing.ResourceHelpers;
import io.dropwizard.testing.junit5.DropwizardAppExtension;

/** Starts the real service against the test Postgres. */
public final class AppTestBase {
  private AppTestBase() {}

  public static DropwizardAppExtension<RepoioConfiguration> app(String jdbcUrl, String environment,
      String bootstrapPassword) {
    return new DropwizardAppExtension<>(RepoioApplication.class, ResourceHelpers.resourceFilePath("test-config.yml"),
        ConfigOverride.config("database.url", () -> jdbcUrl == null ? TestDb.PG.getJdbcUrl() : jdbcUrl),
        ConfigOverride.config("database.user", TestDb.PG::getUsername),
        ConfigOverride.config("database.password", TestDb.PG::getPassword),
        ConfigOverride.config("environment", environment),
        ConfigOverride.config("bootstrapAdminPassword", bootstrapPassword));
  }

  public static DropwizardAppExtension<RepoioConfiguration> dev() {
    return app(null, "dev", "admin");
  }
}
