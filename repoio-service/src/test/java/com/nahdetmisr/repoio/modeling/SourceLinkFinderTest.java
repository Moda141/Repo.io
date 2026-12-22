package com.nahdetmisr.repoio.modeling;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.golden.Lake;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Draft;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Pair;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Table;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;

/** Suggesting and checking links between source tables (openspec/changes/source-table-model-view §3). */
class SourceLinkFinderTest {
  private static final Table CUSTOMER = new Table("customer", "c4c");
  private static final Table EMPLOYEE = new Table("employee", "orgarise");

  @Test
  void aColumnNameIsReadAsItsWords() {
    assertThat(ColumnLikeness.words("OwnerPartyID")).containsExactly("owner", "party", "id");
    assertThat(ColumnLikeness.names("TaxNumber", "tax_no")).isEqualTo(1);
    assertThat(ColumnLikeness.names("Name", "Mobile")).isZero();
    assertThat(ColumnLikeness.key("EmployeeCode")).isTrue();
    assertThat(ColumnLikeness.key("Notes")).isFalse();
  }

  @Test
  void onlyColumnsHoldingTheSameKindOfValueAreCompared() {
    assertThat(ColumnLikeness.kind(List.of("100482", "100483"))).isEqualTo("number");
    assertThat(ColumnLikeness.kind(List.of("00163E0E46381EE7B8A5C3D2E1F00A11"))).isEqualTo("guid");
    assertThat(ColumnLikeness.kind(List.of("2026-12-22T08:00:00Z"))).isEqualTo("date");
    assertThat(ColumnLikeness.comparable("number", "code")).isTrue();
    assertThat(ColumnLikeness.comparable("date", "date")).isFalse();
    assertThat(ColumnLikeness.comparable("text", "number")).isFalse();
  }

  @Test
  void arabicSpellingsOfOneNameAreAlike() {
    assertThat(ColumnLikeness.similarity(ColumnLikeness.fuzzy("أحمد  على"), ColumnLikeness.fuzzy("احمد علي"))).isEqualTo(1);
    assertThat(ColumnLikeness.similarity("martha", "marhta")).isBetween(0.96, 0.962);
    assertThat(ColumnLikeness.similarity("abc", "xyz")).isZero();
  }

  @Test
  void theSharedKeyComesFirstAndColumnsWithFewValuesAreLeftOut() {
    FakeLake lake = new FakeLake();
    for (int i = 0; i < 20; i++) {
      lake.add(CUSTOMER, "C-" + i, Map.of("OwnerID", "10" + (40 + i), "StatusCode", "" + i % 2, "Name", "customer " + i));
      lake.add(EMPLOYEE, "E-" + i, Map.of("EmployeeCode", "10" + (40 + i), "GradeCode", "" + i % 2, "Mobile", "0100000" + i));
    }
    List<SourceLinkFinder.Suggestion> out = new SourceLinkFinder(lake).suggest(CUSTOMER, Map.of(
        CUSTOMER, Map.of("OwnerID", "1040"),
        EMPLOYEE, Map.of("EmployeeCode", "1040", "GradeCode", "1", "Mobile", "01000001")));
    assertThat(out).hasSize(1);
    assertThat(out.get(0).fromColumn()).isEqualTo("OwnerID");
    assertThat(out.get(0).toColumn()).isEqualTo("EmployeeCode");
    assertThat(out.get(0).shared()).isEqualTo(1);
  }

