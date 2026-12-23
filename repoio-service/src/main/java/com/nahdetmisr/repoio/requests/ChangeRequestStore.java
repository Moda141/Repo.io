package com.nahdetmisr.repoio.requests;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.UserRef;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/** Change requests and their append-only history in the control plane. */
public class ChangeRequestStore {
  private static final String SELECT = "SELECT cr.*, r.name AS repository_name, u.username AS requester_username, "
      + "u.display_name AS requester_display_name FROM change_request cr "
      + "JOIN repository r ON r.id = cr.repository_id JOIN app_user u ON u.id = cr.requester_id ";

  private final Jdbi jdbi;
  private final ObjectMapper mapper;

  public ChangeRequestStore(Jdbi jdbi, ObjectMapper mapper) {
    this.jdbi = jdbi;
    this.mapper = mapper;
  }

  public Jdbi jdbi() {
    return jdbi;
  }

  public record Insert(String type, String domain, UUID repositoryId, String masterId, JsonNode payload,
      String reason, String priority, UUID requesterId, Origin origin) {}

  /** The published template version a request was made from, its request-only values and the answer to a possible duplicate. */
  public record Origin(String template, int version, JsonNode custom, String notDuplicate) {}

  public UUID insert(Insert in, int year) {
    return jdbi.inTransaction(h -> {
      long seq = h.createQuery("SELECT nextval('cr_number_seq')").mapTo(Long.class).one();
      UUID id = UUID.randomUUID();
      h.createUpdate("INSERT INTO change_request (id, cr_number, type, domain, repository_id, master_id, payload, "
              + "reason, priority, state, requester_id, template, template_version, custom, not_duplicate, payload_form) VALUES (:id, :nr, :type, :domain, :repo, :master, "
              + "CAST(:payload AS jsonb), :reason, :priority, 'Draft', :req, :tpl, :tplv, CAST(:custom AS jsonb), :nd, :form)")
          .bind("id", id).bind("nr", String.format("CR-%04d-%05d", year, seq)).bind("type", in.type())
          .bind("domain", in.domain()).bind("repo", in.repositoryId()).bind("master", in.masterId())
          .bind("payload", json(in.payload())).bind("reason", in.reason()).bind("priority", in.priority())
          .bind("req", in.requesterId())
          .bind("tpl", in.origin() == null ? null : in.origin().template()).bind("tplv", in.origin() == null ? null : Integer.valueOf(in.origin().version()))
          .bind("custom", json(in.origin() == null ? null : in.origin().custom())).bind("nd", in.origin() == null ? null : in.origin().notDuplicate())
          .bind("form", in.origin() == null ? "entity" : "model").execute();
      event(h, id, in.requesterId(), null, "Draft", null);
      return id;
    });
  }

  public Optional<ChangeRequest> get(UUID id) {
    return jdbi.withHandle(h -> h.createQuery(SELECT + "WHERE cr.id = :id").bind("id", id)
        .map((rs, ctx) -> row(rs)).findOne());
  }

  public List<ChangeRequest> list(String domain, String state, UUID onlyRequester, UUID excludeRequester) {
    return jdbi.withHandle(h -> h.createQuery(SELECT
            + "WHERE (CAST(:domain AS text) IS NULL OR cr.domain = CAST(:domain AS text)) "
            + "AND (CAST(:state AS text) IS NULL OR cr.state = CAST(:state AS text)) "
            + "AND (CAST(:only AS uuid) IS NULL OR cr.requester_id = CAST(:only AS uuid)) "
            + "AND (CAST(:excl AS uuid) IS NULL OR cr.requester_id <> CAST(:excl AS uuid)) "
            + "ORDER BY cr.created_at DESC, cr.cr_number DESC LIMIT 500")
        .bind("domain", domain).bind("state", state)
        .bind("only", onlyRequester == null ? null : onlyRequester.toString())
        .bind("excl", excludeRequester == null ? null : excludeRequester.toString())
        .map((rs, ctx) -> row(rs)).list());
  }

