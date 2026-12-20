package com.nahdetmisr.repoio.golden;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** The helicopter view's links (openspec/changes/ontology-helicopter-view §6). */
class GoldenLinksResourceTest {
  @Test
  void resolvesAValueByMasterIdSourceKeyOrSourceIdToActiveRecordsOnly() {
    String sql = GoldenLinksResource.sql("customer", "linked_account_id", "employee", 10);
    assertThat(sql).contains("FROM golden.customer WHERE (status IS NULL OR status <> 'Deactivated')")
        .contains("live AS (SELECT master_id FROM golden.employee WHERE (status IS NULL OR status <> 'Deactivated'))")
        .contains("SELECT x.master_id, x.source_key FROM golden.employee_xref x")
        .contains("substr(x.source_key, strpos(x.source_key, ':') + 1)")
        .contains("JOIN live l ON l.master_id = k.master_id")
        .endsWith("LIMIT 10");
    // only master IDs come back, never the attribute's values
    assertThat(sql.substring(sql.lastIndexOf("SELECT DISTINCT"))).startsWith("SELECT DISTINCT a.f, k.master_id AS t FROM");
  }
}
