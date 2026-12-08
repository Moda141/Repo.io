package com.nahdetmisr.repoio.api;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Server-Timing carries durations and counts only (openspec/changes/performance-baseline). */
class TimingTest {
  @Test
  void theHeaderNamesTheRequestTrinoAndAirflow() {
    assertThat(Timing.of(640_200_000L, 4, 0, 0).header(812_400_000L))
        .isEqualTo("app;dur=812.4, trino;dur=640.2;desc=\"4 queries\"");
    assertThat(Timing.of(0, 0, 120_000_000L, 1).header(130_000_000L))
        .isEqualTo("app;dur=130.0, airflow;dur=120.0;desc=\"1 call\"");
    assertThat(Timing.of(0, 0, 0, 0).header(5_000_000L)).isEqualTo("app;dur=5.0");
  }

  @Test
  void callsOutsideARequestAreNotCounted() {
    Timing.end();
    Timing.trino(1_000_000L);
    assertThat(Timing.end()).isNull();
    Timing.begin();
    Timing.trino(2_000_000L);
    Timing.trino(3_000_000L);
    assertThat(Timing.end().header(10_000_000L)).isEqualTo("app;dur=10.0, trino;dur=5.0;desc=\"2 queries\"");
  }

  @Test
  void workOnAnotherThreadCountsToTheRequestItWasHandedFrom() throws Exception {
    Timing.begin();
    Timing t = Timing.current();
    Thread w = new Thread(() -> Timing.within(t, () -> {
      Timing.trino(4_000_000L);
      return null;
    }));
    w.start();
    w.join();
    Timing.trino(1_000_000L);
    assertThat(Timing.end().header(10_000_000L)).isEqualTo("app;dur=10.0, trino;dur=5.0;desc=\"2 queries\"");
    // within leaves the worker thread as it found it
    Timing.within(null, () -> null);
    assertThat(Timing.current()).isNull();
  }

  @Test
  void cacheHitsAreCounted() {
    Timing.begin();
    Timing.trino(2_000_000L);
    Timing.cacheHit();
    Timing.cacheHit();
    assertThat(Timing.end().header(3_000_000L)).isEqualTo("app;dur=3.0, trino;dur=2.0;desc=\"1 query\", cache;desc=\"2 hits\"");
  }
}
