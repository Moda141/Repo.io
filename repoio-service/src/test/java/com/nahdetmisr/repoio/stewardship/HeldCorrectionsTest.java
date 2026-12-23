package com.nahdetmisr.repoio.stewardship;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.modeling.Catalogue;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class HeldCorrectionsTest {
  private static final List<Catalogue.AttributeDef> MODEL = List.of(new Catalogue.AttributeDef("mobile", null, null, "phone", "confidential", null));

  @Test
  void onlyValuesForAttributesOfTheModel() {
    assertThat(HeldCorrections.checked(Map.of("mobile", " 01001234567 "), MODEL)).containsExactly(Map.entry("mobile", "01001234567"));
    assertThatThrownBy(() -> HeldCorrections.checked(Map.of(), MODEL)).isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> HeldCorrections.checked(Map.of("fax", "1"), MODEL)).isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> HeldCorrections.checked(Map.of("mobile", " "), MODEL)).isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> HeldCorrections.checked(Map.of("mobile", "1".repeat(501)), MODEL)).isInstanceOf(ProblemException.class);
  }
}