  /** Which of the golden records have a request on its way: submitted and not finished (a draft is its writer's own). */
  public Set<String> openOn(String domain, List<String> masterIds) {
    return masterIds.isEmpty() ? Set.of() : jdbi.withHandle(h -> h.createQuery("SELECT DISTINCT master_id FROM change_request "
            + "WHERE domain = :domain AND master_id IN (<ids>) AND state IN ('Submitted', 'In approval', 'Approved')")
        .bind("domain", domain).bindList("ids", masterIds).mapTo(String.class).set());
  }

  /** Updates a Draft if the version still matches; false when someone changed it first. */
  public boolean update(UUID id, int version, JsonNode payload, String reason, String priority) {
    return jdbi.withHandle(h -> h.createUpdate("UPDATE change_request SET payload = CAST(:payload AS jsonb), "
            + "reason = :reason, priority = :priority, version = version + 1, updated_at = now() "
            + "WHERE id = :id AND version = :v AND state = 'Draft'")
        .bind("payload", json(payload)).bind("reason", reason).bind("priority", priority).bind("id", id)
        .bind("v", version).execute() == 1);
  }

  /** Moves the request to a new state and appends the history entry, if the version and state still match. */
  public boolean transition(UUID id, int version, String from, String to, UUID actorId, String comment) {
    return jdbi.inTransaction(h -> {
      int n = h.createUpdate("UPDATE change_request SET state = :to, version = version + 1, updated_at = now() "
              + "WHERE id = :id AND version = :v AND state = :from")
          .bind("to", to).bind("id", id).bind("v", version).bind("from", from).execute();
      if (n != 1) {
        return false;
      }
      event(h, id, actorId, from, to, comment);
      return true;
    });
  }

  public List<HistoryEntry> history(UUID id) {
    return jdbi.withHandle(h -> h.createQuery("SELECT e.*, u.username, u.display_name FROM change_request_event e "
            + "JOIN app_user u ON u.id = e.actor_id WHERE e.change_request_id = :id ORDER BY e.id")
        .bind("id", id)
        .map((rs, ctx) -> new HistoryEntry(rs.getObject("at", OffsetDateTime.class),
            new UserRef(rs.getObject("actor_id", UUID.class), rs.getString("username"), rs.getString("display_name")),
            rs.getString("from_state"), rs.getString("to_state"), rs.getString("comment")))
        .list());
  }

  private static void event(Handle h, UUID id, UUID actor, String from, String to, String comment) {
    h.createUpdate("INSERT INTO change_request_event (change_request_id, actor_id, from_state, to_state, comment) "
            + "VALUES (:id, :actor, :from, :to, :comment)")
        .bind("id", id).bind("actor", actor).bind("from", from).bind("to", to).bind("comment", comment).execute();
  }

  private ChangeRequest row(ResultSet rs) throws SQLException {
    long base = rs.getLong("base_version");
    Long baseVersion = rs.wasNull() ? null : base;
    return new ChangeRequest(rs.getObject("id", UUID.class), rs.getString("cr_number"), rs.getString("type"),
        rs.getString("domain"), rs.getString("repository_name"), rs.getString("master_id"), baseVersion,
        new UserRef(rs.getObject("requester_id", UUID.class), rs.getString("requester_username"),
            rs.getString("requester_display_name")),
        rs.getString("priority"), rs.getString("state"), parse(rs.getString("payload")), rs.getString("reason"),
        rs.getString("template"), (Integer) rs.getObject("template_version"), parse(rs.getString("custom")), rs.getString("not_duplicate"),
        rs.getInt("version"), rs.getObject("created_at", OffsetDateTime.class),
        rs.getObject("updated_at", OffsetDateTime.class));
  }

  private String json(JsonNode n) {
    try {
      return mapper.writeValueAsString(n == null ? mapper.createObjectNode() : n);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  private JsonNode parse(String s) {
    try {
      return mapper.readTree(s == null ? "{}" : s);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }
}
