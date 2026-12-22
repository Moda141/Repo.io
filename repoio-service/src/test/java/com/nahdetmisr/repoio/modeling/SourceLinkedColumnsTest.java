package com.nahdetmisr.repoio.modeling;

import static org.assertj.core.api.Assertions.assertThat;

import com.nahdetmisr.repoio.modeling.SourceAssociation.Pair;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Table;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** The columns a link brings from the other table (openspec/changes/source-table-model-view §6). */
class SourceLinkedColumnsTest {
  private static final Table CUSTOMER = new Table("customer", "c4c");
  private static final Table EMPLOYEE = new Table("employee", "orgarise");

  @Test
  void aRecordGetsTheValuesOfTheOneRecordItLinksTo() {
    SourceLinkFinderTest.FakeLake lake = new SourceLinkFinderTest.FakeLake();
    lake.add(EMPLOYEE, "E-1", Map.of("Code", "1", "FullName", "Mona", "Grade", "A"));  // the latest version first, as the read orders
    lake.add(EMPLOYEE, "E-1", Map.of("Code", "1", "FullName", "Mona (old)"));
    lake.add(EMPLOYEE, "E-2", Map.of("Code", "2", "FullName", "Ali"));
    lake.add(EMPLOYEE, "E-3", Map.of("Code", "2", "FullName", "Sara"));
    lake.add(CUSTOMER, "C-1", Map.of("Owner", "1", "Name", "a"));
    lake.add(CUSTOMER, "C-2", Map.of("Owner", "2", "Name", "b"));
    lake.add(CUSTOMER, "C-3", Map.of("Owner", "9", "Name", "c"));
    lake.add(CUSTOMER, "C-4", Map.of("Name", "d"));
    SourceLinkedColumns.Answer a = new SourceLinkedColumns(lake).read(CUSTOMER, List.of(link(List.of("FullName", "Grade"))), d -> new SourceMappings());

    assertThat(a.links()).hasSize(1);
    assertThat(a.links().get(0).state()).isEqualTo("ok");
    assertThat(List.of(a.links().get(0).linked(), a.links().get(0).unmatched(), a.links().get(0).several())).containsExactly(1, 2, 1);
    assertThat(a.rows().get(0)).containsEntry("Name", "a").containsEntry("orgarise.employee.FullName", "Mona").containsEntry("orgarise.employee.Grade", "A");
    assertThat(a.rows().get(1)).containsEntry("Name", "b").doesNotContainKey("orgarise.employee.FullName");  // two employees: none is guessed
    assertThat(a.columns()).extracting(SourceLinkedColumns.Column::field).containsExactly("FullName", "Grade");
    assertThat(a.columns().get(0).filled()).isEqualTo(25.0);
  }

  @Test
  void theOtherSideOfALinkBringsNothing() {
    SourceLinkFinderTest.FakeLake lake = new SourceLinkFinderTest.FakeLake();
    lake.add(EMPLOYEE, "E-1", Map.of("Code", "1", "FullName", "Mona"));
    SourceLinkedColumns.Answer a = new SourceLinkedColumns(lake).read(EMPLOYEE, List.of(link(List.of("FullName"))), d -> new SourceMappings());
    assertThat(a.columns()).isEmpty();
    assertThat(a.rows()).hasSize(1);
  }

  @Test
  void aLinkNobodyChoseColumnsForBringsTheOtherTablesFirstOnes() {
    Map<String, String> theirs = new LinkedHashMap<>();
    theirs.put("Code", "1");
    for (int i = 0; i < 40; i++) {
      theirs.put("C" + i, "");
    }
    SourceAssociation chosen = SourceLinkedColumns.chosen(link(null), Map.of(EMPLOYEE, theirs));
    assertThat(chosen.bring()).hasSize(SourceLinkedColumns.DEFAULT).startsWith("C0", "C1").doesNotContain("Code");
    assertThat(SourceLinkedColumns.chosen(link(List.of()), Map.of(EMPLOYEE, theirs)).bring()).isEmpty();
  }

  private static SourceAssociation link(List<String> bring) {
    return new SourceAssociation(UUID.randomUUID(), CUSTOMER, EMPLOYEE, "many_to_one", List.of(new Pair("Owner", "Code", "exact", null)), bring,
        "admin", null, "admin", null);
  }
}
