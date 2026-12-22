package com.nahdetmisr.repoio.feed;

import com.nahdetmisr.repoio.api.UserRef;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/**
 * The stream of Feeds (ARCHITECTURE.md §2.7), read from the tables that hold the events, for one viewer: what the viewer may
 * not see is never read. Nothing here changes data, requests or decisions.
 */
public class FeedStore {
  static final int DAYS = 90, PAGE = 20;

  public record Comment(long id, OffsetDateTime at, UserRef by, String body, boolean deleted, List<String> likes) {}

  /** type: post, request, match or setup; status: what happened; object: the number or name it is about; likes: usernames. */
  public record Item(String key, String type, OffsetDateTime at, UserRef actor, String domain, String status, String object, String title, String record,
      String body, boolean deleted, List<String> likes, List<Comment> comments) {}

  public record Preference(List<String> domains, List<String> records, List<String> saved, OffsetDateTime lastVisit) {}

  public record Unread(String domain, String type, int count) {}

  public record Page(List<Item> items, boolean more, List<Unread> unread, Preference preference, List<UserRef> people) {}

  /** only: null, important, following or saved; item: one item by its key; before and beforeKey: where the last page ended. */
  public record Query(String domain, String type, String q, String only, String item, OffsetDateTime before, String beforeKey) {}

  private static final String STREAM = """
      WITH s AS (
        SELECT 'post:' || p.id AS key, 'post' AS type, p.at, u.username AS actor, p.domain, 'posted' AS status, NULL AS object, NULL AS title, NULL AS record,
               CASE WHEN p.deleted_at IS NULL THEN p.body END AS body, p.deleted_at IS NOT NULL AS deleted
        FROM feed_post p JOIN app_user u ON u.id = p.author_id
        WHERE p.at > now() - make_interval(days => :days)
          AND (p.deleted_at IS NULL OR EXISTS (SELECT 1 FROM feed_comment c WHERE c.item = 'post:' || p.id AND c.deleted_at IS NULL))
        UNION ALL
        SELECT 'request:' || e.id, 'request', e.at, u.username, r.domain, lower(e.to_state), r.cr_number, r.type, r.master_id, e.comment, false
        FROM change_request_event e JOIN change_request r ON r.id = e.change_request_id JOIN app_user u ON u.id = e.actor_id
        WHERE e.at > now() - make_interval(days => :days) AND e.to_state <> 'Draft' AND (:steward OR r.requester_id = :me)
        UNION ALL
        SELECT 'match:' || a.id, 'match', a.at, u.username, a.domain, a.action, a.target, a.kind, NULL, a.comment, false
        FROM steward_action a JOIN app_user u ON u.id = a.actor_id WHERE :steward AND a.at > now() - make_interval(days => :days)
        UNION ALL
        SELECT 'model:' || m.id, 'setup', m.published_at, m.published_by, m.domain, 'model', r.name, m.name || ' v' || m.version, NULL, NULL, false
        FROM data_model m JOIN repository r ON r.id = m.repository_id
        WHERE :staff AND m.published_at > now() - make_interval(days => :days)
        UNION ALL
        SELECT 'template:' || v.template || ':' || v.version, 'setup', v.updated_at, v.author, t.domain, 'template', v.template, (v.body ->> 'en') || ' v' || v.version, NULL, NULL, false
        FROM request_template_version v JOIN request_template t ON t.id = v.template
        WHERE :staff AND v.status = 'published' AND v.updated_at > now() - make_interval(days => :days)
        UNION ALL
        SELECT 'list:' || b.id, 'setup', b.decided_at, b.decided_by, (SELECT min(x.domain) FROM ref_list_scope x WHERE x.list = b.list), 'list', b.list, l.name_en, NULL, b.note, false
        FROM ref_batch b JOIN ref_list l ON l.code = b.list
        WHERE :staff AND b.status = 'approved' AND b.decided_at > now() - make_interval(days => :days)
      )
      """;

  private static final String PICK = STREAM + """
      SELECT s.*, u.id AS actor_id, u.display_name FROM s LEFT JOIN app_user u ON u.username = s.actor
      LEFT JOIN feed_preference f ON f.user_id = :me
      WHERE (CAST(:item AS text) IS NULL OR s.key = :item)
        AND (CAST(:domain AS text) IS NULL OR s.domain = :domain)
        AND (CAST(:type AS text) IS NULL OR s.type = :type)
        AND (CAST(:before AS timestamptz) IS NULL OR (s.at, s.key) < (CAST(:before AS timestamptz), CAST(:beforeKey AS text)))
        AND (CAST(:only AS text) IS NULL
          OR :only = 'important' AND (s.type IN ('match', 'setup') OR s.status = 'rejected')
          OR :only = 'following' AND (s.domain = ANY(f.domains) OR s.record = ANY(f.records))
          OR :only = 'saved' AND s.key = ANY(f.saved))
        AND (CAST(:q AS text) IS NULL OR strpos(lower(concat_ws(' ', s.object, s.title, s.record, s.body, s.actor, u.display_name)), lower(:q)) > 0)
      ORDER BY s.at DESC, s.key DESC LIMIT :most""";

  private static final String UNREAD = STREAM + """
      SELECT s.domain, s.type, count(*) AS n FROM s JOIN feed_preference f ON f.user_id = :me
      WHERE s.at > f.last_visit AND s.actor <> :user GROUP BY 1, 2""";

  private final Jdbi jdbi;

