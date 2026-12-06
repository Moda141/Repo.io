package com.nahdetmisr.repoio.connections;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * OpenBao KV v2 (API-compatible with HashiCorp Vault) at {@code <address>/v1/<mount>/data/<ref>}. The service's token
 * is read from a file that the OpenBao init step writes (never an environment value in a database or a log).
 */
public class OpenBaoSecretStore implements SecretStore {
  private static final ObjectMapper M = new ObjectMapper();
  private static final Pattern REF = Pattern.compile("^[a-z0-9][a-z0-9/_-]{0,120}$");

  private final String address;
  private final String mount;
  private final Path tokenFile;
  private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
      .connectTimeout(Duration.ofSeconds(5)).build();

  public OpenBaoSecretStore(String address, String mount, String tokenFile) {
    this.address = address == null ? "" : address.trim().replaceAll("/+$", "");
    this.mount = mount == null || mount.isBlank() ? "repoio" : mount.trim();
    this.tokenFile = tokenFile == null || tokenFile.isBlank() ? null : Path.of(tokenFile.trim());
  }

  @Override
  public boolean available() {
    return !address.isEmpty() && tokenFile != null && Files.isReadable(tokenFile);
  }

  @Override
  public void put(String ref, Map<String, String> values) {
    ObjectNode body = M.createObjectNode();
    ObjectNode data = body.putObject("data");
    values.forEach(data::put);
    HttpResponse<String> r = send("POST", "/data/" + check(ref), body.toString());
    if (r.statusCode() >= 300) {
      throw new ProblemException(503, "secret_store_error", "The secret store refused the credentials (" + r.statusCode() + ").");
    }
  }

  @Override
  public Map<String, String> get(String ref) {
    HttpResponse<String> r = send("GET", "/data/" + check(ref), null);
    if (r.statusCode() == 404) {
      return Map.of();
    }
    if (r.statusCode() >= 300) {
      throw new ProblemException(503, "secret_store_error", "The secret store did not give the credentials (" + r.statusCode() + ").");
    }
    Map<String, String> out = new LinkedHashMap<>();
    try {
      JsonNode data = M.readTree(r.body()).path("data").path("data");
      data.fields().forEachRemaining(e -> out.put(e.getKey(), e.getValue().asText()));
    } catch (IOException e) {
      throw new ProblemException(503, "secret_store_error", "The secret store sent an unreadable answer.");
    }
    return out;
  }

  @Override
  public void delete(String ref) {
    HttpResponse<String> r = send("DELETE", "/metadata/" + check(ref), null);
    if (r.statusCode() >= 300 && r.statusCode() != 404) {
      throw new ProblemException(503, "secret_store_error", "The secret store did not remove the credentials (" + r.statusCode() + ").");
    }
  }

  private static String check(String ref) {
    if (ref == null || !REF.matcher(ref).matches()) {
      throw new IllegalArgumentException("Bad secret reference.");
    }
    return ref;
  }

  private HttpResponse<String> send(String method, String path, String body) {
    if (!available()) {
      throw new ProblemException(503, "secret_store_unavailable",
          "The secret store is not configured for this service (REPOIO_SECRETS_URL, REPOIO_SECRETS_TOKEN_FILE).");
    }
    try {
      String token = Files.readString(tokenFile, StandardCharsets.UTF_8).trim();
      HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(address + "/v1/" + mount + path)).timeout(Duration.ofSeconds(10))
          .header("X-Vault-Token", token).header("Accept", "application/json")
          .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
      if (body != null) {
        b.header("Content-Type", "application/json");
      }
      return http.send(b.build(), HttpResponse.BodyHandlers.ofString());
    } catch (IOException e) {
      throw new ProblemException(503, "secret_store_unreachable", "The secret store did not answer at " + address + ".");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ProblemException(503, "secret_store_unreachable", "Interrupted while calling the secret store.");
    }
  }
}
