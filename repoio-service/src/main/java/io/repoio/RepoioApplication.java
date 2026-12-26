package io.repoio;

import com.fasterxml.jackson.databind.SerializationFeature;
import io.repoio.api.ProblemExceptionMapper;
import io.repoio.auth.AuthFilter;
import io.repoio.auth.AuthResource;
import io.repoio.auth.BootstrapAdmin;
import io.repoio.auth.PasswordHasher;
import io.repoio.auth.SessionService;
import io.repoio.entities.Domains;
import io.repoio.entities.EntityResource;
import io.repoio.db.Migrations;
import io.repoio.db.DatabaseHealthCheck;
import io.repoio.golden.GoldenRecordResource;
import io.repoio.repositories.RepositoryResource;
import io.repoio.repositories.RepositoryStore;
import io.repoio.requests.ChangeRequestResource;
import io.repoio.requests.ChangeRequestService;
import io.repoio.requests.ChangeRequestStore;
import io.repoio.users.UserImporter;
import io.repoio.users.UserResource;
import io.repoio.users.UserStore;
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
    var settings = new io.repoio.system.SystemSettings(jdbi, config.getSession());
    SessionService sessions = new SessionService(jdbi, settings, clock);
    new BootstrapAdmin(users, hasher, config.isDev()).run(config.getBootstrapAdminPassword());

    Domains domains = new Domains(env.getObjectMapper());
    RepositoryStore repositories = new RepositoryStore(jdbi);
    io.repoio.golden.GoldenStore golden = new io.repoio.golden.GoldenStore(config.getTrinoUrl());
    io.repoio.modeling.Catalogue catalogue = new io.repoio.modeling.Catalogue();
    io.repoio.modeling.ModelAttributes attributes = new io.repoio.modeling.ModelAttributes(jdbi, catalogue, domains, golden);
    var refdata = new io.repoio.refdata.RefStore(jdbi);
    var templateStore = new io.repoio.templates.TemplateStore(jdbi);
    var templates = new io.repoio.templates.TemplateService(templateStore, repositories, attributes, refdata,
        new io.repoio.templates.DuplicateCheck(golden, attributes));
    ChangeRequestStore requestStore = new ChangeRequestStore(jdbi, env.getObjectMapper());
    ChangeRequestService requests = new ChangeRequestService(requestStore, repositories, domains, templates, clock);

    env.jersey().register(new io.repoio.api.ServerTimingFilter());
    env.jersey().register(new io.repoio.api.SearchBodyFilter());
    env.jersey().register(new AuthFilter(sessions, users, config.isDev()));
    env.jersey().register(RolesAllowedDynamicFeature.class);
    env.jersey().register(new ProblemExceptionMapper());

    env.jersey().register(new AuthResource(users, sessions, hasher, new io.repoio.auth.SignInLimits(jdbi), config.isDev()));
    env.jersey().register(new UserResource(users, new UserImporter(users, hasher), hasher, sessions));
    env.jersey().register(new io.repoio.system.SystemSettingsResource(jdbi, settings));
    env.jersey().register(new io.repoio.refdata.RefDataResource(refdata));
    env.jersey().register(new io.repoio.templates.TemplateResource(templateStore, templates));
    env.jersey().register(new io.repoio.dq.DqTestResource(new io.repoio.dq.DqTestStore(jdbi), new io.repoio.dq.DqRecords(golden,
        attributes, jdbi, new io.repoio.dq.DqEvaluator.Http(config.getDqPreviewUrl())), attributes, refdata, settings));
    env.jersey().register(new io.repoio.search.SearchResource(new io.repoio.search.CatalogSearch(jdbi),
        new io.repoio.search.GoldenSearch(new io.repoio.search.OpenSearchIndex(config.getSearchUrl()), attributes::published)));
    env.jersey().register(new EntityResource(domains));
    env.jersey().register(new RepositoryResource(repositories, domains, attributes));
    // modeling, split by responsibility (CLAUDE.md rule 18): source tables, models, flows
    env.jersey().register(new io.repoio.modeling.SourceTableResource(jdbi, catalogue, golden));
    env.jersey().register(new io.repoio.modeling.SourceAssociationResource(jdbi, catalogue, golden));
    env.jersey().register(new io.repoio.modeling.ModelResource(jdbi, repositories, catalogue, golden));
    env.jersey().register(new io.repoio.modeling.FlowResource(jdbi, repositories, catalogue));
    env.jersey().register(new io.repoio.modeling.RematchResource(jdbi));
    env.jersey().register(new io.repoio.modeling.RematchMoveResource(jdbi, new io.repoio.modeling.RematchMoves(golden)));
    env.jersey().register(new io.repoio.modeling.TrainingResource(jdbi));
    env.jersey().register(new io.repoio.modeling.ThresholdSuggestionResource(jdbi));
    env.jersey().register(new io.repoio.ui.AppStateResource(jdbi));
    env.jersey().register(new io.repoio.ui.ViewResource(jdbi));
    env.jersey().register(new io.repoio.ui.NavigationResource());
    env.jersey().register(new io.repoio.api.ApiContractResource());
    env.jersey().register(new ChangeRequestResource(requests, new io.repoio.requests.RequestComments(jdbi)));
    env.jersey().register(new io.repoio.feed.AnnouncementResource(new io.repoio.feed.AnnouncementStore(jdbi)));
    env.jersey().register(new io.repoio.feed.FeedResource(new io.repoio.feed.FeedStore(jdbi), new io.repoio.feed.Discussion(jdbi),
        new io.repoio.feed.FollowedRecords(golden, Domains.NAMES, attributes::golden)));
    env.jersey().register(new io.repoio.notifications.NotificationResource(new io.repoio.notifications.NotificationStore(jdbi)));
    env.jersey().register(new GoldenRecordResource(golden, attributes));
    env.jersey().register(new io.repoio.golden.GoldenMapResource(golden, attributes));
    env.jersey().register(new io.repoio.golden.RatingResource(golden, attributes, requestStore::openOn));
    env.jersey().register(new io.repoio.golden.GoldenLinksResource(golden, attributes));
    env.jersey().register(new io.repoio.jobs.StreamResource(new io.repoio.jobs.StreamStatus(jdbi), golden));
    var airflow = new io.repoio.jobs.Airflow(config.getAirflowApiUrl(), config.getAirflowUser(), config.getAirflowPassword());
    env.jersey().register(new io.repoio.jobs.JobRunResource(jdbi, airflow));
    env.jersey().register(new io.repoio.jobs.RunLogResource(airflow));
    env.jersey().register(new io.repoio.stewardship.PairResource(golden, domains, jdbi, attributes));
    env.jersey().register(new io.repoio.stewardship.ChainResource(golden, jdbi, attributes));
    env.jersey().register(new io.repoio.stewardship.QuarantineResource(golden, domains, jdbi, attributes));
    env.jersey().register(new io.repoio.audit.AuditResource(jdbi));
    env.jersey().register(new io.repoio.connections.ConnectionResource(jdbi,
        new io.repoio.connections.OpenBaoSecretStore(config.getSecretsUrl(), config.getSecretsMount(), config.getSecretsTokenFile()),
        config.getC4cCaCertificate()));

    env.healthChecks().register("database", new DatabaseHealthCheck(jdbi));
  }
}
