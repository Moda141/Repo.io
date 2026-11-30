package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** The control plane keeps its rules: append-only audit, and no golden-record tables in Postgres. */
@ExtendWith(DropwizardExtensionsSupport.class)
class DatabaseRulesTest {
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.dev();

  @org.junit.jupiter.api.BeforeAll
  static void repositories() {
    Fixtures.repositories(APP.getLocalPort());
  }

  static Connection db() throws SQLException {
    return DriverManager.getConnection(TestDb.PG.getJdbcUrl(), TestDb.PG.getUsername(), TestDb.PG.getPassword());
  }

  @Test
  void historyAndSignInAuditAreAppendOnly() throws Exception {
    Http requester = Fixtures.user(APP.getLocalPort(), "REQUESTER");
    requester.post("/api/v1/changeRequests", Map.of("type", "Create", "repository", "customer-master", "payload",
        Fixtures.validCustomer()));
    try (Connection c = db()) {
      assertThatThrownBy(() -> c.createStatement().executeUpdate("UPDATE change_request_event SET comment = 'x'"))
          .hasMessageContaining("append-only");
      assertThatThrownBy(() -> c.createStatement().executeUpdate("DELETE FROM change_request_event"))
          .hasMessageContaining("append-only");
      assertThatThrownBy(() -> c.createStatement().executeUpdate("DELETE FROM auth_event"))
          .hasMessageContaining("append-only");
    }
  }

  @Test
  void noGoldenRecordTablesInTheControlPlane() throws Exception {
    try (Connection c = db(); ResultSet rs = c.createStatement().executeQuery(
        "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE '%golden%'")) {
      rs.next();
      assertThat(rs.getInt(1)).isZero();
    }
  }

  @Test
  void passwordsAreStoredAsArgon2idHashes() throws Exception {
    try (Connection c = db(); ResultSet rs = c.createStatement().executeQuery(
        "SELECT password_hash FROM app_user WHERE username = 'admin'")) {
      rs.next();
      assertThat(rs.getString(1)).startsWith("$argon2id$v=19$").doesNotContain("admin");
    }
  }
}
