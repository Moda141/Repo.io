package com.nahdetmisr.repoio.auth;

import com.nahdetmisr.repoio.users.NewUser;
import com.nahdetmisr.repoio.users.UserStore;
import java.util.EnumSet;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * First start (ADR-0026): when there is no user yet, create "admin" with the configured password. Outside dev the
 * service refuses to start with the password "admin" or one shorter than 12 characters.
 */
public class BootstrapAdmin {
  private static final Logger LOG = LoggerFactory.getLogger(BootstrapAdmin.class);

  private final UserStore users;
  private final PasswordHasher hasher;
  private final boolean dev;

  public BootstrapAdmin(UserStore users, PasswordHasher hasher, boolean dev) {
    this.users = users;
    this.hasher = hasher;
    this.dev = dev;
  }

  public void run(String password) {
    if (users.count() > 0) {
      return;
    }
    if (password == null || password.isEmpty()) {
      throw new IllegalStateException(
          "No user exists yet: set REPOIO_BOOTSTRAP_ADMIN_PASSWORD to create the first account, admin.");
    }
    if (!dev && !PasswordPolicy.strongEnoughForProduction(password)) {
      throw new IllegalStateException("REPOIO_BOOTSTRAP_ADMIN_PASSWORD is too weak for a non-dev environment: "
          + "use at least 12 characters and not 'admin'. The password 'admin' is for local Docker only.");
    }
    users.jdbi().useTransaction(h -> {
      var id = users.create(h, new NewUser("admin", null, "Administrator", "المسؤول", null, null, null, null, null, null),
          "bootstrap", hasher.hash(password), EnumSet.of(Role.ADMIN));
      users.audit(h, "admin", id, "bootstrap", true, "first account created", null);
    });
    LOG.info("Created the first account, admin. A new password is asked for at the first sign-in.");
  }
}
