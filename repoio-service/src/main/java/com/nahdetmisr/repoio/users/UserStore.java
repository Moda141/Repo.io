package com.nahdetmisr.repoio.users;

import com.nahdetmisr.repoio.auth.Role;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/** Users, roles and the sign-in audit in the control plane. */
public class UserStore {
  private static final String COLS = "u.id, u.username, u.email, u.display_name, u.display_name_ar, u.employee_id, "
      + "u.job_title_en, u.job_title_ar, u.team_id, u.manager_email, u.mobile, u.source, u.password_hash, "
      + "u.must_change_password, u.active, u.last_sign_in_at, u.valid_from, u.valid_to";

  /** The platform's own account (V2): it signs what the platform does and is no person. */
  public static final String SYSTEM = "repoio-system";

  private final Jdbi jdbi;

  public UserStore(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  public Jdbi jdbi() {
    return jdbi;
  }

  public long count() {
    return jdbi.withHandle(h -> h.createQuery("SELECT count(*) FROM app_user WHERE username <> 'repoio-system'").mapTo(Long.class).one());
  }

  public Optional<User> byUsername(String username) {
    return jdbi.withHandle(h -> h.createQuery("SELECT " + COLS + " FROM app_user u WHERE u.username = :u")
        .bind("u", username.toLowerCase()).map((rs, ctx) -> row(rs)).findOne().map(u -> withRoles(h, u)));
  }

  public Optional<User> byId(UUID id) {
    return jdbi.withHandle(h -> h.createQuery("SELECT " + COLS + " FROM app_user u WHERE u.id = :id")
        .bind("id", id).map((rs, ctx) -> row(rs)).findOne().map(u -> withRoles(h, u)));
  }

  /** The people with an account, never the platform's own. */
  public List<User> list() {
    return jdbi.withHandle(h -> {
      List<User> users = h.createQuery("SELECT " + COLS + " FROM app_user u WHERE u.username <> :sys ORDER BY u.username")
          .bind("sys", SYSTEM).map((rs, ctx) -> row(rs)).list();
      Map<UUID, Set<Role>> roles = new HashMap<>();
      h.createQuery("SELECT user_id, role FROM user_role")
          .map((rs, ctx) -> Map.entry(rs.getObject("user_id", UUID.class), Role.valueOf(rs.getString("role"))))
          .forEach(e -> roles.computeIfAbsent(e.getKey(), k -> EnumSet.noneOf(Role.class)).add(e.getValue()));
      return users.stream().map(u -> copy(u, roles.getOrDefault(u.id(), EnumSet.noneOf(Role.class)))).toList();
    });
  }

  /** Existing usernames, e-mails and employee IDs, for import duplicate checks. */
  public Set<String> existingKeys() {
    return jdbi.withHandle(h -> new java.util.HashSet<>(h.createQuery(
            "SELECT username FROM app_user UNION SELECT lower(email) FROM app_user WHERE email IS NOT NULL "
                + "UNION SELECT 'emp:' || employee_id FROM app_user WHERE employee_id IS NOT NULL")
        .mapTo(String.class).list()));
  }

  public UUID create(Handle h, NewUser n, String source, String passwordHash, Set<Role> roles) {
    UUID id = UUID.randomUUID();
    h.createUpdate("INSERT INTO app_user (id, username, email, display_name, display_name_ar, employee_id, "
            + "job_title_en, job_title_ar, team_id, manager_email, mobile, source, password_hash, must_change_password) "
            + "VALUES (:id, :username, :email, :dn, :dnAr, :emp, :jtEn, :jtAr, :team, :mgr, :mobile, :source, :hash, TRUE)")
        .bind("id", id).bind("username", n.username().toLowerCase()).bind("email", n.email())
        .bind("dn", n.displayName()).bind("dnAr", n.displayNameAr()).bind("emp", n.employeeId())
        .bind("jtEn", n.jobTitleEn()).bind("jtAr", n.jobTitleAr()).bind("team", n.teamId())
        .bind("mgr", n.managerEmail()).bind("mobile", n.mobile()).bind("source", source).bind("hash", passwordHash).execute();
    for (Role r : roles) {
      h.createUpdate("INSERT INTO user_role (user_id, role) VALUES (:id, :role)").bind("id", id)
          .bind("role", r.name()).execute();
    }
    return id;
  }

  public void setRoles(UUID id, Set<Role> roles) {
    jdbi.useTransaction(h -> {
      h.createUpdate("DELETE FROM user_role WHERE user_id = :id").bind("id", id).execute();
      for (Role r : roles) {
        h.createUpdate("INSERT INTO user_role (user_id, role) VALUES (:id, :role)").bind("id", id)
            .bind("role", r.name()).execute();
      }
      h.createUpdate("UPDATE app_user SET updated_at = now() WHERE id = :id").bind("id", id).execute();
    });
  }

  /** What an administrator may correct after creation; the employee ID and the e-mail identify the account and stay. */
  public void updateProfile(Handle h, UUID id, NewUser n) {
    h.createUpdate("UPDATE app_user SET display_name = :dn, display_name_ar = :dnAr, job_title_en = :jtEn, job_title_ar = :jtAr, "
            + "team_id = :team, manager_email = :mgr, mobile = :mobile, updated_at = now() WHERE id = :id")
        .bind("dn", n.displayName()).bind("dnAr", n.displayNameAr()).bind("jtEn", n.jobTitleEn()).bind("jtAr", n.jobTitleAr())
        .bind("team", n.teamId()).bind("mgr", n.managerEmail()).bind("mobile", n.mobile()).bind("id", id).execute();
  }

  public void setPassword(UUID id, String hash, boolean mustChange) {
    jdbi.useHandle(h -> h.createUpdate(
            "UPDATE app_user SET password_hash = :h, must_change_password = :m, updated_at = now() WHERE id = :id")
        .bind("h", hash).bind("m", mustChange).bind("id", id).execute());
  }

  public void markSignedIn(UUID id) {
    jdbi.useHandle(h -> h.createUpdate("UPDATE app_user SET last_sign_in_at = now() WHERE id = :id")
        .bind("id", id).execute());
  }

  /** Locks or unlocks a user. False, and nothing changed, when it would leave no active administrator. */
  public boolean setActive(UUID id, boolean active) {
    return jdbi.inTransaction(h -> {
      if (!active && lastAdmin(h, id)) {
        return false;
      }
      h.createUpdate("UPDATE app_user SET active = :a, updated_at = now() WHERE id = :id").bind("a", active).bind("id", id).execute();
      return true;
    });
  }

  /** Sets the days a user is valid. False, and nothing changed, when no administrator without a last day would be left. */
  public boolean setValidity(UUID id, Validity v) {
    return jdbi.inTransaction(h -> {
      if ((v.from() != null || v.to() != null) && lastAdmin(h, id)) {
        return false;
      }
      h.createUpdate("UPDATE app_user SET valid_from = :f, valid_to = :t, updated_at = now() WHERE id = :id")
          .bind("f", v.from()).bind("t", v.to()).bind("id", id).execute();
      return true;
    });
  }

  /**
   * Whether this is the only administrator who can always sign in. The administrators' rows are locked first, so two of
   * them acting on each other cannot both succeed.
   */
  private static boolean lastAdmin(Handle h, UUID id) {
    List<UUID> admins = h.createQuery("SELECT u.id FROM app_user u JOIN user_role r ON r.user_id = u.id "
        + "WHERE r.role = 'ADMIN' AND u.active AND u.valid_from IS NULL AND u.valid_to IS NULL ORDER BY u.id FOR UPDATE OF u")
        .mapTo(UUID.class).list();
    return admins.size() == 1 && admins.contains(id);
  }

  /** Appends to the sign-in audit (append-only table). Never receives a password. */
  public void audit(String username, UUID userId, String event, boolean success, String detail, String client) {
    jdbi.useHandle(h -> audit(h, username, userId, event, success, detail, client));
  }

  public void audit(Handle h, String username, UUID userId, String event, boolean success, String detail,
      String client) {
    h.createUpdate("INSERT INTO auth_event (username, user_id, event, success, detail, client_address) "
            + "VALUES (:u, CAST(:id AS uuid), :e, :s, :d, :c)")
        .bind("u", username == null ? "" : username.toLowerCase()).bind("id", userId == null ? null : userId.toString()).bind("e", event)
        .bind("s", success).bind("d", detail).bind("c", client).execute();
  }

  /**
   * Failed sign-ins for a user name in the last 15 minutes after its last success. Counted for any user name,
   * existing or not, so a lock never tells whether an account exists.
   */
  public List<OffsetDateTime> recentFailures(String username) {
    return jdbi.withHandle(h -> h.createQuery(
            "SELECT at FROM auth_event WHERE event = 'signin' AND username = :u AND NOT success "
                + "AND at > now() - interval '15 minutes' "
                + "AND at > coalesce((SELECT max(at) FROM auth_event WHERE event = 'signin' AND username = :u "
                + "AND success), '-infinity'::timestamptz) ORDER BY at")
        .bind("u", username.toLowerCase()).map((rs, ctx) -> rs.getObject("at", OffsetDateTime.class)).list());
  }

  private static User row(ResultSet rs) throws SQLException {
    return new User(rs.getObject("id", UUID.class), rs.getString("username"), rs.getString("email"),
        rs.getString("display_name"), rs.getString("display_name_ar"), rs.getString("employee_id"),
        rs.getString("job_title_en"), rs.getString("job_title_ar"), rs.getString("team_id"),
        rs.getString("manager_email"), rs.getString("mobile"), rs.getString("source"), rs.getString("password_hash"),
        rs.getBoolean("must_change_password"), rs.getBoolean("active"),
        rs.getObject("last_sign_in_at", OffsetDateTime.class), rs.getObject("valid_from", LocalDate.class),
        rs.getObject("valid_to", LocalDate.class), EnumSet.noneOf(Role.class));
  }

  private static User withRoles(Handle h, User u) {
    Set<Role> roles = EnumSet.noneOf(Role.class);
    h.createQuery("SELECT role FROM user_role WHERE user_id = :id").bind("id", u.id()).mapTo(String.class)
        .forEach(r -> roles.add(Role.valueOf(r)));
    return copy(u, roles);
  }

  private static User copy(User u, Set<Role> roles) {
    return new User(u.id(), u.username(), u.email(), u.displayName(), u.displayNameAr(), u.employeeId(),
        u.jobTitleEn(), u.jobTitleAr(), u.teamId(), u.managerEmail(), u.mobile(), u.source(), u.passwordHash(),
        u.mustChangePassword(), u.active(), u.lastSignInAt(), u.validFrom(), u.validTo(), roles);
  }
}
