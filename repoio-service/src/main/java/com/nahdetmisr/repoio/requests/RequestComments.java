package com.nahdetmisr.repoio.requests;

import com.nahdetmisr.repoio.api.UserRef;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;

/** The conversation on a change request: added to, never edited; it moves nothing (CLAUDE.md rule 16). */
public class RequestComments {
  static final int MAX = 2000;

  public record Comment(long id, OffsetDateTime at, UserRef author, String body) {}

  private final Jdbi jdbi;

  public RequestComments(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  public List<Comment> of(UUID request) {
    return jdbi.withHandle(h -> h.createQuery("SELECT c.id, c.at, c.body, u.id AS uid, u.username, u.display_name "
            + "FROM change_request_comment c JOIN app_user u ON u.id = c.author_id WHERE c.change_request_id = :r ORDER BY c.id")
        .bind("r", request)
        .map((rs, x) -> new Comment(rs.getLong("id"), rs.getObject("at", OffsetDateTime.class),
            new UserRef(rs.getObject("uid", UUID.class), rs.getString("username"), rs.getString("display_name")), rs.getString("body")))
        .list());
  }

  public void add(UUID request, UUID author, String body) {
    jdbi.useHandle(h -> h.createUpdate("INSERT INTO change_request_comment (change_request_id, author_id, body) VALUES (:r, :a, :b)")
        .bind("r", request).bind("a", author).bind("b", body).execute());
  }
}
