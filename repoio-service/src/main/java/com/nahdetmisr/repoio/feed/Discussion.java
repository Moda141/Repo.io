package com.nahdetmisr.repoio.feed;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/** Posts, comments, likes and mentions (ADR-0012 §1): conversation only. The audit trail records who and when, not the text. */
public class Discussion {
  /** Who wrote a post or a comment, whether it is gone, and the item it belongs to. */
  public record Written(UUID author, boolean deleted, String item) {}

  private static final Pattern MENTION = Pattern.compile("(?<![\\w.])@([\\w.%+-]+(?:@[\\w-]+(?:\\.[\\w-]+)+)?)");

  private final Jdbi jdbi;

  public Discussion(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  /** The usernames a text mentions: "@" and the name, which may be an e-mail address; a full stop after it is not part of it. */
  static Set<String> mentioned(String body) {
    Set<String> out = new LinkedHashSet<>();
    if (body != null) {
      Matcher m = MENTION.matcher(body);
      while (m.find()) {
        out.add(m.group(1).replaceAll("\\.+$", "").toLowerCase(java.util.Locale.ROOT));
      }
    }
    return out;
  }

  public String post(String domain, UUID by, String who, String body) {
    return jdbi.inTransaction(h -> {
      String item = "post:" + h.createQuery("INSERT INTO feed_post (domain, author_id, body) VALUES (:d, :a, :b) RETURNING id")
          .bind("d", domain).bind("a", by).bind("b", body).mapTo(Long.class).one();
      mention(h, item, null, by, body);
      audit(h, who, item, "post");
      return item;
    });
  }

  public void comment(String item, UUID by, String who, String body) {
    jdbi.useTransaction(h -> {
      long id = h.createQuery("INSERT INTO feed_comment (item, author_id, body) VALUES (:i, :a, :b) RETURNING id")
          .bind("i", item).bind("a", by).bind("b", body).mapTo(Long.class).one();
      mention(h, item, id, by, body);
      audit(h, who, "comment:" + id, "comment");
    });
  }

  private static void mention(Handle h, String item, Long comment, UUID by, String body) {
    Set<String> names = mentioned(body);
    if (!names.isEmpty()) {
      h.createUpdate("INSERT INTO feed_mention (item, comment_id, user_id, by_id) SELECT :i, :c, id, :by FROM app_user WHERE active AND username = ANY(:n) AND id <> :by")
          .bind("i", item).bind("c", comment).bind("by", by).bindArray("n", String.class, List.copyOf(names)).execute();
    }
  }

  public Optional<Written> post(long id) {
    return written("SELECT author_id, deleted_at IS NOT NULL AS gone, 'post:' || id AS item FROM feed_post WHERE id = :i", id);
  }

  public Optional<Written> comment(long id) {
    return written("SELECT author_id, deleted_at IS NOT NULL AS gone, item FROM feed_comment WHERE id = :i", id);
  }

  private Optional<Written> written(String sql, long id) {
    return jdbi.withHandle(h -> h.createQuery(sql).bind("i", id)
        .map((rs, c) -> new Written(rs.getObject("author_id", UUID.class), rs.getBoolean("gone"), rs.getString("item"))).findOne());
  }

  /** The text stays in the table for moderation and is never served again; its mentions stop. */
  public void deletePost(long id, String who, boolean moderation) {
    jdbi.useTransaction(h -> {
      h.createUpdate("UPDATE feed_post SET deleted_at = now() WHERE id = :i AND deleted_at IS NULL").bind("i", id).execute();
      h.createUpdate("DELETE FROM feed_mention WHERE item = :k AND comment_id IS NULL").bind("k", "post:" + id).execute();
      audit(h, who, "post:" + id, moderation ? "hide" : "delete");
    });
  }

  public void deleteComment(long id, String who, boolean moderation) {
    jdbi.useTransaction(h -> {
      h.createUpdate("UPDATE feed_comment SET deleted_at = now() WHERE id = :i AND deleted_at IS NULL").bind("i", id).execute();
      h.createUpdate("DELETE FROM feed_mention WHERE comment_id = :i").bind("i", id).execute();
      audit(h, who, "comment:" + id, moderation ? "hide" : "delete");
    });
  }

  public void like(String key, UUID me, boolean liked) {
    jdbi.useHandle(h -> h.createUpdate(liked ? "INSERT INTO feed_like (item, user_id) VALUES (:k, :me) ON CONFLICT DO NOTHING"
        : "DELETE FROM feed_like WHERE item = :k AND user_id = :me").bind("k", key).bind("me", me).execute());
  }

  private static void audit(Handle h, String who, String target, String action) {
    h.createUpdate("INSERT INTO config_event (actor, kind, target, action) VALUES (:a, 'feed', :t, :x)")
        .bind("a", who).bind("t", target).bind("x", action).execute();
  }
}
