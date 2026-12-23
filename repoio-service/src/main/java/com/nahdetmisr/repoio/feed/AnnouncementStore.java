package com.nahdetmisr.repoio.feed;

import com.nahdetmisr.repoio.api.ProblemException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/** Announcements and their life: draft, published for a window, retired. */
public class AnnouncementStore {
  static final int DAYS = 90;

  /** audienceRole null: everyone. state: draft, scheduled, live, expired or retired, by the clock of the database. */
  public record Announcement(long id, String type, String titleEn, String titleAr, String bodyEn, String bodyAr, String audienceRole,
      OffsetDateTime from, OffsetDateTime until, boolean pinned, String state, String author, int revision, OffsetDateTime updatedAt) {}

  public record Content(String type, String titleEn, String titleAr, String bodyEn, String bodyAr, String audienceRole,
      OffsetDateTime from, OffsetDateTime until, boolean pinned) {}

  private static final String SELECT = "SELECT a.*, CASE WHEN status <> 'published' THEN status WHEN from_at > now() THEN 'scheduled' "
      + "WHEN until_at <= now() THEN 'expired' ELSE 'live' END AS state FROM announcement a ";

  private final Jdbi jdbi;

  public AnnouncementStore(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  public List<Announcement> all() {
    return jdbi.withHandle(h -> h.createQuery(SELECT + "ORDER BY updated_at DESC").map((rs, c) -> read(rs)).list());
  }

  public Optional<Announcement> get(long id) {
    return jdbi.withHandle(h -> h.createQuery(SELECT + "WHERE id = :i").bind("i", id).map((rs, c) -> read(rs)).findOne());
  }

  /** What reaches these roles: live now, or ended in the last weeks. */
  public List<Announcement> reaching(Set<String> roles) {
    return jdbi.withHandle(h -> h.createQuery("SELECT * FROM (" + SELECT + "WHERE status = 'published' AND from_at <= now() "
            + "AND (until_at IS NULL OR until_at > now() - make_interval(days => :d)) "
            + "AND (audience_role IS NULL OR audience_role = ANY(:r))) x ORDER BY state = 'live' DESC, pinned DESC, from_at DESC LIMIT 50")
        .bind("d", DAYS).bindArray("r", String.class, List.copyOf(roles)).map((rs, c) -> read(rs)).list());
  }

  public int reach(String role) {
    return jdbi.withHandle(h -> h.createQuery("SELECT count(*) FROM app_user u WHERE active AND (CAST(:r AS text) IS NULL OR EXISTS "
        + "(SELECT 1 FROM user_role x WHERE x.user_id = u.id AND x.role IN (:r, 'ADMIN')))").bind("r", role).mapTo(Integer.class).one());
  }

  public long create(Content n, boolean publish, String by) {
    return jdbi.inTransaction(h -> {
      long id = h.createQuery("INSERT INTO announcement (type, title_en, title_ar, body_en, body_ar, audience_role, from_at, until_at, pinned, status, author) "
              + "VALUES (:t, :te, :ta, :be, :ba, :r, :f, :u, :p, :s, :by) RETURNING id")
          .bind("t", n.type()).bind("te", n.titleEn()).bind("ta", n.titleAr()).bind("be", n.bodyEn()).bind("ba", n.bodyAr()).bind("r", n.audienceRole())
          .bind("f", n.from()).bind("u", n.until()).bind("p", n.pinned()).bind("s", publish ? "published" : "draft").bind("by", by).mapTo(Long.class).one();
      audit(h, by, id, publish ? "publish" : "create", n.titleEn());
      return id;
    });
  }

  /** Saves a draft or what is published and not over; publish: a draft becomes published. */
  public void save(Announcement a, int revision, Content n, boolean publish, String by) {
    jdbi.useTransaction(h -> {
      int k = h.createUpdate("UPDATE announcement SET type = :t, title_en = :te, title_ar = :ta, body_en = :be, body_ar = :ba, audience_role = :r, from_at = :f, "
              + "until_at = :u, pinned = :p, status = CASE WHEN :pub THEN 'published' ELSE status END, revision = revision + 1, updated_at = now() "
              + "WHERE id = :i AND revision = :rev")
          .bind("t", n.type()).bind("te", n.titleEn()).bind("ta", n.titleAr()).bind("be", n.bodyEn()).bind("ba", n.bodyAr()).bind("r", n.audienceRole())
          .bind("f", n.from()).bind("u", n.until()).bind("p", n.pinned()).bind("pub", publish).bind("i", a.id()).bind("rev", revision).execute();
      if (k == 0) {
        throw new ProblemException(412, "stale_version", "Someone else saved this announcement since you opened it. Reload it.");
      }
      audit(h, by, a.id(), publish && "draft".equals(a.state()) ? "publish" : "update", n.titleEn());
    });
  }

  public void retire(long id, String by) {
    jdbi.useTransaction(h -> {
      h.createUpdate("UPDATE announcement SET status = 'retired', pinned = false, revision = revision + 1, updated_at = now() WHERE id = :i").bind("i", id).execute();
      audit(h, by, id, "retire", null);
    });
  }

  public void delete(long id, String by) {
    jdbi.useTransaction(h -> {
      h.createUpdate("DELETE FROM announcement WHERE id = :i AND status = 'draft'").bind("i", id).execute();
      audit(h, by, id, "delete", null);
    });
  }

  private static void audit(Handle h, String by, long id, String action, String detail) {
    h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'announcement', :t, :x, :d)")
        .bind("a", by).bind("t", "AN-" + id).bind("x", action).bind("d", detail).execute();
  }

  private static Announcement read(ResultSet rs) throws SQLException {
    return new Announcement(rs.getLong("id"), rs.getString("type"), rs.getString("title_en"), rs.getString("title_ar"), rs.getString("body_en"),
        rs.getString("body_ar"), rs.getString("audience_role"), rs.getObject("from_at", OffsetDateTime.class), rs.getObject("until_at", OffsetDateTime.class),
        rs.getBoolean("pinned"), rs.getString("state"), rs.getString("author"), rs.getInt("revision"), rs.getObject("updated_at", OffsetDateTime.class));
  }
}
