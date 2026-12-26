package io.repoio.auth;

import org.jdbi.v3.core.Jdbi;

/**
 * When a sign-in is refused without looking at the password (ADR-0026, amended 2026-12-26). Failures of the last 15
 * minutes are counted for any user name, existing or not, so a refusal never tells whether an account exists. Attempts
 * already refused are not counted: one address cannot use them to lock a name for everybody.
 */
public class SignInLimits {
  /** One user name from one address: somebody mistypes, or guesses. Others can still sign in with that name elsewhere. */
  static final int PER_NAME_AND_ADDRESS = 5;
  /** One user name from everywhere: guessing spread over addresses. An address the user signed in from before is let in. */
  static final int PER_NAME = 50;
  /** One address over all user names. High enough for an office behind one address. */
  static final int PER_ADDRESS = 100;

  /** cleared: an administrator's reset or unlock starts the count again; mine: the user's last sign-in from this address. */
  private static final String COUNTS = """
      WITH f AS (
        SELECT username, client_address, at FROM auth_event
        WHERE event = 'signin' AND NOT success AND detail IS DISTINCT FROM 'locked' AND at > now() - interval '15 minutes'
          AND (username = :u OR client_address = :c)
      ), cleared AS (
        SELECT coalesce(max(at), '-infinity'::timestamptz) AS at FROM auth_event
        WHERE username = :u AND at > now() - interval '15 minutes' AND event IN ('password_reset', 'unlock')
      ), mine AS (
        SELECT coalesce(max(at), '-infinity'::timestamptz) AS at FROM auth_event
        WHERE username = :u AND client_address = :c AND event = 'signin' AND success
      )
      SELECT (SELECT count(*) FROM f, cleared, mine WHERE f.username = :u AND f.client_address = :c AND f.at > cleared.at AND f.at > mine.at) AS here,
             (SELECT count(*) FROM f, cleared WHERE f.username = :u AND f.at > cleared.at) AS name,
             (SELECT count(*) FROM f WHERE f.client_address = :c) AS address,
             (SELECT mine.at > now() - interval '30 days' FROM mine) AS known
      """;

  private final Jdbi jdbi;

  public SignInLimits(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  /** Whether the next attempt is refused. */
  boolean reached(String username, String address) {
    return jdbi.withHandle(h -> h.createQuery(COUNTS).bind("u", username.toLowerCase()).bind("c", address == null ? "" : address)
        .map((rs, c) -> rs.getInt("here") >= PER_NAME_AND_ADDRESS || rs.getInt("address") >= PER_ADDRESS
            || rs.getInt("name") >= PER_NAME && !rs.getBoolean("known")).one());
  }
}
