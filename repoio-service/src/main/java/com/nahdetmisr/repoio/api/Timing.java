package com.nahdetmisr.repoio.api;

import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Where a request's time went (openspec/changes/performance-baseline): the whole request, and the part spent in Trino
 * queries and Airflow API calls, sent back as a Server-Timing header. Durations and counts only, never a value or a
 * query. One per request; queries a request runs side by side (GoldenStore.async) add to it from their threads, so the
 * trino part is the sum of their durations and can be longer than the request. A call outside a request is not counted.
 */
public final class Timing {
  private static final ThreadLocal<Timing> CURRENT = new ThreadLocal<>();

  private final long start = System.nanoTime();
  private final AtomicLong trinoNanos = new AtomicLong();
  private final AtomicInteger trinoCount = new AtomicInteger();
  private final AtomicLong airflowNanos = new AtomicLong();
  private final AtomicInteger airflowCount = new AtomicInteger();
  private final AtomicInteger cacheHits = new AtomicInteger();

  public static void begin() {
    CURRENT.set(new Timing());
  }

  /** The current request's timing, removed from the thread; null when none was begun. */
  public static Timing end() {
    Timing t = CURRENT.get();
    CURRENT.remove();
    return t;
  }

  /** The current thread's request timing, to hand to a thread working for the same request; null outside a request. */
  public static Timing current() {
    return CURRENT.get();
  }

  /** Runs work on this thread counted to the given request timing (null: not counted). */
  public static <T> T within(Timing t, java.util.function.Supplier<T> work) {
    Timing before = CURRENT.get();
    if (t == null) {
      CURRENT.remove();
    } else {
      CURRENT.set(t);
    }
    try {
      return work.get();
    } finally {
      if (before == null) {
        CURRENT.remove();
      } else {
        CURRENT.set(before);
      }
    }
  }

  public static void trino(long nanos) {
    Timing t = CURRENT.get();
    if (t != null) {
      t.trinoNanos.addAndGet(nanos);
      t.trinoCount.incrementAndGet();
    }
  }

  /** A lake read answered from the lake read cache (openspec/changes/lake-read-cache). */
  public static void cacheHit() {
    Timing t = CURRENT.get();
    if (t != null) {
      t.cacheHits.incrementAndGet();
    }
  }

  public static void airflow(long nanos) {
    Timing t = CURRENT.get();
    if (t != null) {
      t.airflowNanos.addAndGet(nanos);
      t.airflowCount.incrementAndGet();
    }
  }

  /** The header value, e.g. {@code app;dur=812.4, trino;dur=640.2;desc="4 queries"}. */
  public String header() {
    return header(System.nanoTime() - start);
  }

  String header(long totalNanos) {
    StringBuilder b = new StringBuilder("app;dur=").append(ms(totalNanos));
    long trinoNanos = this.trinoNanos.get();
    int trinoCount = this.trinoCount.get();
    long airflowNanos = this.airflowNanos.get();
    int airflowCount = this.airflowCount.get();
    if (trinoCount > 0) {
      b.append(", trino;dur=").append(ms(trinoNanos)).append(";desc=\"").append(trinoCount)
          .append(trinoCount == 1 ? " query\"" : " queries\"");
    }
    if (airflowCount > 0) {
      b.append(", airflow;dur=").append(ms(airflowNanos)).append(";desc=\"").append(airflowCount)
          .append(airflowCount == 1 ? " call\"" : " calls\"");
    }
    int hits = cacheHits.get();
    if (hits > 0) {
      b.append(", cache;desc=\"").append(hits).append(hits == 1 ? " hit\"" : " hits\"");
    }
    return b.toString();
  }

  /** For tests: a timing with the given parts. */
  static Timing of(long trinoNanos, int trinoCount, long airflowNanos, int airflowCount) {
    Timing t = new Timing();
    t.trinoNanos.set(trinoNanos);
    t.trinoCount.set(trinoCount);
    t.airflowNanos.set(airflowNanos);
    t.airflowCount.set(airflowCount);
    return t;
  }

  private static String ms(long nanos) {
    return String.format(Locale.ROOT, "%.1f", nanos / 1_000_000.0);
  }
}
