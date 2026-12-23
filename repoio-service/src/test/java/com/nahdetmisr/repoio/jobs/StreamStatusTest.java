package com.nahdetmisr.repoio.jobs;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import org.junit.jupiter.api.Test;

class StreamStatusTest {
  private static final Instant NOW = Instant.parse("2026-12-23T10:00:00Z");

  @Test
  void aStreamRunsWhileItReports() {
    assertThat(StreamStatus.state(NOW.minusSeconds(30), null, NOW)).isEqualTo("running");
    assertThat(StreamStatus.state(NOW.minusSeconds(120), null, NOW)).isEqualTo("stopped");
  }

  @Test
  void anErrorCountsUntilTheNextReport() {
    assertThat(StreamStatus.state(NOW.minusSeconds(120), NOW.minusSeconds(110), NOW)).isEqualTo("failed");
    assertThat(StreamStatus.state(NOW.minusSeconds(10), NOW.minusSeconds(110), NOW)).isEqualTo("running");
  }
}
