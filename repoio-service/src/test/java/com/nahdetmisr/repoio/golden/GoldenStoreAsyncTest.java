package com.nahdetmisr.repoio.golden;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nahdetmisr.repoio.api.ProblemException;
import org.junit.jupiter.api.Test;

/** A query run side by side fails the request the same way as one run in line (performance-baseline). */
class GoldenStoreAsyncTest {
  @Test
  void anAsyncQueryThrowsTheStoresProblem() {
    GoldenStore store = new GoldenStore("");
    assertThatThrownBy(() -> GoldenStore.get(store.async("SELECT 1"))).isInstanceOf(ProblemException.class);
  }
}
