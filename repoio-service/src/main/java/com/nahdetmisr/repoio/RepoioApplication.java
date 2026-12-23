package com.nahdetmisr.repoio;

import com.fasterxml.jackson.databind.SerializationFeature;
import com.nahdetmisr.repoio.api.ProblemExceptionMapper;
import com.nahdetmisr.repoio.auth.AuthFilter;
import com.nahdetmisr.repoio.auth.AuthResource;
import com.nahdetmisr.repoio.auth.BootstrapAdmin;
import com.nahdetmisr.repoio.auth.PasswordHasher;
import com.nahdetmisr.repoio.auth.SessionService;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.entities.EntityResource;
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

/** Repo.io backend entry point (sign-in, users, repositories, entity validation for every domain, change requests, golden reads). */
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
    var settings = new com.nahdetmisr.repoio.system.SystemSettings(jdbi, config.getSession());
    SessionService sessions = new SessionService(jdbi, settings, clock);
    new BootstrapAdmin(users, hasher, config.isDev()).run(config.getBootstrapAdminPassword());

    Domains domains = new Domains(env.getObjectMapper());
    RepositoryStore repositories = new RepositoryStore(jdbi);
    com.nahdetmisr.repoio.golden.GoldenStore golden = new com.nahdetmisr.repoio.golden.GoldenStore(config.getTrinoUrl());
    com.nahdetmisr.repoio.modeling.Catalogue catalogue = new com.nahdetmisr.repoio.modeling.Catalogue();
    com.nahdetmisr.repoio.modeling.ModelAttributes attributes = new com.nahdetmisr.repoio.modeling.ModelAttributes(jdbi, catalogue, domains, golden);
    var refdata = new com.nahdetmisr.repoio.refdata.RefStore(jdbi);
    var templateStore = new com.nahdetmisr.repoio.templates.TemplateStore(jdbi);
    var templates = new com.nahdetmisr.repoio.templates.TemplateService(templateStore, repositories, attributes, refdata,
        new com.nahdetmisr.repoio.templates.DuplicateCheck(golden, attributes));
    ChangeRequestStore requestStore = new ChangeRequestStore(jdbi, env.getObjectMapper());
    ChangeRequestService requests = new ChangeRequestService(requestStore, repositories, domains, templates, clock);

    env.jersey().register(new com.nahdetmisr.repoio.api.ServerTimingFilter());
    env.jersey().register(new com.nahdetmisr.repoio.api.SearchBodyFilter());
    env.jersey().register(new AuthFilter(sessions, users, config.isDev()));
    env.jersey().register(RolesAllowedDynamicFeature.class);
    env.jersey().register(new ProblemExceptionMapper());

    env.jersey().register(new AuthResource(users, sessions, hasher, config.isDev()));
    env.jersey().register(new UserResource(users, new UserImporter(users, hasher), hasher, sessions));
    env.jersey().register(new com.nahdetmisr.repoio.system.SystemSettingsResource(jdbi, settings));
    env.jersey().register(new com.nahdetmisr.repoio.refdata.RefDataResource(refdata));
    env.jersey().register(new com.nahdetmisr.repoio.templates.TemplateResource(templateStore, templates));
    env.jersey().register(new com.nahdetmisr.repoio.dq.DqTestResource(new com.nahdetmisr.repoio.dq.DqTestStore(jdbi), new com.nahdetmisr.repoio.dq.DqRecords(golden,
        attributes, jdbi, new com.nahdetmisr.repoio.dq.DqEvaluator.Http(config.getDqPreviewUrl())), attributes, refdata, settings));
    env.jersey().register(new com.nahdetmisr.repoio.search.SearchResource(new com.nahdetmisr.repoio.search.CatalogSearch(jdbi),
        new com.nahdetmisr.repoio.search.GoldenSearch(new com.nahdetmisr.repoio.search.OpenSearchIndex(config.getSearchUrl()), attributes::published)));
    env.jersey().register(new EntityResource(domains));
    env.jersey().register(new RepositoryResource(repositories, domains, attributes));
    // modeling, split by responsibility (CLAUDE.md rule 18): source tables, models, flows
    env.jersey().register(new com.nahdetmisr.repoio.modeling.SourceTableResource(jdbi, catalogue, golden));
    env.jersey().register(new com.nahdetmisr.repoio.modeling.SourceAssociationResource(jdbi, catalogue, golden));
    env.jersey().register(new com.nahdetmisr.repoio.modeling.ModelResource(jdbi, repositories, catalogue, golden));
    env.jersey().register(new com.nahdetmisr.repoio.modeling.FlowResource(jdbi, repositories, catalogue));
    env.jersey().register(new com.nahdetmisr.repoio.modeling.RematchResource(jdbi));
    env.jersey().register(new com.nahdetmisr.repoio.modeling.RematchMoveResource(jdbi, new com.nahdetmisr.repoio.modeling.RematchMoves(golden)));
    env.jersey().register(new com.nahdetmisr.repoio.modeling.TrainingResource(jdbi));
    env.jersey().register(new com.nahdetmisr.repoio.modeling.ThresholdSuggestionResource(jdbi));
    env.jersey().register(new com.nahdetmisr.repoio.ui.AppStateResource(jdbi));
    env.jersey().register(new com.nahdetmisr.repoio.ui.ViewResource(jdbi));
    env.jersey().register(new com.nahdetmisr.repoio.ui.NavigationResource());
    env.jersey().register(new com.nahdetmisr.repoio.api.ApiContractResource());
    env.jersey().register(new ChangeRequestResource(requests, new com.nahdetmisr.repoio.requests.RequestComments(jdbi)));
    env.jersey().register(new com.nahdetmisr.repoio.feed.AnnouncementResource(new com.nahdetmisr.repoio.feed.AnnouncementStore(jdbi)));
    env.jersey().register(new com.nahdetmisr.repoio.feed.FeedResource(new com.nahdetmisr.repoio.feed.FeedStore(jdbi), new com.nahdetmisr.repoio.feed.Discussion(jdbi),
        new com.nahdetmisr.repoio.feed.FollowedRecords(golden, Domains.NAMES, attributes::golden)));
    env.jersey().register(new com.nahdetmisr.repoio.notifications.NotificationResource(new com.nahdetmisr.repoio.notifications.NotificationStore(jdbi)));
    env.jersey().register(new GoldenRecordResource(golden, attributes));
    env.jersey().register(new com.nahdetmisr.repoio.golden.GoldenMapResource(golden, attributes));
    env.jersey().register(new com.nahdetmisr.repoio.golden.RatingResource(golden, attributes, requestStore::openOn));
    env.jersey().register(new com.nahdetmisr.repoio.golden.GoldenLinksResource(golden, attributes));
    env.jersey().register(new com.nahdetmisr.repoio.jobs.StreamResource(new com.nahdetmisr.repoio.jobs.StreamStatus(jdbi), golden));
    var airflow = new com.nahdetmisr.repoio.jobs.Airflow(config.getAirflowApiUrl(), config.getAirflowUser(), config.getAirflowPassword());
    env.jersey().register(new com.nahdetmisr.repoio.jobs.JobRunResource(jdbi, airflow));
    env.jersey().register(new com.nahdetmisr.repoio.jobs.RunLogResource(airflow));
    env.jersey().register(new com.nahdetmisr.repoio.stewardship.PairResource(golden, domains, jdbi, attributes));
    env.jersey().register(new com.nahdetmisr.repoio.stewardship.ChainResource(golden, jdbi, attributes));
    env.jersey().register(new com.nahdetmisr.repoio.stewardship.QuarantineResource(golden, domains, jdbi, attributes));
    env.jersey().register(new com.nahdetmisr.repoio.audit.AuditResource(jdbi));
    env.jersey().register(new com.nahdetmisr.repoio.connections.ConnectionResource(jdbi,
        new com.nahdetmisr.repoio.connections.OpenBaoSecretStore(config.getSecretsUrl(), config.getSecretsMount(), config.getSecretsTokenFile()),
        config.getC4cCaCertificate()));

    env.healthChecks().register("database", new DatabaseHealthCheck(jdbi));
  }
}