  @Test
  void aCheckCountsRecordsLinkedToOneNoneOrSeveral() {
    FakeLake lake = new FakeLake();
    lake.add(EMPLOYEE, "E-1", Map.of("Code", "1", "Name", "أحمد على"));
    lake.add(EMPLOYEE, "E-2", Map.of("Code", "2", "Name", "Mona"));
    lake.add(EMPLOYEE, "E-3", Map.of("Code", "2", "Name", "Mona"));
    lake.add(CUSTOMER, "C-1", Map.of("Owner", " 1 ", "OwnerName", "احمد علي"));
    lake.add(CUSTOMER, "C-2", Map.of("Owner", "2", "OwnerName", "Mona"));
    lake.add(CUSTOMER, "C-3", Map.of("Owner", "9", "OwnerName", "Sara"));
    lake.add(CUSTOMER, "C-4", Map.of("OwnerName", "Sara"));
    SourceLinkFinder finder = new SourceLinkFinder(lake);
    SourceLinkFinder.Check both = finder.check(draft(new Pair("Owner", "Code", "exact", null), new Pair("OwnerName", "Name", "fuzzy", 90)));
    assertThat(both).isEqualTo(new SourceLinkFinder.Check(4, 1, 1, 1, 1));
    SourceLinkFinder.Check name = finder.check(draft(new Pair("OwnerName", "Name", "fuzzy", 90)));
    assertThat(name).isEqualTo(new SourceLinkFinder.Check(4, 1, 2, 1, 0));
  }

  @Test
  void aColumnNameNeverLeavesItsPlaceInAQuery() {
    assertThat(SourceLinkFinder.column("Owner's ID")).isEqualTo("json_extract_scalar(record, '$[\"Owner''s ID\"]')");
    assertThatThrownBy(() -> SourceLinkFinder.column("a\"] x")).isInstanceOf(ProblemException.class);
  }

  @Test
  void aDraftThatCannotBeALinkIsRefused() {
    assertThatThrownBy(() -> new Draft(CUSTOMER, CUSTOMER, "many_to_one", List.of(new Pair("a", "b", "exact", null)), null).valid())
        .isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> draft(new Pair("a", "b", "fuzzy", null)).valid()).isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> draft().valid()).isInstanceOf(ProblemException.class);
    assertThat(draft(new Pair("a", "b", "exact", 80)).valid().pairs().get(0).minSimilarity()).isNull();
  }

  private static Draft draft(Pair... pairs) {
    return new Draft(CUSTOMER, EMPLOYEE, "many_to_one", List.of(pairs), null);
  }

  /** Answers the finder's three reads from records in memory, as Trino would. */
  static final class FakeLake implements Lake {
    private static final ObjectMapper M = new ObjectMapper();
    private final List<Object[]> rows = new ArrayList<>();

    void add(Table t, String key, Map<String, String> record) {
      rows.add(new Object[] {t, key, record});
    }

    @Override
    @SuppressWarnings("unchecked")
    public ArrayNode query(String sql, Object... params) {
      ArrayNode out = M.createArrayNode();
      List<Object> values = Arrays.asList(params).subList(1, params.length);
      List<String> columns = new ArrayList<>();
      var path = java.util.regex.Pattern.compile("json_extract_scalar\\(record, '\\$\\[\"(.+?)\"]'\\)").matcher(sql.split(" WHERE ")[0]);
      while (path.find()) {
        columns.add(path.group(1));
      }
      for (Object[] r : rows) {
        Table t = (Table) r[0];
        Map<String, String> record = (Map<String, String>) r[2];
        if (!sql.contains("raw." + t.domain() + " ") || !t.source().equals(params[0])) {
          continue;
        }
        if (sql.startsWith("SELECT source_key, record")) {
          out.addObject().put("source_key", (String) r[1]).put("record", ModelingSupport.json(record));
        } else if (sql.startsWith("SELECT DISTINCT u.c")) {
          columns.stream().filter(c -> values.contains(record.get(c))).forEach(c -> out.addObject().put("c", c).put("v", record.get(c)));
        } else {
          var o = out.addObject().put("source_key", (String) r[1]);
          for (int i = 0; i < columns.size(); i++) {
            o.put("v" + i, record.get(columns.get(i)));
          }
        }
      }
      return out;
    }

    @Override
    public ArrayNode query(Set<String> json, String sql, Object... params) {
      return query(sql, params);
    }

    @Override
    public CompletableFuture<ArrayNode> async(String sql, Object... params) {
      return CompletableFuture.completedFuture(query(sql, params));
    }

    @Override
    public CompletableFuture<ArrayNode> async(Set<String> json, String sql, Object... params) {
      return async(sql, params);
    }

    @Override
    public boolean configured() {
      return true;
    }
  }
}
