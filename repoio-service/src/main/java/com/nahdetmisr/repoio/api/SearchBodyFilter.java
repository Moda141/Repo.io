package com.nahdetmisr.repoio.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerRequestFilter;
import jakarta.ws.rs.container.PreMatching;
import jakarta.ws.rs.ext.Provider;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.StringJoiner;

/**
 * A read whose filters may hold a name, a phone or an e-mail is sent as POST {path}:search with the filters as a JSON object,
 * so they are in no address and in no access log (openspec/changes/opaque-console-links §3). It is answered as the GET of
 * the same path: the same resource, roles and rules.
 */
@Provider
@PreMatching
public class SearchBodyFilter implements ContainerRequestFilter {
  static final String SUFFIX = ":search";
  private static final int LARGEST = 64 * 1024;
  private static final ObjectMapper M = new ObjectMapper();

  @Override
  public void filter(ContainerRequestContext ctx) throws IOException {
    String address = ctx.getUriInfo().getRequestUri().toString();
    if (!"POST".equals(ctx.getMethod()) || !address.endsWith(SUFFIX)) {
      return;
    }
    byte[] body = ctx.getEntityStream().readNBytes(LARGEST + 1);
    String query = body.length > LARGEST ? null : query(body);
    if (query == null) {
      ctx.abortWith(ProblemExceptionMapper.of(400, "bad_search", "Send the filters as a JSON object of names and values, at most 64 KB.", null));
      return;
    }
    ctx.setMethod("GET");
    ctx.setRequestUri(URI.create(address.substring(0, address.length() - SUFFIX.length()) + query));
  }

  /** ?name=value&…, a list repeating its name; null when the body is not such an object. */
  static String query(byte[] body) {
    JsonNode o;
    try {
      o = M.readTree(body);
    } catch (IOException e) {
      return null;
    }
    if (o == null || !o.isObject()) {
      return null;
    }
    StringJoiner q = new StringJoiner("&", "?", "").setEmptyValue("");
    for (var it = o.fields(); it.hasNext();) {
      var f = it.next();
      for (JsonNode v : f.getValue().isArray() ? f.getValue() : M.createArrayNode().add(f.getValue())) {
        if (v.isContainerNode()) {
          return null;
        }
        if (!v.isNull()) {
          q.add(part(f.getKey()) + "=" + part(v.asText()));
        }
      }
    }
    return q.toString();
  }

  private static String part(String s) {
    return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20");
  }
}
