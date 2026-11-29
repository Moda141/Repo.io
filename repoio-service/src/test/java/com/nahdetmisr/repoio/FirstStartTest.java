package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nahdetmisr.repoio.auth.BootstrapAdmin;
import com.nahdetmisr.repoio.auth.PasswordHasher;
import com.nahdetmisr.repoio.users.UserStore;
import io.dropwizard.db.DataSourceFactory;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.util.Map;
import org.jdbi.v3.core.Jdbi;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** First start outside dev (ADR-0026): weak bootstrap passwords are refused; a password change is required. */
@ExtendWith(DropwizardExtensionsSupport.class)
class FirstStartTest {
  static final String PROD_DB = TestDb.freshDatabase();
  static final String STRONG = "Bootstrap2026Pass";
  static final DropwizardAppExtension<RepoioConfiguration> PROD = AppTestBase.app(PROD_DB, "prod", STRONG);

  @Test
  void outsideDevThePasswordAdminIsRefused() {
    String url = TestDb.freshDatabase();
    DataSourceFactory f = new DataSourceFactory();
    f.setUrl(url);
    f.setUser(TestDb.PG.getUsername());
    f.setPassword(TestDb.PG.getPassword());
    com.nahdetmisr.repoio.db.Migrations.migrate(f);
    UserStore users = new UserStore(Jdbi.create(url, TestDb.PG.getUsername(), TestDb.PG.getPassword()));
    BootstrapAdmin prod = new BootstrapAdmin(users, new PasswordHasher(), false);
    assertThatThrownBy(() -> prod.run("admin")).isInstanceOf(IllegalStateException.class);
    assertThatThrownBy(() -> prod.run("short1")).isInstanceOf(IllegalStateException.class);
    assertThatThrownBy(() -> prod.run("")).isInstanceOf(IllegalStateException.class);
    assertThat(users.count()).isZero();
    new BootstrapAdmin(users, new PasswordHasher(), true).run("admin");
    assertThat(users.count()).isEqualTo(1);
  }

  @Test
  void outsideDevTheFirstPasswordMustBeChangedBeforeAnythingElse() {
    Http admin = new Http(PROD.getLocalPort());
    Http.Res in = admin.signIn("admin", STRONG);
    assertThat(in.status()).isEqualTo(200);
    assertThat(in.body().path("changeLaterAllowed").asBoolean()).isFalse();
    assertThat(in.header("Set-Cookie").orElseThrow()).contains("Secure");
    Http.Res blocked = admin.get("/api/v1/users");
    assertThat(blocked.status()).isEqualTo(403);
    assertThat(blocked.code()).isEqualTo("password_change_required");
    assertThat(admin.get("/api/v1/auth/me").status()).isEqualTo(200);
    assertThat(admin.post("/api/v1/auth/password", Map.of("currentPassword", STRONG, "newPassword", "Changed2026Pass"))
        .status()).isEqualTo(204);
    assertThat(admin.get("/api/v1/users").status()).isEqualTo(200);
  }
}