  public FeedStore(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  public Page page(UserPrincipal me, Query q) {
    return jdbi.withHandle(h -> {
      List<Item> found = items(h, me, q, PAGE + 1);
      boolean more = found.size() > PAGE;
      List<Item> items = more ? found.subList(0, PAGE) : found;
      List<Unread> unread = viewer(h.createQuery(UNREAD), me).bind("user", me.username())
          .map((rs, c) -> new Unread(rs.getString("domain"), rs.getString("type"), rs.getInt("n"))).list();
      return new Page(items, more, unread, preference(h, me.id()), people(h, items));
    });
  }

  /** One item as this viewer sees it, or empty: it does not exist, is too old, or is not for them. */
  public List<Item> item(UserPrincipal me, String key) {
    return jdbi.withHandle(h -> items(h, me, new Query(null, null, null, null, key, null, null), 1));
  }

  private static org.jdbi.v3.core.statement.Query viewer(org.jdbi.v3.core.statement.Query x, UserPrincipal me) {
    return x.bind("me", me.id()).bind("steward", me.has(Role.STEWARD)).bind("staff", me.has(Role.STEWARD) || me.has(Role.ADMIN)).bind("days", DAYS);
  }

  private static List<Item> items(Handle h, UserPrincipal me, Query q, int most) {
    Map<String, List<String>> likes = new LinkedHashMap<>();
    Map<String, List<Comment>> comments = new LinkedHashMap<>();
    List<Item> out = viewer(h.createQuery(PICK), me).bind("item", q.item()).bind("domain", q.domain()).bind("type", q.type()).bind("q", q.q())
        .bind("only", q.only()).bind("before", q.before()).bind("beforeKey", q.beforeKey()).bind("most", most)
        .map((rs, c) -> {
          String key = rs.getString("key");
          return new Item(key, rs.getString("type"), rs.getObject("at", OffsetDateTime.class), user(rs, "actor_id", "actor", "display_name"),
              rs.getString("domain"), rs.getString("status"), rs.getString("object"), rs.getString("title"), rs.getString("record"), rs.getString("body"),
              rs.getBoolean("deleted"), likes.computeIfAbsent(key, k -> new ArrayList<>()), comments.computeIfAbsent(key, k -> new ArrayList<>()));
        }).list();
    if (out.isEmpty()) {
      return out;
    }
    h.createQuery("SELECT c.item, c.id, c.at, CASE WHEN c.deleted_at IS NULL THEN c.body END AS body, c.deleted_at IS NOT NULL AS deleted, "
            + "u.id AS uid, u.username, u.display_name FROM feed_comment c JOIN app_user u ON u.id = c.author_id WHERE c.item = ANY(:k) ORDER BY c.id")
        .bindArray("k", String.class, List.copyOf(comments.keySet()))
        .map((rs, c) -> {
          List<String> l = likes.computeIfAbsent("comment:" + rs.getLong("id"), k -> new ArrayList<>());
          return comments.get(rs.getString("item")).add(new Comment(rs.getLong("id"), rs.getObject("at", OffsetDateTime.class),
              user(rs, "uid", "username", "display_name"), rs.getString("body"), rs.getBoolean("deleted"), l));
        }).list();
    h.createQuery("SELECT l.item, u.username FROM feed_like l JOIN app_user u ON u.id = l.user_id WHERE l.item = ANY(:k) ORDER BY l.at")
        .bindArray("k", String.class, List.copyOf(likes.keySet()))
        .map((rs, c) -> likes.get(rs.getString("item")).add(rs.getString("username"))).list();
    return out;
  }

  /** Everyone a page names by username only: who liked, and who is mentioned in a text. */
  private static List<UserRef> people(Handle h, List<Item> items) {
    java.util.Set<String> names = new java.util.TreeSet<>();
    for (Item i : items) {
      names.addAll(i.likes());
      names.addAll(Discussion.mentioned(i.body()));
      i.comments().forEach(c -> {
        names.addAll(c.likes());
        names.addAll(Discussion.mentioned(c.body()));
      });
    }
    return names.isEmpty() ? List.of() : h.createQuery("SELECT id, username, display_name FROM app_user WHERE username = ANY(:n)")
        .bindArray("n", String.class, List.copyOf(names)).map((rs, c) -> user(rs, "id", "username", "display_name")).list();
  }

  public void prefer(UUID me, List<String> domains, List<String> records, List<String> saved) {
    jdbi.useHandle(h -> h.createUpdate("INSERT INTO feed_preference (user_id, domains, records, saved) VALUES (:me, :d, :r, :s) "
            + "ON CONFLICT (user_id) DO UPDATE SET domains = :d, records = :r, saved = :s")
        .bind("me", me).bindArray("d", String.class, domains).bindArray("r", String.class, records).bindArray("s", String.class, saved).execute());
  }

  public void visited(UUID me) {
    jdbi.useHandle(h -> h.createUpdate("INSERT INTO feed_preference (user_id, last_visit) VALUES (:me, now()) "
        + "ON CONFLICT (user_id) DO UPDATE SET last_visit = now()").bind("me", me).execute());
  }

  public Preference preference(UUID me) {
    return jdbi.withHandle(h -> preference(h, me));
  }

  private static Preference preference(Handle h, UUID me) {
    return h.createQuery("SELECT * FROM feed_preference WHERE user_id = :me").bind("me", me)
        .map((rs, c) -> new Preference(strings(rs, "domains"), strings(rs, "records"), strings(rs, "saved"), rs.getObject("last_visit", OffsetDateTime.class)))
        .findOne().orElse(new Preference(List.of(), List.of(), List.of(), null));
  }

  private static List<String> strings(ResultSet rs, String column) throws SQLException {
    return List.of((String[]) rs.getArray(column).getArray());
  }

  private static UserRef user(ResultSet rs, String id, String name, String label) throws SQLException {
    UUID u = rs.getObject(id, UUID.class);
    return u == null ? null : new UserRef(u, rs.getString(name), rs.getString(label));
  }
}
