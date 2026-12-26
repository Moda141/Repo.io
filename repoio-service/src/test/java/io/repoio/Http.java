package io.repoio;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;
import java.util.Optional;

/** A small HTTP client for the integration tests; keeps the session cookie of one user. */
public class Http {
  public static final ObjectMapper JSON = new ObjectMapper();
  private static final HttpClient CLIENT = HttpClient.newHttpClient();

  private final String base;
  private String cookie;

  public Http(int port) {
    this.base = "http://localhost:" + port;
  }

  public record Res(int status, JsonNode body, HttpResponse<String> raw) {
    public Optional<String> header(String name) {
      return raw.headers().firstValue(name);
    }

    public String code() {
      return body == null ? null : body.path("code").asText(null);
    }
  }

  public String cookie() {
    return cookie;
  }

  public Http withCookie(String c) {
    this.cookie = c;
    return this;
  }

  public Res signIn(String user, String password) {
    Res r = post("/api/v1/auth/signin", Map.of("username", user, "password", password));
    r.header("Set-Cookie").ifPresent(c -> cookie = c.split(";", 2)[0]);
    return r;
  }

  /** A sign-in as the platform's proxies pass it on, from this address. */
  public Res signInFrom(String address, String user, String password) {
    Res r = post("/api/v1/auth/signin", Map.of("username", user, "password", password), Map.of("X-Forwarded-For", address + ", 172.18.0.9"));
    r.header("Set-Cookie").ifPresent(c -> cookie = c.split(";", 2)[0]);
    return r;
  }

  public Res get(String path) {
    return send(HttpRequest.newBuilder(URI.create(base + path)).GET(), Map.of());
  }

  public Res post(String path, Object body) {
    return post(path, body, Map.of());
  }

  public Res post(String path, Object body, Map<String, String> headers) {
    return send(HttpRequest.newBuilder(URI.create(base + path)).header("Content-Type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(json(body))), headers);
  }

  public Res patch(String path, Object body, Map<String, String> headers) {
    return send(HttpRequest.newBuilder(URI.create(base + path)).header("Content-Type", "application/json")
        .method("PATCH", HttpRequest.BodyPublishers.ofString(json(body))), headers);
  }

  public Res put(String path, Object body) {
    return send(HttpRequest.newBuilder(URI.create(base + path)).header("Content-Type", "application/json")
        .PUT(HttpRequest.BodyPublishers.ofString(json(body))), Map.of());
  }

  public Res delete(String path) {
    return send(HttpRequest.newBuilder(URI.create(base + path)).DELETE(), Map.of());
  }

  public Res upload(String path, byte[] file, String contentType) {
    return send(HttpRequest.newBuilder(URI.create(base + path)).header("Content-Type", contentType)
        .POST(HttpRequest.BodyPublishers.ofByteArray(file)), Map.of());
  }

  /** A download's bytes. */
  public byte[] bytes(String path) {
    try {
      HttpResponse<byte[]> r = CLIENT.send(HttpRequest.newBuilder(URI.create(base + path)).GET().header("Cookie", cookie == null ? "" : cookie).build(),
          HttpResponse.BodyHandlers.ofByteArray());
      if (r.statusCode() != 200) {
        throw new IllegalStateException(path + " answered " + r.statusCode());
      }
      return r.body();
    } catch (java.io.IOException | InterruptedException e) {
      throw new IllegalStateException(e);
    }
  }

  private Res send(HttpRequest.Builder b, Map<String, String> headers) {
    if (cookie != null) {
      b.header("Cookie", cookie);
    }
    headers.forEach(b::header);
    try {
      HttpResponse<String> r = CLIENT.send(b.build(), HttpResponse.BodyHandlers.ofString());
      JsonNode body = r.body() == null || r.body().isBlank() ? null : JSON.readTree(r.body());
      return new Res(r.statusCode(), body, r);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  private static String json(Object o) {
    try {
      return o == null ? "" : o instanceof String s ? s : JSON.writeValueAsString(o);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }
}
