package com.nahdetmisr.repoio;

import com.fasterxml.jackson.databind.SerializationFeature;
import com.nahdetmisr.repoio.api.ProblemExceptionMapper;
import com.nahdetmisr.repoio.auth.AuthFilter;
import com.nahdetmisr.repoio.auth.AuthResource;
import com.nahdetmisr.repoio.auth.BootstrapAdmin;
import com.nahdetmisr.repoio.auth.PasswordHasher;
import com.nahdetmisr.repoio.auth.SessionService;
import com.nahdetmisr.repoio.customers.CustomerResource;
import com.nahdetmisr.repoio.customers.CustomerValidator;
import com.nahdetmisr.repoio.db.Migrations;
import com.nahdetmisr.repoio.db.DatabaseHealthCheck;
import com.nahdetmisr.repoio.golden.GoldenRecordResource;
import com.nahdetmisr.repoio.repositories.RepositoryResource;
import com.nahdetmisr.repoio.repositories.RepositoryStore;
import com.nahdetmisr.repoio.requests.ChangeRequestResource;
import com.nahdetmisr.repoio.requests.ChangeRequestService;
import com.nahdetmisr.repoio.requests.ChangeRequestStore;
import com.nahdetmisr.repoio.users.UserImporter;
import com.nahdetmisr.repoio.users.UserResource;
import com.nahdetmisr.repoio.users.UserStore;
import io.dropwizard.configuration.EnvironmentVariableSubstitutor;
import io.dropwizard.configuration.SubstitutingSourceProvider;
import io.dropwizard.core.Application;
import io.dropwizard.core.setup.Bootstrap;
import io.dropwizard.core.setup.Environment;
import io.dropwizard.jdbi3.JdbiFactory;
import java.time.Clock;
import org.glassfish.jersey.server.filter.RolesAllowedDynamicFeature;
import org.jdbi.v3.core.Jdbi;

/** Repo.io backend entry point (M1 slice 1: sign-in, users, repositories, customer validation, change requests). */
public class RepoioApplication extends Application<RepoioConfiguration> {

  public static void main(String[] args) throws Exception {
    new RepoioApplication().run(args);
  }

  @Override
  public String getName() {
    return "repoio";
  }

  @Override
  public void initialize(Bootstrap<RepoioConfiguration> bootstrap) {
    // Strict: a missing variable without a default stops the start-up instead of running half configured.
    bootstrap.setConfigurationSourceProvider(new SubstitutingSourceProvider(
        bootstrap.getConfigurationSourceProvider(), new EnvironmentVariableSubstitutor(true)));
  }

  @Override
  public void run(RepoioConfiguration config, Environment env) {
    env.getObjectMapper().disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    Migrations.migrate(config.getDataSourceFactory());
    Jdbi jdbi = new JdbiFactory().build(env, config.getDataSourceFactory(), "postgresql");
    Clock clock = Clock.systemUTC();

    PasswordHasher hasher = new PasswordHasher();
    UserStore users = new UserStore(jdbi);
    SessionService sessions = new SessionService(jdbi, config.getSession(), clock);
    new BootstrapAdmin(users, hasher, config.isDev()).run(config.getBootstrapAdminPassword());

    CustomerValidator customers = new CustomerValidator(env.getObjectMapper());
    RepositoryStore repositories = new RepositoryStore(jdbi);
    ChangeRequestService requests = new ChangeRequestService(new ChangeRequestStore(jdbi, env.getObjectMapper()), repositories, customers, clock);

    env.jersey().register(new AuthFilter(sessions, users, config.isDev()));
    env.jersey().register(RolesAllowedDynamicFeature.class);
    env.jersey().register(new ProblemExceptionMapper());

    env.jersey().register(new AuthResource(users, sessions, hasher, config.isDev()));
    env.jersey().register(new UserResource(users, new UserImporter(users, hasher), hasher, sessions));
    env.jersey().register(new CustomerResource(customers));
    env.jersey().register(new RepositoryResource(repositories));
    env.jersey().register(new ChangeRequestResource(requests));
    env.jersey().register(new GoldenRecordResource(new com.nahdetmisr.repoio.golden.GoldenStore(config.getTrinoUrl())));

    env.healthChecks().register("database", new DatabaseHealthCheck(jdbi));
  }
}
