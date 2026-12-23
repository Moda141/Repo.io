package com.nahdetmisr.repoio.modeling;

import static org.assertj.core.api.Assertions.assertThat;

import com.nahdetmisr.repoio.modeling.Survivorship.Group;
import com.nahdetmisr.repoio.modeling.Survivorship.Rule;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class SurvivorshipTest {
  private static Catalogue.AttributeDef attr(String name) {
    return new Catalogue.AttributeDef(name, null, null, "text", "none", null);
  }

  private static final List<Catalogue.AttributeDef> ALL = List.of(attr("city"), attr("street"), attr("state"), attr("email"));

  @Test
  void theOrderHoldsEverySourceWithAFlow() {
    assertThat(Survivorship.order(List.of("c4c"), List.of("sap", "c4c", "excel"))).containsExactly("c4c", "sap", "excel");
    assertThat(Survivorship.order(List.of(), List.of("c4c", "sap"))).containsExactly("c4c", "sap");
  }

  @Test
  void anAttributeIsInOneGroupAndHasNoRuleBesideIt() {
    Survivorship s = new Survivorship(Map.of("city", new Rule("recent", null)), List.of(
        new Group("Address", List.of("city", "street"), "priority", List.of("sap")), new Group("Place", List.of("street", "state"), "recent", null)));
    assertThat(String.join(" ", s.problems(ALL))).contains("city follows its group").contains("street is in two groups");
    assertThat(new Survivorship(Map.of("email", new Rule("recent", null)),
        List.of(new Group("Address", List.of("city", "street"), "priority", List.of("sap")))).problems(ALL)).isEmpty();
  }

  @Test
  void removingAnAttributeTakesItsRuleAndItsPlaceInTheGroup() {
    Survivorship s = new Survivorship(Map.of("email", new Rule("recent", null)),
        List.of(new Group("Address", List.of("city", "street", "state"), "priority", null), new Group("Pair", List.of("email", "city"), "recent", null)))
        .within(List.of(attr("city"), attr("street")));
    assertThat(s.attributes()).isEmpty();
    assertThat(s.groups()).hasSize(1);
    assertThat(s.groups().get(0).attributes()).containsExactly("city", "street");
  }
}
