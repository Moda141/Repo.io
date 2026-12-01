package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/**
 * Run now (openspec/changes/console-run-now): who may start a job and which jobs. Starting one in a real Airflow is
 * checked by the trial e2e on the Docker stack.
 */
@ExtendWith(DropwizardExtensionsSupport.class)
class JobRunTest {
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(TestDb.freshDatabase(), "dev", "admin");
  static final String DAG = "customer__customer-master__sync__c4c_customer_pull";

  @Test
  void onlyStewardsAndAdminsStartRepoioJobs() {
    int port = APP.getLocalPort();
    Http steward = Fixtures.user(port, "STEWARD");
    assertThat(Fixtures.user(port, "REQUESTER").post("/api/v1/jobs/" + DAG + "/runs", Map.of()).status()).isEqualTo(403);
    assertThat(steward.post("/api/v1/jobs/some_other_dag/runs", Map.of()).status()).isEqualTo(400);
    assertThat(steward.post("/api/v1/jobs/galaxy__x__sync__pull/runs", Map.of()).status()).isEqualTo(400);
    assertThat(steward.post("/api/v1/jobs/" + DAG + "/runs", Map.of("maxRecords", -1)).status()).isEqualTo(400);
    // this test service has no Airflow: the reason comes back, nothing is pretended
    Http.Res none = steward.post("/api/v1/jobs/" + DAG + "/runs", Map.of("maxRecords", 100));
    assertThat(none.status()).isEqualTo(503);
    assertThat(none.body().path("code").asText()).isEqualTo("airflow_not_configured");
  }
}
