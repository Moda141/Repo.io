package com.nahdetmisr.repoio.ui;

import com.nahdetmisr.repoio.api.ProblemException;
import jakarta.annotation.security.PermitAll;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.SecurityContext;
import java.util.regex.Pattern;
import org.jdbi.v3.core.Jdbi;

/**
 * Opaque console links (ADR-0032): the console shows a page name and a random key; the page's parameters live here.
 * Any signed-in user reads a key, so links can be shared as in SAP Fiori; what the page then shows is authorised by
 * its own API calls, never by the key. The console proposes the key so navigation never waits for this call.
 */
@Path("/api/v1/app-states")
@Produces(MediaType.APPLICATION_JSON)
@PermitAll
public class AppStateResource {
  static final Pattern KEY = Pattern.compile("^[A-Z2-7]{26}$");
  static final int MAX_HASH = 2048;
  static final String LIFETIME = "interval '90 days'";

  /** A key and the console route it stands for. */
  public record AppState(String key, String hash) {}

  private final Jdbi jdbi;

  public AppStateResource(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  /**
   * Stores the route under the key the console proposes and shows at once (the console keeps one key per route for
   * the tab, so a page keeps its link while you work). The key in the address bar must be the stored one: a route
   * seen before keeps its earlier key only in the tab that made it.
   */
  @POST
  @Consumes(MediaType.APPLICATION_JSON)
  public AppState save(AppState in, @Context SecurityContext sc) {
    String who = sc.getUserPrincipal().getName();
    if (in == null || in.key() == null || !KEY.matcher(in.key()).matches()) {
      throw ProblemException.badRequest("bad_key", "A key is 26 base32 characters.");
    }
    String hash = in.hash() == null ? "" : in.hash();
    if (hash.isEmpty() || hash.length() > MAX_HASH || hash.contains("://") || hash.startsWith("/")
        || hash.chars().anyMatch(c -> c < 0x20 || c == 0x7f)) {
      throw ProblemException.badRequest("bad_route", "Not a console route.");
    }
    return jdbi.inTransaction(h -> {
      // expired keys go a few at a time as links are made: no separate job to run
      h.createUpdate("DELETE FROM ui_app_state WHERE key IN (SELECT key FROM ui_app_state WHERE expires_at < now() LIMIT 100)").execute();
      int added = h.createUpdate("INSERT INTO ui_app_state (key, hash, created_by, expires_at) VALUES (:k, :h, :u, now() + "
              + LIFETIME + ") ON CONFLICT (key) DO NOTHING")
          .bind("k", in.key()).bind("h", hash).bind("u", who).execute();
      if (added == 0) {
        throw ProblemException.conflict("key_taken", "That key is taken: propose another.");
      }
      return new AppState(in.key(), hash);
    });
  }

  /** The route behind a key, for any signed-in user; an unknown or expired key is 404. Reading it keeps it alive. */
  @GET
  @Path("/{key}")
  public AppState read(@PathParam("key") String key) {
    if (!KEY.matcher(key).matches()) {
      throw ProblemException.notFound("This link has expired.");
    }
    return jdbi.withHandle(h -> h.createQuery("UPDATE ui_app_state SET last_used_at = now(), expires_at = CASE WHEN "
            + "item_ref IS NULL THEN now() + " + LIFETIME + " ELSE expires_at END WHERE key = :k "
            + "AND (expires_at IS NULL OR expires_at > now()) RETURNING key, hash")
        .bind("k", key).map((rs, ctx) -> new AppState(rs.getString("key"), rs.getString("hash"))).findOne()
        .orElseThrow(() -> ProblemException.notFound("This link has expired.")));
  }
}
