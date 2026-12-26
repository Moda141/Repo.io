package io.repoio.connections;

import io.repoio.api.ProblemException;
import io.repoio.auth.Role;
import io.repoio.entities.Domains;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/**
 * Connections made in the console (ADR-0030, openspec/changes/p1-trial). A row holds the non-secret settings and a
 * reference; the user name and password go to the secret store and are never returned. Admins create, change, test
 * and remove connections; stewards see them and their last check. Every change and test is audited.
 */
@Path("/api/v1/connections")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class ConnectionResource {
  static final String DEFAULT_SERVICE = "/sap/c4c/odata/v1/c4codataapi";

  /** What the console sees: settings, whether credentials are set, and the last check. Never a secret. */
  public record Connection(UUID id, String kind, String domain, String name, String baseUrl, int pageSize,
      boolean hasCredentials, OffsetDateTime credentialsUpdatedAt, OffsetDateTime lastCheckAt, Boolean lastCheckOk,
      String lastCheckDetail, String lastCheckBy, String createdBy, OffsetDateTime createdAt, OffsetDateTime updatedAt) {}

  /** Create or change: the user name and password are written to the secret store; left empty on a change, kept. */
  public record ConnectionInput(String kind, String domain, String name, String baseUrl, Integer pageSize, String username,
      String password) {}

  private final Jdbi jdbi;
  private final SecretStore secrets;
  private final HttpClient http;

  /**
   * @param caCertificate a company network's root certificate (PEM text, or a file path) for networks that inspect
   *     HTTPS, trusted next to the public roots; empty for none. Certificate and host-name checks always stay on.
   */
  public ConnectionResource(Jdbi jdbi, SecretStore secrets, String caCertificate) {
    this.jdbi = jdbi;
    this.secrets = secrets;
    this.http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).sslContext(sslContext(caCertificate))
        .connectTimeout(Duration.ofSeconds(10)).followRedirects(HttpClient.Redirect.NEVER).build();
  }

  /** The default trust (public roots) plus the company root certificate when one is given. */
  static javax.net.ssl.SSLContext sslContext(String caCertificate) {
    try {
      if (caCertificate == null || caCertificate.isBlank()) {
        return javax.net.ssl.SSLContext.getDefault();
      }
      String pem = caCertificate.trim();
      java.nio.file.Path file = null;
      if (!pem.contains("BEGIN CERTIFICATE")) {
        try {
          file = java.nio.file.Path.of(pem);
        } catch (java.nio.file.InvalidPathException e) {
          file = null;
        }
      }
      pem = file != null && java.nio.file.Files.isReadable(file) ? java.nio.file.Files.readString(file) : pem.replace("\\n", "\n");
      java.security.KeyStore ks = java.security.KeyStore.getInstance(java.security.KeyStore.getDefaultType());
      ks.load(null, null);
      javax.net.ssl.TrustManagerFactory def = javax.net.ssl.TrustManagerFactory.getInstance(javax.net.ssl.TrustManagerFactory.getDefaultAlgorithm());
      def.init((java.security.KeyStore) null);
      int i = 0;
      for (javax.net.ssl.TrustManager tm : def.getTrustManagers()) {
        if (tm instanceof javax.net.ssl.X509TrustManager x) {
          for (java.security.cert.X509Certificate c : x.getAcceptedIssuers()) {
            ks.setCertificateEntry("public-" + i++, c);
          }
        }
      }
      for (java.security.cert.Certificate c : java.security.cert.CertificateFactory.getInstance("X.509")
          .generateCertificates(new java.io.ByteArrayInputStream(pem.getBytes(StandardCharsets.UTF_8)))) {
        ks.setCertificateEntry("company-" + i++, c);
      }
      javax.net.ssl.TrustManagerFactory tmf = javax.net.ssl.TrustManagerFactory.getInstance(javax.net.ssl.TrustManagerFactory.getDefaultAlgorithm());
      tmf.init(ks);
      javax.net.ssl.SSLContext ctx = javax.net.ssl.SSLContext.getInstance("TLS");
      ctx.init(null, tmf.getTrustManagers(), null);
      return ctx;
    } catch (java.security.GeneralSecurityException | IOException e) {
      throw new IllegalStateException("C4C_CA_CERTIFICATE is not a readable PEM certificate: " + e.getMessage(), e);
    }
  }

  @GET
  public List<Connection> list() {
    return jdbi.withHandle(h -> h.createQuery("SELECT * FROM connection ORDER BY domain, kind").map((rs, c) -> row(rs)).list());
  }

  @GET
  @Path("/{id}")
  public Connection get(@PathParam("id") UUID id) {
    return jdbi.withHandle(h -> find(h, id));
  }

  @POST
  @RolesAllowed(Role.ADMIN_NAME)
  public Response create(ConnectionInput in, @Context SecurityContext sc) {
    if (in == null) {
      throw ProblemException.badRequest("empty_connection", "Send the connection's settings.");
    }
    String kind = in.kind() == null ? "" : in.kind().trim();
    if (!"c4c".equals(kind)) {
      throw ProblemException.badRequest("bad_kind", "Only SAP C4C connections (kind c4c) can be made here for now.");
    }
    String domain = in.domain() == null ? "" : in.domain().trim();
    if (!Domains.NAMES.contains(domain)) {
      throw ProblemException.badRequest("bad_domain", "Pick the domain: " + String.join(", ", Domains.NAMES) + ".");
    }
    String url = serviceRoot(in.baseUrl());
    String user = in.username() == null ? "" : in.username().trim();
    String pass = in.password() == null ? "" : in.password();
    if (user.isEmpty() || pass.isEmpty()) {
      throw ProblemException.badRequest("credentials_required", "Enter the C4C user name and password of a read-only technical user.");
    }
    int page = pageSize(in.pageSize());
    UUID id = UUID.randomUUID();
    String ref = "connections/" + id;
    String who = sc.getUserPrincipal().getName();
    secrets.put(ref, Map.of("username", user, "password", pass));
    try {
      jdbi.useTransaction(h -> {
        if (h.createQuery("SELECT count(*) FROM connection WHERE kind = :k AND domain = :d").bind("k", kind).bind("d", domain)
            .mapTo(Integer.class).one() > 0) {
          throw ProblemException.conflict("connection_exists", "There is already a " + kind + " connection for " + domain + ": change it.");
        }
        h.createUpdate("INSERT INTO connection (id, kind, domain, name, base_url, page_size, secret_ref, secret_updated_at, created_by) "
                + "VALUES (:id, :k, :d, :n, :u, :p, :ref, now(), :who)")
            .bind("id", id).bind("k", kind).bind("d", domain).bind("n", name(in.name(), kind, domain)).bind("u", url)
            .bind("p", page).bind("ref", ref).bind("who", who).execute();
        audit(h, who, name(in.name(), kind, domain), "create", url);
      });
    } catch (RuntimeException e) {
      secrets.delete(ref);
      throw e;
    }
    return Response.status(201).entity(get(id)).build();
  }

  @PUT
  @Path("/{id}")
  @RolesAllowed(Role.ADMIN_NAME)
  public Connection update(@PathParam("id") UUID id, ConnectionInput in, @Context SecurityContext sc) {
    if (in == null) {
      throw ProblemException.badRequest("empty_connection", "Send the connection's settings.");
    }
    String who = sc.getUserPrincipal().getName();
    Connection c = get(id);
    String url = in.baseUrl() == null || in.baseUrl().isBlank() ? c.baseUrl() : serviceRoot(in.baseUrl());
    int page = in.pageSize() == null ? c.pageSize() : pageSize(in.pageSize());
    String user = in.username() == null ? "" : in.username().trim();
    String pass = in.password() == null ? "" : in.password();
    boolean newSecret = !user.isEmpty() || !pass.isEmpty();
    checkCredentials(c.baseUrl(), url, user, pass);
    if (newSecret) {
      Map<String, String> now = new LinkedHashMap<>(secrets.get(ref(id)));
      if (!user.isEmpty()) {
        now.put("username", user);
      }
      if (!pass.isEmpty()) {
        now.put("password", pass);
      }
      if (now.getOrDefault("username", "").isEmpty() || now.getOrDefault("password", "").isEmpty()) {
        throw ProblemException.badRequest("credentials_required", "Enter both the user name and the password.");
      }
      secrets.put(ref(id), now);
    }
    jdbi.useTransaction(h -> {
      // a changed address or credentials make the last check stale
      boolean stale = newSecret || !url.equals(c.baseUrl());
      h.createUpdate("UPDATE connection SET name = :n, base_url = :u, page_size = :p, updated_at = now()"
              + (newSecret ? ", secret_updated_at = now()" : "")
              + (stale ? ", last_check_at = NULL, last_check_ok = NULL, last_check_detail = NULL, last_check_by = NULL" : "")
              + " WHERE id = :id")
          .bind("id", id).bind("n", in.name() == null || in.name().isBlank() ? c.name() : in.name().trim()).bind("u", url)
          .bind("p", page).execute();
      audit(h, who, c.name(), "update", newSecret ? "credentials changed" : null);
    });
    return get(id);
  }

  @DELETE
  @Path("/{id}")
  @RolesAllowed(Role.ADMIN_NAME)
  public Response delete(@PathParam("id") UUID id, @Context SecurityContext sc) {
    Connection c = get(id);
    secrets.delete(ref(id));
    jdbi.useTransaction(h -> {
      h.createUpdate("DELETE FROM connection WHERE id = :id").bind("id", id).execute();
      audit(h, sc.getUserPrincipal().getName(), c.name(), "delete", null);
    });
    return Response.noContent().build();
  }

  /** Signs in to the source with the stored credentials and records the result as the card's last check. */
  @POST
  @Path("/{id}/test")
  @RolesAllowed(Role.ADMIN_NAME)
  public Connection test(@PathParam("id") UUID id, @Context SecurityContext sc) {
    Connection c = get(id);
    Map<String, String> cred = secrets.get(ref(id));
    boolean ok;
    String detail;
    if (cred.getOrDefault("username", "").isEmpty() || cred.getOrDefault("password", "").isEmpty()) {
      ok = false;
      detail = "No credentials in the secret store: enter the user name and password again.";
    } else {
      String basic = Base64.getEncoder().encodeToString((cred.get("username") + ":" + cred.get("password")).getBytes(StandardCharsets.UTF_8));
      HttpRequest req = HttpRequest.newBuilder(URI.create(c.baseUrl() + "/")).timeout(Duration.ofSeconds(30))
          .header("Authorization", "Basic " + basic).header("Accept", "application/json").GET().build();
      long t0 = System.nanoTime();
      int status;
      try {
        status = http.send(req, HttpResponse.BodyHandlers.discarding()).statusCode();
      } catch (IOException e) {
        status = -1;
        detail = e instanceof javax.net.ssl.SSLHandshakeException
            ? "The C4C certificate is not trusted: on a network that inspects HTTPS, set C4C_CA_CERTIFICATE to its root certificate."
            : "C4C did not answer at " + c.baseUrl() + ": " + e.getMessage();
        record(id, false, abbreviate(detail), sc);
        return get(id);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        throw new ProblemException(503, "interrupted", "Interrupted while calling C4C.");
      }
      long ms = (System.nanoTime() - t0) / 1_000_000;
      ok = status >= 200 && status < 300;
      detail = ok ? "Signed in to C4C (" + ms + " ms)."
          : status == 401 || status == 403 ? "C4C refused the user name or password (" + status + ")."
          : status == 404 ? "No OData service at this address (404): check the tenant address."
          : "C4C answered " + status + ".";
    }
    record(id, ok, detail, sc);
    return get(id);
  }

  private void record(UUID id, boolean ok, String detail, SecurityContext sc) {
    String who = sc.getUserPrincipal().getName();
    jdbi.useTransaction(h -> {
      h.createUpdate("UPDATE connection SET last_check_at = now(), last_check_ok = :ok, last_check_detail = :d, last_check_by = :who "
          + "WHERE id = :id").bind("id", id).bind("ok", ok).bind("d", detail).bind("who", who).execute();
      audit(h, who, find(h, id).name(), "test", (ok ? "ok: " : "failed: ") + detail);
    });
  }

  // ------------------------------------------------------------------ helpers
  /** The OData service root from what people paste: the tenant address, the root, or a collection URL (HTTPS only). */
  static String serviceRoot(String raw) {
    String url = raw == null ? "" : raw.trim().replaceAll("^['\"]|['\"]$", "");
    if (url.isEmpty()) {
      throw ProblemException.badRequest("bad_url", "Enter the C4C tenant address, for example https://my123456.crm.ondemand.com.");
    }
    if (!url.contains("://")) {
      url = "https://" + url;
    }
    URI u;
    try {
      u = URI.create(url);
    } catch (IllegalArgumentException e) {
      throw ProblemException.badRequest("bad_url", "The address is not a valid URL.");
    }
    if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost() == null || u.getHost().isBlank()) {
      throw ProblemException.badRequest("bad_url", "Use the tenant's https:// address.");
    }
    List<String> segs = new java.util.ArrayList<>(java.util.Arrays.stream((u.getPath() == null ? "" : u.getPath()).split("/"))
        .filter(s -> !s.isBlank()).toList());
    while (!segs.isEmpty()) {
      String last = segs.get(segs.size() - 1);
      if (last.startsWith("$") || last.contains("(") || last.endsWith("Collection")) {
        segs.remove(segs.size() - 1);
      } else {
        break;
      }
    }
    String path = segs.isEmpty() ? DEFAULT_SERVICE : "/" + String.join("/", segs);
    return "https://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "") + path;
  }

  /** The stored credentials belong to the address they were entered for: another address takes them anew. */
  static void checkCredentials(String oldUrl, String newUrl, String user, String password) {
    if (!oldUrl.equals(newUrl) && (user.isEmpty() || password.isEmpty())) {
      throw ProblemException.badRequest("credentials_required", "The address changed: enter the user name and password for it.");
    }
  }

  private static int pageSize(Integer p) {
    int n = p == null ? 1000 : p;
    if (n < 10 || n > 5000) {
      throw ProblemException.badRequest("bad_page_size", "The page size is between 10 and 5000 records.");
    }
    return n;
  }

  private static String name(String n, String kind, String domain) {
    return n == null || n.isBlank() ? ("c4c".equals(kind) ? "SAP C4C" : kind) + " · " + domain : n.trim();
  }

  private static String ref(UUID id) {
    return "connections/" + id;
  }

  private static String abbreviate(String s) {
    return s == null ? null : s.length() > 400 ? s.substring(0, 400) + "…" : s;
  }

  private static Connection find(Handle h, UUID id) {
    return h.createQuery("SELECT * FROM connection WHERE id = :id").bind("id", id).map((rs, c) -> row(rs)).findOne()
        .orElseThrow(() -> ProblemException.notFound("No such connection."));
  }

  private static void audit(Handle h, String who, String target, String action, String detail) {
    h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'connection', :t, :x, :d)")
        .bind("a", who).bind("t", target).bind("x", action).bind("d", detail).execute();
  }

  private static Connection row(ResultSet rs) throws SQLException {
    Object ok = rs.getObject("last_check_ok");
    return new Connection(rs.getObject("id", UUID.class), rs.getString("kind"), rs.getString("domain"), rs.getString("name"),
        rs.getString("base_url"), rs.getInt("page_size"), rs.getObject("secret_updated_at") != null,
        rs.getObject("secret_updated_at", OffsetDateTime.class), rs.getObject("last_check_at", OffsetDateTime.class),
        ok == null ? null : (Boolean) ok, rs.getString("last_check_detail"), rs.getString("last_check_by"), rs.getString("created_by"),
        rs.getObject("created_at", OffsetDateTime.class), rs.getObject("updated_at", OffsetDateTime.class));
  }
}
