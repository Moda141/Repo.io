package io.repoio.auth;

import io.repoio.system.SystemSettings;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;

/**
 * Server-side sessions (ADR-0026). The cookie carries a random token; only its SHA-256 is stored. A session ends
 * after the idle time without a request, after the absolute lifetime, or on sign-out.
 */
public class SessionService {
  public static final String COOKIE = "repoio_session";

  private final Jdbi jdbi;
  private final SystemSettings settings;
  private final Clock clock;
  private final SecureRandom random = new SecureRandom();

  public SessionService(Jdbi jdbi, SystemSettings settings, Clock clock) {
    this.jdbi = jdbi;
    this.settings = settings;
    this.clock = clock;
  }

  /** Starts a session and returns the cookie value. */
  public String start(UUID userId) {
    byte[] b = new byte[32];
    random.nextBytes(b);
    String token = Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    OffsetDateTime expires = OffsetDateTime.now(clock).withOffsetSameInstant(ZoneOffset.UTC)
        .plusHours(settings.session().absoluteHours());
    jdbi.useHandle(h -> h.createUpdate(
            "INSERT INTO app_session (token_hash, user_id, expires_at) VALUES (:t, :u, :e)")
        .bind("t", sha256(token)).bind("u", userId).bind("e", expires).execute());
    return token;
  }

  /** The user of a live session, refreshing its idle timer; empty when unknown, idle too long or expired. */
  public Optional<UUID> resolve(String token) {
    if (token == null || token.isBlank()) {
      return Optional.empty();
    }
    String hash = sha256(token);
    Duration idle = Duration.ofMinutes(settings.session().idleMinutes());
    return jdbi.inTransaction(h -> {
      Optional<UUID> user = h.createQuery("SELECT user_id FROM app_session WHERE token_hash = :t "
              + "AND expires_at > now() AND last_seen_at > now() - make_interval(mins => :idle)")
          .bind("t", hash).bind("idle", (int) idle.toMinutes()).mapTo(UUID.class).findOne();
      if (user.isPresent()) {
        h.createUpdate("UPDATE app_session SET last_seen_at = now() WHERE token_hash = :t").bind("t", hash).execute();
      } else {
        h.createUpdate("DELETE FROM app_session WHERE token_hash = :t").bind("t", hash).execute();
      }
      return user;
    });
  }

  public void end(String token) {
    if (token != null) {
      jdbi.useHandle(h -> h.createUpdate("DELETE FROM app_session WHERE token_hash = :t")
          .bind("t", sha256(token)).execute());
    }
  }

  /** Ends every session of a user, e.g. after an Admin resets the password. */
  public void endAll(UUID userId) {
    jdbi.useHandle(h -> h.createUpdate("DELETE FROM app_session WHERE user_id = :u").bind("u", userId).execute());
  }

  /** Ends a user's other sessions, e.g. on other devices when they change their password; the one with this token stays. */
  public void endOthers(UUID userId, String token) {
    jdbi.useHandle(h -> h.createUpdate("DELETE FROM app_session WHERE user_id = :u AND token_hash <> :t")
        .bind("u", userId).bind("t", token == null ? "" : sha256(token)).execute());
  }

  /** The Set-Cookie value. Secure everywhere except local Docker over plain http. */
  public static String cookie(String token, boolean dev) {
    return COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Strict" + (dev ? "" : "; Secure");
  }

  public static String clearCookie(boolean dev) {
    return COOKIE + "=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict" + (dev ? "" : "; Secure");
  }

  static String sha256(String s) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
