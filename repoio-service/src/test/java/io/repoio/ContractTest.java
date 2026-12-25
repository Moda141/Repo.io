package io.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;
import io.repoio.auth.AuthResource;
import io.repoio.entities.EntityResource;
import io.repoio.golden.GoldenRecordResource;
import io.repoio.stewardship.PairResource;
import io.repoio.stewardship.QuarantineResource;
import io.repoio.audit.AuditResource;
import io.repoio.repositories.RepositoryResource;
import io.repoio.requests.ChangeRequestResource;
import io.repoio.users.UserResource;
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
        ChangeRequestResource.class, GoldenRecordResource.class, io.repoio.golden.GoldenMapResource.class, io.repoio.golden.GoldenLinksResource.class, io.repoio.golden.RatingResource.class, PairResource.class, io.repoio.stewardship.ChainResource.class, QuarantineResource.class, AuditResource.class,
        io.repoio.modeling.SourceTableResource.class,
        io.repoio.modeling.SourceAssociationResource.class,
        io.repoio.modeling.ModelResource.class, io.repoio.modeling.FlowResource.class, io.repoio.modeling.RematchResource.class, io.repoio.modeling.RematchMoveResource.class,
        io.repoio.modeling.TrainingResource.class,
        io.repoio.modeling.ThresholdSuggestionResource.class,
        io.repoio.ui.AppStateResource.class,
        io.repoio.ui.ViewResource.class,
        io.repoio.ui.NavigationResource.class,
        io.repoio.api.ApiContractResource.class,
        io.repoio.system.SystemSettingsResource.class,
        io.repoio.refdata.RefDataResource.class,
        io.repoio.templates.TemplateResource.class,
        io.repoio.notifications.NotificationResource.class,
        io.repoio.feed.AnnouncementResource.class,
        io.repoio.feed.FeedResource.class,
        io.repoio.dq.DqTestResource.class,
        io.repoio.search.SearchResource.class,
        io.repoio.jobs.JobRunResource.class,
        io.repoio.jobs.StreamResource.class,
        io.repoio.jobs.RunLogResource.class,
        io.repoio.connections.ConnectionResource.class)) {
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
