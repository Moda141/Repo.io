package com.nahdetmisr.repoio.modeling;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Where a record of the cluster a moving record joins is now (openspec/changes/rematch-move-compare). */
class RematchMovesTest {
  @Test
  void eachMemberIsCountedOnceByWhereItIsNow() {
    assertThat(RematchMoves.where(null, "GR-C-1", "GR-C-2")).isEqualTo("unlinked");
    assertThat(RematchMoves.where("GR-C-2", "GR-C-1", "GR-C-2")).isEqualTo("to");
    assertThat(RematchMoves.where("GR-C-1", "GR-C-1", "GR-C-2")).isEqualTo("from");
    assertThat(RematchMoves.where("GR-C-9", "GR-C-1", "GR-C-2")).isEqualTo("other");
    // a record that starts a new golden record has no To: its cluster's linked members come from From or elsewhere
    assertThat(RematchMoves.where("GR-C-1", "GR-C-1", null)).isEqualTo("from");
    assertThat(RematchMoves.where("GR-C-9", null, null)).isEqualTo("other");
  }
}
