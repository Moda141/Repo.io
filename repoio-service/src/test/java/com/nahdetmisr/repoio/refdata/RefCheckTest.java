package com.nahdetmisr.repoio.refdata;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** The row checks of a reference data file (ADR-0017 §1a, §2). */
class RefCheckTest {
  static final RefList TREE = list("levels", null, 3), CHILD = list("parent", "GOVERNORATE", 0);

  static RefList list(String kind, String parent, int levels) {
    return new RefList("GROUPS", "مجموعات", "Groups", kind, parent, java.util.Collections.nCopies(levels, new RefList.Level("م", "L")), false,
        "upload", "a", "b", 1, null, List.of(new RefList.Scope("product", "c4c"), new RefList.Scope("product", "erp")), 0, 0, null, List.of());
  }

  static RefValue v(String code, int level, String... parents) {
    return new RefValue(code, "ا", "n", level, List.of(parents), List.of(), Map.of(), false);
  }

  static Map<String, String> run(RefList l, Map<String, RefValue> now, Set<String> parents, RefValue... file) {
    List<RefSheet.Line> lines = new java.util.ArrayList<>();
    for (RefValue x : file) {
      lines.add(new RefSheet.Line(lines.size() + 2, x, ""));
    }
    Map<String, String> out = new HashMap<>();
    RefCheck.run(l, now, parents, lines).forEach(r -> out.put(r.code() + "@" + r.line(),
        r.status() + (r.errors().isEmpty() ? "" : ":" + r.errors().get(0).path() + "/" + r.errors().get(0).rule())));
    return out;
  }

  @Test
  void aTreeIsCheckedAgainstTheListAndTheFile() {
    Map<String, RefValue> now = Map.of("B", v("B", 1), "S", v("S", 2, "B"));
    // new under existing, unchanged, too deep, and a whole branch falling with its top
    assertThat(run(TREE, now, Set.of(), v("B", 1), v("S1", 3, "S"), v("X", 4, "S1"), v("K", 2, "NONE"), v("K1", 3, "K")))
        .containsEntry("B@2", "unchanged").containsEntry("S1@3", "new").containsEntry("X@4", "rejected:level/level")
        .containsEntry("K@5", "rejected:parent_code/parent").containsEntry("K1@6", "rejected:parent_code/parent");
    // a cycle cannot be written; a value with children cannot change its level alone
    assertThat(run(TREE, Map.of(), Set.of(), v("P", 2, "Q"), v("Q", 2, "P"))).containsValue("rejected:parent_code/parent").doesNotContainValue("new");
    assertThat(run(TREE, now, Set.of(), v("B", 2, "Z"), v("Z", 1))).containsEntry("B@2", "rejected:level/children").containsEntry("Z@3", "new");
  }

  @Test
  void parentsComeFromTheParentListAndCodesAreUnique() {
    assertThat(run(CHILD, Map.of(), Set.of("01", "02"), v("T1", 1, "01", "02"), v("T2", 1, "09"), v("T3", 1), v("T1", 1, "01")))
        .containsEntry("T1@2", "new").containsEntry("T2@3", "rejected:parent_code/parent").containsEntry("T3@4", "rejected:parent_code/parent")
        .containsEntry("T1@5", "rejected:code/duplicate");
    // a code of a system already held by a value of the list, whatever the order of the codes
    RefValue held = new RefValue("Z", "ا", "n", 1, List.of("01"), List.of(), Map.of("erp", "C"), false);
    RefValue takes = new RefValue("A", "ا", "n", 1, List.of("01"), List.of(), Map.of("erp", "C"), false);
    assertThat(run(CHILD, Map.of("Z", held), Set.of("01"), takes)).containsEntry("A@2", "rejected:code_erp/duplicate");
  }

  @Test
  void aNameAndAKnownSystemAreNeeded() {
    RefValue bad = new RefValue("A", "", "n", 1, List.of("01"), List.of("sf"), Map.of(), false);
    List<RefCheck.Row> r = RefCheck.run(CHILD, Map.of(), Set.of("01"), List.of(new RefSheet.Line(2, bad, "")));
    assertThat(r.get(0).errors()).extracting(e -> e.path()).containsExactly("name_ar", "systems");
  }
}
