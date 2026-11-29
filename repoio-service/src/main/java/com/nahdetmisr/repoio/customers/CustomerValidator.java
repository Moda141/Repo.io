package com.nahdetmisr.repoio.customers;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.FieldError;
import com.networknt.schema.JsonSchema;
import com.networknt.schema.PathType;
import com.networknt.schema.JsonSchemaFactory;
import com.networknt.schema.SchemaLocation;
import com.networknt.schema.SchemaValidatorsConfig;
import com.networknt.schema.SpecVersion;
import com.networknt.schema.ValidationMessage;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Validates customer payloads against json/schema/entity/customer.json from repoio-spec (the contract), plus the
 * rules JSON Schema cannot express: x-repoio-unique on sales areas. Read-only fields may not be proposed.
 */
public class CustomerValidator {
  public static final String SCHEMA_ID = "https://repoio.io/schemas/entity/customer.json";
  public static final String NOT_CHECKED_REFERENCE_DATA =
      "Coded values (account type, sales organisation, territories, …) are not checked against reference data yet; "
          + "that check arrives with the reference-data slice.";

  private final ObjectMapper mapper;
  private final JsonNode schemaNode;
  private final JsonSchema full;
  private final JsonSchema partial;

  public record Report(boolean valid, List<FieldError> errors, List<String> notes) {}

  public CustomerValidator(ObjectMapper mapper) {
    this.mapper = mapper;
    JsonSchemaFactory factory = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012,
        b -> b.schemaMappers(m -> m.mapPrefix("https://repoio.io/schemas/", "classpath:json/schema/")));
    SchemaValidatorsConfig cfg = SchemaValidatorsConfig.builder().formatAssertionsEnabled(true).pathType(PathType.JSON_PATH).build();
    try (InputStream in = CustomerValidator.class.getResourceAsStream("/json/schema/entity/customer.json")) {
      if (in == null) {
        throw new IllegalStateException("customer.json is missing from the classpath (repoio-spec)");
      }
      this.schemaNode = mapper.readTree(in);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
    this.full = factory.getSchema(SchemaLocation.of(SCHEMA_ID), cfg);
    // For Change requests: the same schema without "required", under its own $id.
    ObjectNode copy = schemaNode.deepCopy();
    copy.remove("required");
    copy.put("$id", "https://repoio.io/schemas/entity/customer-partial.json");
    this.partial = factory.getSchema(copy, cfg);
  }

  /** The Customer JSON Schema as published in repoio-spec. */
  public JsonNode schema() {
    return schemaNode;
  }

  public Report validate(JsonNode payload, boolean partialPayload) {
    List<FieldError> errors = new ArrayList<>();
    if (payload == null || !payload.isObject()) {
      errors.add(new FieldError("$", "type", "The customer must be a JSON object.", "يجب أن يكون العميل كائن JSON."));
      return new Report(false, errors, List.of(NOT_CHECKED_REFERENCE_DATA));
    }
    Set<ValidationMessage> messages = (partialPayload ? partial : full).validate(payload);
    for (ValidationMessage m : messages) {
      String path = m.getInstanceLocation().toString();
      if ("required".equals(m.getType()) && m.getProperty() != null) {
        path = ("$".equals(path) ? "$" : path) + "." + m.getProperty();
      }
      errors.add(new FieldError(path, m.getType(), m.getMessage(), arabic(m.getType())));
    }
    readOnly(payload, errors);
    uniqueSalesAreas(payload, errors);
    errors.sort(Comparator.comparing(FieldError::path).thenComparing(FieldError::rule));
    return new Report(errors.isEmpty(), errors, List.of(NOT_CHECKED_REFERENCE_DATA));
  }

  private void readOnly(JsonNode payload, List<FieldError> errors) {
    Iterator<Map.Entry<String, JsonNode>> props = schemaNode.path("properties").fields();
    while (props.hasNext()) {
      Map.Entry<String, JsonNode> p = props.next();
      if (p.getValue().path("readOnly").asBoolean(false) && payload.has(p.getKey())) {
        errors.add(new FieldError("$." + p.getKey(), "readOnly", "This field is set by the platform.",
            "هذا الحقل تحدده المنصة."));
      }
    }
  }

  private void uniqueSalesAreas(JsonNode payload, List<FieldError> errors) {
    JsonNode keysNode = schemaNode.path("properties").path("salesAreas").path("x-repoio-unique");
    JsonNode areas = payload.path("salesAreas");
    if (!areas.isArray() || !keysNode.isArray()) {
      return;
    }
    List<String> keys = new ArrayList<>();
    keysNode.forEach(k -> keys.add(k.asText()));
    Set<String> seen = new HashSet<>();
    for (int i = 0; i < areas.size(); i++) {
      JsonNode a = areas.get(i);
      StringBuilder key = new StringBuilder();
      for (String k : keys) {
        key.append(a.path(k).asText("")).append('\u0001');
      }
      if (!seen.add(key.toString())) {
        errors.add(new FieldError("$.salesAreas[" + i + "]", "unique",
            "This sales area (" + String.join(", ", keys) + ") appears more than once.",
            "منطقة المبيعات هذه (مؤسسة المبيعات، قناة التوزيع، القسم) مكررة."));
      }
    }
  }

  private static String arabic(String type) {
    return switch (type == null ? "" : type) {
      case "required" -> "حقل مطلوب.";
      case "pattern" -> "الصيغة غير صحيحة.";
      case "format" -> "الصيغة غير صحيحة.";
      case "minLength" -> "القيمة أقصر من المسموح.";
      case "maxLength" -> "القيمة أطول من المسموح.";
      case "minItems" -> "أضف عنصرًا واحدًا على الأقل.";
      case "uniqueItems" -> "القيم مكررة.";
      case "additionalProperties" -> "حقل غير معروف في النموذج.";
      case "type" -> "نوع القيمة غير صحيح.";
      case "enum" -> "القيمة غير مسموح بها.";
      default -> "القيمة غير صحيحة.";
    };
  }

  public ObjectMapper mapper() {
    return mapper;
  }
}
