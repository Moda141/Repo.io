package com.nahdetmisr.repoio.notifications;

/** What the discussions in Feeds tell a person (ADR-0012 §2): the subject is the item, the console opens its thread. */
final class FeedNotices {
  /** A mention is told once: the comment that holds it is left out of the comments. */
  static final String SQL = """
      SELECT 'feedMention:' || m.item || ':' || coalesce(m.comment_id, 0), 'talk', 'feedMention', m.at, u.username, m.item, left(coalesce(c.body, p.body), 140)
      FROM feed_mention m JOIN app_user u ON u.id = m.by_id LEFT JOIN feed_comment c ON c.id = m.comment_id
        LEFT JOIN feed_post p ON m.comment_id IS NULL AND 'post:' || p.id = m.item
      WHERE m.user_id = :me AND m.at > now() - make_interval(days => :days)
      UNION ALL
      SELECT 'feedComment:' || c.id, 'talk', 'feedComment', c.at, u.username, c.item, left(c.body, 140)
      FROM feed_comment c JOIN app_user u ON u.id = c.author_id
      WHERE c.at > now() - make_interval(days => :days) AND c.deleted_at IS NULL AND c.author_id <> :me
        AND (EXISTS (SELECT 1 FROM feed_post p WHERE 'post:' || p.id = c.item AND p.author_id = :me)
          OR EXISTS (SELECT 1 FROM feed_comment x WHERE x.item = c.item AND x.author_id = :me AND x.id < c.id))
        AND NOT EXISTS (SELECT 1 FROM feed_mention m WHERE m.comment_id = c.id AND m.user_id = :me)
      UNION ALL
      SELECT 'feedLike:' || w.key || ':' || count(*), 'talk', 'feedLike', max(l.at), (array_agg(u.username ORDER BY l.at DESC))[1], w.item, left(w.body, 140)
      FROM (SELECT 'post:' || id AS key, 'post:' || id AS item, body FROM feed_post WHERE author_id = :me AND deleted_at IS NULL
            UNION ALL SELECT 'comment:' || id, item, body FROM feed_comment WHERE author_id = :me AND deleted_at IS NULL) w
        JOIN feed_like l ON l.item = w.key JOIN app_user u ON u.id = l.user_id
      WHERE l.user_id <> :me AND l.at > now() - make_interval(days => :days) GROUP BY w.key, w.item, w.body
      """;

  private FeedNotices() {}
}
