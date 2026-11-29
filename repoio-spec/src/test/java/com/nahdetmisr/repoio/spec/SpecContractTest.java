package com.nahdetmisr.repoio.spec;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;
import com.networknt.schema.JsonSchema;
import com.networknt.schema.PathType;
import com.networknt.schema.JsonSchemaFactory;
import com.networknt.schema.SchemaLocation;
import com.networknt.schema.SchemaValidatorsConfig;
import com.networknt.schema.SpecVersion;
import com.networknt.schema.ValidationMessage;
import java.io.InputStream;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/** The contract files are well formed, their references resolve, and the Customer schema accepts and rejects what it should. */
class SpecContractTest {
  private static final ObjectMapper JSON = new ObjectMapper();
  private static final JsonSchemaFactory FACTORY = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012,
      b -> b.schemaMappers(m -> m.mapPrefix("https://repoio.io/schemas/", "classpath:json/schema/")));
  private static final SchemaValidatorsConfig CONFIG = SchemaValidatorsConfig.builder().formatAssertionsEnabled(true).pathType(PathType.JSON_PATH).build();

  private static JsonSchema customer() {
    return FACTORY.getSchema(SchemaLocation.of("https://repoio.io/schemas/entity/customer.json"), CONFIG);
  }

  private static ObjectNode example() throws Exception {
    try (InputStream in = SpecContractTest.class.getResourceAsStream("/examples/customer-valid.json")) {
      return (ObjectNode) JSON.readTree(in);
    }
  }

  @Test
  void everySchemaFileIsJsonWithAnId() throws Exception {
    URL root = SpecContractTest.class.getResource("/json/schema");
    assertThat(root).isNotNull();
    List<Path> files = new ArrayList<>();
    try (Stream<Path> s = Files.walk(Path.of(root.toURI()))) {
      s.filter(p -> p.toString().endsWith(".json")).forEach(files::add);
    }
    assertThat(files).isNotEmpty();
    for (Path f : files) {
      JsonNode n = JSON.readTree(f.toFile());
      assertThat(n.path("$id").asText()).as(f.toString()).startsWith("https://repoio.io/schemas/");
    }
  }

  @Test
  void validCustomerPasses() throws Exception {
    assertThat(customer().validate(example())).isEmpty();
  }

  @Test
  void missingRequiredFieldsFail() throws Exception {
    ObjectNode c = example();
    c.remove("name");
    c.remove("salesAreas");
    Set<ValidationMessage> errs = customer().validate(c);
    assertThat(errs).extracting(ValidationMessage::getProperty).contains("name", "salesAreas");
  }

  @Test
  void badPhoneTaxAndNationalIdFail() throws Exception {
    ObjectNode c = example();
    c.put("mobile1", "12345");
    c.put("taxNumber", "12");
    c.put("nationalId", "1234");
    assertThat(customer().validate(c)).extracting(m -> m.getInstanceLocation().toString())
        .contains("$.mobile1", "$.taxNumber", "$.nationalId");
  }

  @Test
  void salesAreaNeedsItsKeysAndNoUnknownFields() throws Exception {
    ObjectNode c = example();
    ((ObjectNode) c.withArray("salesAreas").get(1)).remove("division");
    c.put("favouriteColour", "blue");
    Set<ValidationMessage> errs = customer().validate(c);
    assertThat(errs).extracting(ValidationMessage::getType).contains("required", "additionalProperties");
  }

  @Test
  void openApiParsesAndItsFileReferencesExist() throws Exception {
    ObjectMapper yaml = new ObjectMapper(new YAMLFactory());
    URL api = SpecContractTest.class.getResource("/openapi/repoio-api.yaml");
    assertThat(api).isNotNull();
    JsonNode doc = yaml.readTree(api);
    assertThat(doc.path("openapi").asText()).isEqualTo("3.1.0");
    assertThat(doc.path("paths").size()).isGreaterThan(10);
    List<String> refs = new ArrayList<>();
    collectRefs(doc, refs);
    Path base = Path.of(api.toURI()).getParent();
    for (String r : refs) {
      if (r.startsWith("#")) {
        String[] parts = r.substring(2).split("/");
        JsonNode n = doc;
        for (String p : parts) {
          n = n.path(p);
        }
        assertThat(n.isMissingNode()).as("local ref " + r).isFalse();
      } else {
        assertThat(Files.exists(base.resolve(r).normalize())).as("file ref " + r).isTrue();
      }
    }
  }

  private static void collectRefs(JsonNode n, List<String> out) {
    if (n.isObject()) {
      Iterator<Map.Entry<String, JsonNode>> it = n.fields();
      while (it.hasNext()) {
        Map.Entry<String, JsonNode> e = it.next();
        if ("$ref".equals(e.getKey())) {
          out.add(e.getValue().asText());
        } else {
          collectRefs(e.getValue(), out);
        }
      }
    } else if (n.isArray()) {
      n.forEach(x -> collectRefs(x, out));
    }
  }
}
