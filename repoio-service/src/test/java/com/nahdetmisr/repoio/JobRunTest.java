package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/**
 * Run now (openspec/changes/console-run-now) and the Airflow job and run lists (openspec/changes/raw-before-repository):
 * who may start or list a job and which jobs. Starting one in a real Airflow is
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

  @Test
  void onlyStewardsAndAdminsListJobsAndTheirRuns() {
    int port = APP.getLocalPort();
    Http requester = Fixtures.user(port, "REQUESTER");
    Http steward = Fixtures.user(port, "STEWARD");
    assertThat(requester.get("/api/v1/jobs").status()).isEqualTo(403);
    assertThat(requester.get("/api/v1/jobs/" + DAG + "/runs").status()).isEqualTo(403);
    assertThat(steward.get("/api/v1/jobs/some_other_dag/runs").status()).isEqualTo(400);
    // no Airflow here: Data jobs falls back to the runs ingest recorded, and says why
    Http.Res jobs = steward.get("/api/v1/jobs");
    assertThat(jobs.status()).isEqualTo(503);
    assertThat(jobs.body().path("code").asText()).isEqualTo("airflow_not_configured");
    assertThat(steward.get("/api/v1/jobs/" + DAG + "/runs?limit=5").status()).isEqualTo(503);
    // stop and pause: the same rules
    assertThat(requester.post("/api/v1/jobs/" + DAG + "/runs/manual__1/stop", Map.of()).status()).isEqualTo(403);
    assertThat(requester.post("/api/v1/jobs/" + DAG + "/pause", Map.of("paused", true)).status()).isEqualTo(403);
    assertThat(steward.post("/api/v1/jobs/some_other_dag/pause", Map.of("paused", true)).status()).isEqualTo(400);
    assertThat(steward.post("/api/v1/jobs/" + DAG + "/pause", Map.of()).status()).isEqualTo(503);
    assertThat(steward.post("/api/v1/jobs/" + DAG + "/runs/manual__1/stop", Map.of()).status()).isEqualTo(503);
  }
}
