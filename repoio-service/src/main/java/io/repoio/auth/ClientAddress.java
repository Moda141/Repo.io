package io.repoio.auth;

import jakarta.servlet.http.HttpServletRequest;
import java.util.regex.Pattern;

/**
 * Where a request comes from. The service is reached only through the platform's own proxies: the HTTPS edge replaces
 * X-Forwarded-For with the caller's address and the console's nginx adds the edge's, so the first entry is the caller.
 */
final class ClientAddress {
  private static final Pattern ADDRESS = Pattern.compile("[0-9a-fA-F:.]{2,45}");

  private ClientAddress() {}

  static String of(HttpServletRequest http) {
    return http == null ? null : of(http.getHeader("X-Forwarded-For"), http.getRemoteAddr());
  }

  static String of(String forwarded, String remote) {
    String first = forwarded == null ? "" : forwarded.split(",", 2)[0].trim();
    return ADDRESS.matcher(first).matches() ? first : remote;
  }
}
