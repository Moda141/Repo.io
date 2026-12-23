package com.nahdetmisr.repoio.notifications;

import com.nahdetmisr.repoio.api.UserRef;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;

/**
 * A person's tray (ADR-0012 §2), read from the tables that hold the work: requests and their events and comments, waiting
 * list changes, template versions. Only what the person has read is stored.
 */
public class NotificationStore {
  static final int MOST = 50, DAYS = 30;

  /** group: needs or talk; subject: the request number, list code or template id; about: one line on it. */
  public record Notification(String key, String group, String kind, OffsetDateTime at, UserRef actor, String subject, String about, boolean unread) {}

  /** Work waiting for this person; nobody decides their own. */
  private static final String NEEDS = """
      SELECT 'request:' || r.id || ':' || r.version AS key, 'needs' AS grp, 'request' AS kind, r.updated_at AS at,
             u.username AS actor, r.cr_number AS subject, r.type || ' · ' || r.domain AS about
      FROM change_request r JOIN app_user u ON u.id = r.requester_id
      WHERE :steward AND r.state = 'Submitted' AND r.requester_id <> :me
      UNION ALL
      SELECT 'list:' || b.id, 'needs', 'list', b.proposed_at, b.proposed_by, l.code, l.name_en
      FROM ref_batch b JOIN ref_list l ON l.code = b.list
      WHERE b.status = 'proposed' AND b.proposed_by <> :user AND :user IN (l.owner, l.backup)
      UNION ALL
      SELECT 'template:' || v.template || ':' || v.version || ':' || v.revision, 'needs', 'template', v.updated_at, v.author, v.template, v.body ->> 'en'
      FROM request_template_version v WHERE :steward AND v.status = 'inReview' AND v.author <> :user
      UNION ALL
      SELECT 'publish:' || v.template || ':' || v.version, 'needs', 'publish', v.updated_at, v.approver, v.template, v.body ->> 'en'
      FROM request_template_version v WHERE :steward AND v.status = 'approved' AND v.author = :user
      UNION ALL
      SELECT 'dqTest:' || v.test || ':' || v.version || ':' || v.revision, 'needs', 'dqTest', v.updated_at, v.author, v.test::text, v.name_en
      FROM dq_test_version v WHERE :steward AND v.status = 'inReview' AND v.author <> :user
      UNION ALL
      SELECT 'pair:' || p.domain || ':' || b.username || ':' || extract(epoch FROM max(p.assigned_at))::bigint, 'needs', 'pair', max(p.assigned_at), b.username,
             count(*)::text, p.domain
      FROM pair_assignment p JOIN app_user b ON b.id = p.assigned_by
      WHERE p.assignee = :me AND p.assigned_by <> :me AND p.assigned_at > now() - make_interval(days => :days) GROUP BY p.domain, b.username
      """;

  /** What others said or decided about this person's work, in the last weeks. */
  private static final String TALK = """
      SELECT 'comment:' || c.id, 'talk', 'comment', c.at, u.username, r.cr_number, left(c.body, 140)
      FROM change_request_comment c JOIN change_request r ON r.id = c.change_request_id JOIN app_user u ON u.id = c.author_id
      WHERE c.at > now() - make_interval(days => :days) AND c.author_id <> :me AND (r.requester_id = :me
        OR EXISTS (SELECT 1 FROM change_request_comment x WHERE x.change_request_id = r.id AND x.author_id = :me)
        OR EXISTS (SELECT 1 FROM change_request_event x WHERE x.change_request_id = r.id AND x.actor_id = :me))
      UNION ALL
      SELECT 'event:' || e.id, 'talk', lower(e.to_state), e.at, u.username, r.cr_number, coalesce(left(e.comment, 140), r.type || ' · ' || r.domain)
      FROM change_request_event e JOIN change_request r ON r.id = e.change_request_id JOIN app_user u ON u.id = e.actor_id
      WHERE e.at > now() - make_interval(days => :days) AND r.requester_id = :me AND e.to_state IN ('Approved', 'Rejected', 'Deployed')
      UNION ALL
      SELECT 'sentBack:' || v.template || ':' || v.version || ':' || v.revision, 'talk', 'sentBack', v.updated_at, NULL, v.template, left(v.note, 140)
      FROM request_template_version v WHERE v.status = 'draft' AND v.note IS NOT NULL AND v.author = :user AND v.updated_at > now() - make_interval(days => :days)
      UNION ALL
      SELECT 'dqTestBack:' || v.test || ':' || v.version || ':' || v.revision, 'talk', 'dqTestBack', v.updated_at, NULL, v.test::text, left(v.note, 140)
      FROM dq_test_version v WHERE v.status = 'draft' AND v.note IS NOT NULL AND v.author = :user AND v.updated_at > now() - make_interval(days => :days)
      UNION ALL
      SELECT 'dqTestLive:' || v.test || ':' || v.version, 'talk', 'dqTestLive', v.updated_at, v.approver, v.test::text, v.name_en
      FROM dq_test_version v WHERE v.status = 'approved' AND v.approver IS NOT NULL AND v.author = :user AND v.updated_at > now() - make_interval(days => :days)
      UNION ALL
      SELECT 'listDone:' || b.id, 'talk', 'list' || initcap(b.status), b.decided_at, b.decided_by, b.list, left(b.note, 140)
      FROM ref_batch b WHERE b.status IN ('approved', 'rejected') AND b.proposed_by = :user AND b.decided_by <> :user
        AND b.decided_at > now() - make_interval(days => :days)
      """;

  private static final String READ = "WITH n AS (" + NEEDS + "UNION ALL\n" + TALK + "UNION ALL\n" + FeedNotices.SQL + """
      ) SELECT n.*, a.id AS actor_id, a.display_name AS actor_name,
          NOT (n.at <= coalesce((SELECT all_until FROM notification_read_all WHERE user_id = :me), '-infinity')
            OR EXISTS (SELECT 1 FROM notification_read x WHERE x.user_id = :me AND x.key = n.key)) AS unread
      FROM n LEFT JOIN app_user a ON a.username = n.actor
      ORDER BY unread DESC, n.at DESC LIMIT :most""";

  private final Jdbi jdbi;

  public NotificationStore(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  public List<Notification> of(UUID me, String user, boolean steward) {
    return jdbi.withHandle(h -> h.createQuery(READ).bind("me", me).bind("user", user).bind("steward", steward).bind("days", DAYS).bind("most", MOST)
        .map((rs, c) -> {
          UUID actor = rs.getObject("actor_id", UUID.class);
          return new Notification(rs.getString("key"), rs.getString("grp"), rs.getString("kind"), rs.getObject("at", OffsetDateTime.class),
              actor == null ? null : new UserRef(actor, rs.getString("actor"), rs.getString("actor_name")),
              rs.getString("subject"), rs.getString("about"), rs.getBoolean("unread"));
        }).list());
  }

  public void read(UUID me, String key) {
    jdbi.useHandle(h -> h.createUpdate("INSERT INTO notification_read (user_id, key) VALUES (:me, :k) ON CONFLICT DO NOTHING")
        .bind("me", me).bind("k", key).execute());
  }

  public void readAll(UUID me) {
    jdbi.useTransaction(h -> {
      h.createUpdate("INSERT INTO notification_read_all (user_id, all_until) VALUES (:me, now()) ON CONFLICT (user_id) DO UPDATE SET all_until = now()")
          .bind("me", me).execute();
      h.createUpdate("DELETE FROM notification_read WHERE user_id = :me").bind("me", me).execute();
    });
  }
}
