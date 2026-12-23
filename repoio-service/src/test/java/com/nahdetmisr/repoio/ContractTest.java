package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;
import com.nahdetmisr.repoio.auth.AuthResource;
import com.nahdetmisr.repoio.entities.EntityResource;
import com.nahdetmisr.repoio.golden.GoldenRecordResource;
import com.nahdetmisr.repoio.stewardship.PairResource;
import com.nahdetmisr.repoio.stewardship.QuarantineResource;
import com.nahdetmisr.repoio.audit.AuditResource;
import com.nahdetmisr.repoio.repositories.RepositoryResource;
import com.nahdetmisr.repoio.requests.ChangeRequestResource;
import com.nahdetmisr.repoio.users.UserResource;
import com.networknt.schema.JsonSchema;
import com.networknt.schema.JsonSchemaFactory;
import com.networknt.schema.SchemaLocation;
import com.networknt.schema.SchemaValidatorsConfig;
import com.networknt.schema.SpecVersion;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PATCH;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import java.lang.reflect.Method;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** The service matches the contract in repoio-spec: same operations, and responses valid against the schemas. */
@ExtendWith(DropwizardExtensionsSupport.class)
class ContractTest {
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.dev();

  @org.junit.jupiter.api.BeforeAll
  static void repositories() {
    Fixtures.repositories(APP.getLocalPort());
  }
  static final JsonSchemaFactory FACTORY = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012,
      b -> b.schemaMappers(m -> m.mapPrefix("https://repoio.io/schemas/", "classpath:json/schema/")));
  static final SchemaValidatorsConfig CFG = SchemaValidatorsConfig.builder().formatAssertionsEnabled(true).build();

  static JsonSchema schema(String path) {
    return FACTORY.getSchema(SchemaLocation.of("https://repoio.io/schemas/" + path), CFG);
  }

  @Test
  void everyOperationInTheOpenApiFileIsServedAndViceVersa() throws Exception {
    JsonNode api = new ObjectMapper(new YAMLFactory()).readTree(ContractTest.class.getResource("/openapi/repoio-api.yaml"));
    Set<String> spec = new TreeSet<>();
    Iterator<Map.Entry<String, JsonNode>> paths = api.path("paths").fields();
    while (paths.hasNext()) {
      Map.Entry<String, JsonNode> p = paths.next();
      for (String m : List.of("get", "post", "put", "patch", "delete")) {
        if (p.getValue().has(m)) {
          spec.add(m.toUpperCase() + " " + p.getKey());
        }
      }
    }
    Set<String> served = new TreeSet<>();
    for (Class<?> c : List.of(AuthResource.class, UserResource.class, EntityResource.class, RepositoryResource.class,
        ChangeRequestResource.class, GoldenRecordResource.class, com.nahdetmisr.repoio.golden.GoldenMapResource.class, com.nahdetmisr.repoio.golden.GoldenLinksResource.class, com.nahdetmisr.repoio.golden.RatingResource.class, PairResource.class, com.nahdetmisr.repoio.stewardship.ChainResource.class, QuarantineResource.class, AuditResource.class,
        com.nahdetmisr.repoio.modeling.SourceTableResource.class,
        com.nahdetmisr.repoio.modeling.SourceAssociationResource.class,
        com.nahdetmisr.repoio.modeling.ModelResource.class, com.nahdetmisr.repoio.modeling.FlowResource.class, com.nahdetmisr.repoio.modeling.RematchResource.class, com.nahdetmisr.repoio.modeling.RematchMoveResource.class,
        com.nahdetmisr.repoio.modeling.TrainingResource.class,
        com.nahdetmisr.repoio.modeling.ThresholdSuggestionResource.class,
        com.nahdetmisr.repoio.ui.AppStateResource.class,
        com.nahdetmisr.repoio.ui.ViewResource.class,
        com.nahdetmisr.repoio.ui.NavigationResource.class,
        com.nahdetmisr.repoio.api.ApiContractResource.class,
        com.nahdetmisr.repoio.system.SystemSettingsResource.class,
        com.nahdetmisr.repoio.refdata.RefDataResource.class,
        com.nahdetmisr.repoio.templates.TemplateResource.class,
        com.nahdetmisr.repoio.notifications.NotificationResource.class,
        com.nahdetmisr.repoio.feed.AnnouncementResource.class,
        com.nahdetmisr.repoio.feed.FeedResource.class,
        com.nahdetmisr.repoio.dq.DqTestResource.class,
        com.nahdetmisr.repoio.search.SearchResource.class,
        com.nahdetmisr.repoio.jobs.JobRunResource.class,
        com.nahdetmisr.repoio.jobs.StreamResource.class,
        com.nahdetmisr.repoio.jobs.RunLogResource.class,
        com.nahdetmisr.repoio.connections.ConnectionResource.class)) {
      String base = c.getAnnotation(Path.class).value();
      for (Method m : c.getDeclaredMethods()) {
        String verb = m.isAnnotationPresent(GET.class) ? "GET" : m.isAnnotationPresent(POST.class) ? "POST"
            : m.isAnnotationPresent(PUT.class) ? "PUT" : m.isAnnotationPresent(PATCH.class) ? "PATCH"
            : m.isAnnotationPresent(DELETE.class) ? "DELETE" : null;
        if (verb == null) {
          continue;
        }
        Path sub = m.getAnnotation(Path.class);
        String full = (base + (sub == null ? "" : (sub.value().startsWith("/") ? "" : "/") + sub.value()))
            .replaceAll("/+$", "");
        served.add(verb + " " + full);
      }
    }
    assertThat(served).isEqualTo(spec);
  }

  @Test
  void responsesMatchTheSchemas() {
    Http requester = Fixtures.user(APP.getLocalPort(), "REQUESTER");
    Http.Res created = requester.post("/api/v1/changeRequests", Map.of("type", "Create", "repository",
        "customer-master", "payload", Fixtures.validCustomer()));
    assertThat(schema("entity/changeRequest.json").validate(created.body())).isEmpty();
    Http.Res list = requester.get("/api/v1/changeRequests");
    list.body().forEach(cr -> assertThat(schema("entity/changeRequest.json").validate(cr)).isEmpty());
    Http.Res report = requester.post("/api/v1/customers/validate", Map.of("name", "x"));
    assertThat(schema("api/validationReport.json").validate(report.body())).isEmpty();
    Http.Res problem = requester.get("/api/v1/goldenRecords/customer/GR-C-000001");
    assertThat(schema("api/problem.json").validate(problem.body())).isEmpty();
    Http.Res bad = requester.post("/api/v1/changeRequests", Map.of("type", "Create", "repository",
        "customer-master", "payload", Map.of()));
    assertThat(schema("api/problem.json").validate(bad.body())).isEmpty();
    assertThat(schema("type/userRef.json").validate(requester.get("/api/v1/auth/me").body().path("user"))).isEmpty();
  }
}
