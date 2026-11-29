package com.nahdetmisr.repoio.db;

import com.codahale.metrics.health.HealthCheck;
import org.jdbi.v3.core.Jdbi;

/** Healthy when the control-plane database answers and the M1 migration has been applied. */
public class DatabaseHealthCheck extends HealthCheck {
  private final Jdbi jdbi;

  public DatabaseHealthCheck(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  @Override
  protected Result check() {
    Integer applied = jdbi.withHandle(h -> h.createQuery(
            "SELECT count(*) FROM flyway_schema_history WHERE success")
        .mapTo(Integer.class).one());
    return applied != null && applied > 0 ? Result.healthy("migrations applied: " + applied)
        : Result.unhealthy("no migration applied");
  }
}
