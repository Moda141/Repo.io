package com.nahdetmisr.repoio.dq;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** What a data quality test may say, and when a second Data Steward approves it. */
class DqDefinitionTest {
  private static Map<String, Object> params(String check, Map<String, Object> p) {
    return DqDefinition.params(check, p, "kind"::equals, "GOV"::equals);
  }

  @Test
  void aPatternIsOneBothEnginesReadAlikeAndNeverHangs() {
    for (String ok : List.of("^\\+201[0125][0-9]{8}$", "^[^@ ]+@[^@ ]+\\.[^@ ]+$", "(?:AB|CD)-\\d+", "([0-9]{3}-)+", "[*+]x", "a\\+\\+")) {
      DqDefinition.pattern(ok);
    }
    for (String no : List.of("", "(", "(a+)+", "(?:a*)*b", "a++", "(?i)a", "(?<n>a)", "\\p{L}", "\\d+\\1", "[a-z&&[b]]", "a".repeat(301))) {
      assertThatThrownBy(() -> DqDefinition.pattern(no)).as(no).hasMessageContaining("pattern");
    }
  }

  @Test
  void theSettingsOfACheckAreItsOwn() {
    assertThat(params("notNull", Map.of("x", 1))).isEmpty();
    assertThat(params("requiredWhen", Map.of("whenCol", "kind", "whenVal", " 02 "))).containsEntry("whenVal", "02");
    assertThat(params("range", Map.of("min", "0.5"))).containsOnlyKeys("min");
    assertThat(params("fresh", Map.of("hours", 24))).containsEntry("hours", 24);
    assertThatThrownBy(() -> params("requiredWhen", Map.of("whenCol", "other", "whenVal", "1"))).hasMessageContaining("condition");
    assertThatThrownBy(() -> params("inList", Map.of("list", "NONE"))).hasMessageContaining("list");
    assertThatThrownBy(() -> params("length", Map.of("min", 5, "max", 2))).hasMessageContaining("minimum");
    assertThatThrownBy(() -> params("length", Map.of("min", 1.5))).hasMessageContaining("whole");
    assertThatThrownBy(() -> params("rowCount", Map.of())).hasMessageContaining("minimum");
    assertThatThrownBy(() -> params("fresh", Map.of("hours", 0))).hasMessageContaining("hours");
  }

  @Test
  void onlyARecordCheckOnTheRepositoryHolds() {
    DqDefinition.severity("repository", "notNull", "quarantine");
    DqDefinition.severity("source", "notNull", "warn");
    for (String[] no : new String[][] {{"source", "notNull", "flag"}, {"repository", "unique", "quarantine"}, {"repository", "rowCount", "flag"}}) {
      assertThatThrownBy(() -> DqDefinition.severity(no[0], no[1], no[2])).hasMessageContaining("records its result");
    }
  }

  @Test
  void anotherStewardApprovesWhatCanHoldOrAsksForLess() {
    BigDecimal at = new BigDecimal("99.0"), less = new BigDecimal("98.5");
    assertThat(DqDefinition.approval("hold", "flag", at, 99)).isNull();
    assertThat(DqDefinition.approval("hold", "quarantine", at, 99)).isEqualTo("hold");
    assertThat(DqDefinition.approval("hold", "warn", less, 99)).isEqualTo("below");
    assertThat(DqDefinition.approval("all", "warn", at, 99)).isEqualTo("all");
    assertThat(DqDefinition.threshold("rowCount", null)).isEqualByComparingTo("100");
  }
}
