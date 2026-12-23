package com.nahdetmisr.repoio.users;

import com.nahdetmisr.repoio.api.ProblemException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;

/** The first and last day a user may sign in, both included; null: no limit on that side (openspec/changes/user-validity). */
public record Validity(LocalDate from, LocalDate to) {
  static final ZoneId ZONE = ZoneId.of("Africa/Cairo");  // the organisation's day, wherever the server runs

  static LocalDate today() {
    return LocalDate.now(ZONE);
  }

  boolean covers(LocalDate day) {
    return (from == null || !day.isBefore(from)) && (to == null || !day.isAfter(to));
  }

  static Validity of(String from, String to) {
    Validity v = new Validity(day(from), day(to));
    if (v.from != null && v.to != null && v.to.isBefore(v.from)) {
      throw ProblemException.badRequest("bad_validity", "The last day is before the first.");
    }
    return v;
  }

  private static LocalDate day(String s) {
    try {
      return s == null || s.isBlank() ? null : LocalDate.parse(s.trim());
    } catch (DateTimeParseException e) {
      throw ProblemException.badRequest("bad_validity", "Send each day as YYYY-MM-DD.");
    }
  }

  @Override
  public String toString() {
    return (from == null ? "any day" : from) + " to " + (to == null ? "no end" : to);
  }
}
