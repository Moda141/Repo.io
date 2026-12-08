package com.nahdetmisr.repoio.api;

import java.util.Locale;

/**
 * Where a request's time went (openspec/changes/performance-baseline): the whole request, and the part spent in Trino
 * queries and Airflow API calls, sent back as a Server-Timing header. Durations and counts only, never a value or a
 * query. One per request thread; a call outside a request is not counted.
 */
public final class Timing {
  private static final ThreadLocal<Timing> CURRENT = new ThreadLocal<>();

  private final long start = System.nanoTime();
  private long trinoNanos;
  private int trinoCount;
  private long airflowNanos;
  private int airflowCount;

  public static void begin() {
    CURRENT.set(new Timing());
  }

  /** The current request's timing, removed from the thread; null when none was begun. */
  public static Timing end() {
    Timing t = CURRENT.get();
    CURRENT.remove();
    return t;
  }

  public static void trino(long nanos) {
    Timing t = CURRENT.get();
    if (t != null) {
      t.trinoNanos += nanos;
      t.trinoCount++;
    }
  }

  public static void airflow(long nanos) {
    Timing t = CURRENT.get();
    if (t != null) {
      t.airflowNanos += nanos;
      t.airflowCount++;
    }
  }

  /** The header value, e.g. {@code app;dur=812.4, trino;dur=640.2;desc="4 queries"}. */
  public String header() {
    return header(System.nanoTime() - start);
  }

  String header(long totalNanos) {
    StringBuilder b = new StringBuilder("app;dur=").append(ms(totalNanos));
    if (trinoCount > 0) {
      b.append(", trino;dur=").append(ms(trinoNanos)).append(";desc=\"").append(trinoCount)
          .append(trinoCount == 1 ? " query\"" : " queries\"");
    }
    if (airflowCount > 0) {
      b.append(", airflow;dur=").append(ms(airflowNanos)).append(";desc=\"").append(airflowCount)
          .append(airflowCount == 1 ? " call\"" : " calls\"");
    }
    return b.toString();
  }

  /** For tests: a timing with the given parts. */
  static Timing of(long trinoNanos, int trinoCount, long airflowNanos, int airflowCount) {
    Timing t = new Timing();
    t.trinoNanos = trinoNanos;
    t.trinoCount = trinoCount;
    t.airflowNanos = airflowNanos;
    t.airflowCount = airflowCount;
    return t;
  }

  private static String ms(long nanos) {
    return String.format(Locale.ROOT, "%.1f", nanos / 1_000_000.0);
  }
}
