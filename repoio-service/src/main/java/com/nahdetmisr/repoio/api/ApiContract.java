package com.nahdetmisr.repoio.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashSet;
import java.util.Set;

/**
 * The API's contract (repoio-spec, openapi/repoio-api.yaml) as one document: the JSON Schemas it names in other files are
 * carried in its components, so a reader needs nothing else.
 */
public final class ApiContract {
  private static final URI ROOT = URI.create("/openapi/repoio-api.yaml");
  private static final ObjectMapper YAML = new ObjectMapper(new YAMLFactory());

  private final Deque<URI> open = new ArrayDeque<>();
  private final Set<URI> taken = new HashSet<>();

  private ApiContract() {}

  public static JsonNode read() {
    return new ApiContract().bundle();
  }

  private JsonNode bundle() {
    ObjectNode doc = (ObjectNode) file(ROOT);
    rewrite(doc, ROOT);
    ObjectNode schemas = doc.withObject("/components/schemas");
    while (!open.isEmpty()) {
      URI at = open.pop();
      ObjectNode schema = (ObjectNode) file(at);
      schema.remove("$schema");
      schema.remove("$id");
      rewrite(schema, at);
      schemas.set(name(at), schema);
    }
    return doc;
  }

  private void rewrite(JsonNode node, URI at) {
    if (node instanceof ObjectNode o && o.path("$ref").isTextual()) {
      o.set("$ref", TextNode.valueOf(ref(o.path("$ref").asText(), at)));
    }
    node.forEach(x -> rewrite(x, at));
  }

  private String ref(String ref, URI at) {
    int hash = ref.indexOf('#');
    String path = hash < 0 ? ref : ref.substring(0, hash), inside = hash < 0 ? "" : ref.substring(hash + 1);
    if (path.isEmpty() && at.equals(ROOT)) {
      return ref;
    }
    URI to = path.isEmpty() ? at : at.resolve(path);
    if (taken.add(to)) {
      open.push(to);
    }
    return "#/components/schemas/" + name(to) + inside;
  }

  private static String name(URI file) {
    String[] parts = file.getPath().replaceAll("\\.(json|yaml)$", "").split("/");
    return parts[parts.length - 2] + "." + parts[parts.length - 1];
  }

  private static JsonNode file(URI at) {
    try (InputStream in = ApiContract.class.getResourceAsStream(at.getPath())) {
      if (in == null) {
        throw new IllegalStateException("The contract names a missing file: " + at);
      }
      return YAML.readTree(in);  // JSON is YAML
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }
}
