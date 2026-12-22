package com.nahdetmisr.repoio.dq;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.Lake;
import com.nahdetmisr.repoio.modeling.Catalogue;
import com.nahdetmisr.repoio.modeling.ModelAttributes;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;

/** A preview reads a bounded sample, sends it to the evaluator, and shows failing examples with sensitive values masked. */
class DqRecordsTest {
  private static final ObjectMapper M = new ObjectMapper();
  private final List<String> asked = new ArrayList<>();

  private final Lake lake = new Lake() {
    @Override
    public boolean configured() {
      return true;
    }

    @Override
    public CompletableFuture<ArrayNode> async(String sql, Object... p) {
      asked.add(sql);
      try {
        return CompletableFuture.completedFuture((ArrayNode) M.readTree(sql.contains("count(*)") ? "[{\"n\":7}]"
            : sql.contains("quarantine.") ? "[{\"source_key\":\"c4c:2\",\"c0\":\"Held\",\"c1\":\"123\"}]"
            : sql.contains("source_key") ? "[{\"source_key\":\"c4c:1\",\"c0\":\"A\",\"c1\":null},{\"source_key\":\"c4c:2\",\"c0\":\"Old\",\"c1\":\"999999999\"}]"
            : "[{\"c0\":\"123456789\"},{\"c0\":\"987654\"},{\"c0\":null}]"));
      } catch (java.io.IOException e) {
        throw new IllegalStateException(e);
      }
    }

    @Override
    public CompletableFuture<ArrayNode> async(Set<String> json, String sql, Object... p) {
      return async(sql, p);
    }

    @Override
    public ArrayNode query(String sql, Object... p) {
      return async(sql, p).join();
    }

    @Override
    public ArrayNode query(Set<String> json, String sql, Object... p) {
      return async(sql, p).join();
    }
  };

  /** The customer contract, with no database behind it. */
  private DqRecords records(DqEvaluator e) {
    Domains domains = new Domains(M);
    return new DqRecords(lake, new ModelAttributes(null, new Catalogue(), domains, lake) {
      @Override
      public Domains.Domain golden(String domain) {
        return domains.get(domain);
      }
    }, null, e);
  }

  @Test
  void theSampleIsBoundedAndSensitiveExamplesAreMasked() {
    List<Map<String, String>> sent = new ArrayList<>();
    DqRecords r = records((test, rows) -> {
      sent.addAll(rows);
      return new DqEvaluator.Outcome(2, List.of(1, 2));
    });
    DqRecords.Preview p = r.preview(new DqTestStore.Target("customer", "repository", null, "tax_number", "pattern"), Map.of("regex", "[0-9]{9}"), 1000);
    assertThat(asked).containsExactly("SELECT tax_number AS c0 FROM staged.customer LIMIT 1000");
    assertThat(sent).hasSize(3);
    assertThat(sent.get(1)).containsEntry("tax_number", "987654");
    assertThat(p.sample()).isEqualTo(3);
    assertThat(p.checked()).isEqualTo(2);
    assertThat(p.failed()).isEqualTo(2);
    assertThat(p.examples()).hasSize(2);
    assertThat(p.examples().get(0)).contains("•").isNotEqualTo("987654");
    assertThat(p.examples().get(1)).isNull();
  }

  @Test
  void theHeldVersionIsTheOneShown() {
    DqTestStore.Test t = new DqTestStore.Test(12, "customer", "repository", null, "tax_number", "pattern", false, false, "a", null, null, null, List.of(), null);
    DqRecords.Failures f = records(null).failing(t, List.of("c4c:1", "c4c:2"));
    assertThat(f.held()).isEqualTo(7);
    assertThat(f.records()).extracting(DqRecords.Failing::sourceKey).containsExactly("c4c:1", "c4c:2");
    assertThat(f.records()).extracting(DqRecords.Failing::held).containsExactly(false, true);
    assertThat(f.records().get(0).value()).isNull();
  }
}
