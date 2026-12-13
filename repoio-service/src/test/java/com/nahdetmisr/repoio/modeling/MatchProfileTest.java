package com.nahdetmisr.repoio.modeling;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

/** The reads of the match profile (openspec/changes/match-rules-in-model §2, §3); run against Trino in the trial e2e. */
class MatchProfileTest {
  @Test
  void theNameIsSplitFromItsNormalisedFormOtherTextFromItsValue() {
    assertThat(MatchProfile.textColumn("full_name", "full_name")).isEqualTo("name_norm");
    assertThat(MatchProfile.textColumn("street", "full_name")).isEqualTo("lower(trim(CAST(street AS varchar)))");
  }

  @Test
  void wordsAreCountedOncePerRecordAndOnlyAboveTheShare() {
    String sql = MatchProfile.wordsSql("customer", "name_norm");
    assertThat(sql).contains("SELECT DISTINCT source_key, w FROM staged.customer").contains("HAVING count(*) >= ?")
        .contains("ORDER BY n DESC LIMIT 100");
  }

  @Test
  void stopwordsAreLeftOutAndQuoted() {
    String sql = MatchProfile.wordValues("customer", "name_norm", List.of("محمد", "o'neil"));
    assertThat(sql).contains("w NOT IN ('محمد', 'o''neil')");
    assertThat(MatchProfile.wordValues("customer", "name_norm", List.of())).doesNotContain("NOT IN");
  }

  @Test
  void thePhoneSetIsOneKeyAcrossThePhoneAttributes() {
    assertThat(MatchProfile.phoneValues("customer", List.of("mobile1", "whatsapp")))
        .contains("UNNEST(ARRAY[CAST(mobile1 AS varchar), CAST(whatsapp AS varchar)])");
  }

  @Test
  void aBlockReportsItsLargestValueItsPairsAndWhatTheGuardLeavesOut() {
    String sql = MatchProfile.blockSql(MatchProfile.identifierValues("customer", "national_id"));
    assertThat(sql).contains("max(n)").contains("WHEN n <= " + MatchProfile.MAX_BLOCK + " THEN n * (n - 1) / 2").contains("count_if(n > " + MatchProfile.MAX_BLOCK + ")");
  }
}
