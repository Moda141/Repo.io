package com.nahdetmisr.repoio.templates;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.ProblemException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/** Request templates and their versions in the control plane (ADR-0015 §5). */
public class TemplateStore {
  private static final ObjectMapper M = new ObjectMapper();

  public record Version(String template, int version, String status, JsonNode body, int revision, String author, String approver,
      String note, OffsetDateTime updatedAt) {}

  /** published: what requesters use; open: the version being written or reviewed. */
  public record Template(String id, String domain, String type, boolean archived, Version published, Version open, int requests, int rejected) {}

  private final Jdbi jdbi;

  public TemplateStore(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  public List<Template> list() {
    return jdbi.withHandle(h -> h.createQuery("SELECT * FROM request_template ORDER BY domain, id").map((rs, c) -> template(h, rs)).list());
  }

  public Optional<Template> get(String id) {
    return jdbi.withHandle(h -> h.createQuery("SELECT * FROM request_template WHERE id = :i").bind("i", id).map((rs, c) -> template(h, rs)).findOne());
  }

  public List<Version> versions(String id) {
    return jdbi.withHandle(h -> h.createQuery("SELECT *, body::text AS body_text FROM request_template_version WHERE template = :i ORDER BY version DESC")
        .bind("i", id).map((rs, c) -> version(rs)).list());
  }

  public Optional<Version> version(String id, int version) {
    return jdbi.withHandle(h -> h.createQuery("SELECT *, body::text AS body_text FROM request_template_version WHERE template = :i AND version = :v")
        .bind("i", id).bind("v", version).map((rs, c) -> version(rs)).findOne());
  }

  /** Creates a template with its first draft; the id is TPL_ with the domain, the type and a number when it is taken. */
  public String create(String domain, String type, JsonNode body, String by) {
    String stem = ("TPL_" + domain + "_" + type).toUpperCase(java.util.Locale.ROOT);
    return jdbi.inTransaction(h -> {
      h.execute("LOCK TABLE request_template IN SHARE ROW EXCLUSIVE MODE");
      List<String> taken = h.createQuery("SELECT id FROM request_template").mapTo(String.class).list();
      String id = stem;
      for (int i = 2; taken.contains(id); i++) {
        id = stem + "_" + i;
      }
      h.createUpdate("INSERT INTO request_template (id, domain, type, created_by) VALUES (:i, :d, :t, :b)")
          .bind("i", id).bind("d", domain).bind("t", type).bind("b", by).execute();
      insert(h, id, 1, body, by);
      audit(h, by, id, "create", null);
      return id;
    });
  }

  /** Opens the next version from the published one. */
  public void open(Template t, String by) {
    jdbi.useTransaction(h -> {
      int next = h.createQuery("SELECT max(version) + 1 FROM request_template_version WHERE template = :i").bind("i", t.id()).mapTo(Integer.class).one();
      insert(h, t.id(), next, t.published().body(), by);
      audit(h, by, t.id(), "open", "version " + next);
    });
  }

  private static void insert(Handle h, String id, int version, JsonNode body, String by) {
    h.createUpdate("INSERT INTO request_template_version (template, version, status, body, author) VALUES (:i, :v, 'draft', CAST(:b AS jsonb), :a)")
        .bind("i", id).bind("v", version).bind("b", body.toString()).bind("a", by).execute();
  }

  /** Saves a draft if nobody saved it since; the one who saves is its author, so they cannot approve it. */
  public boolean save(Version v, int revision, JsonNode body, String by) {
    return jdbi.withHandle(h -> h.createUpdate("UPDATE request_template_version SET body = CAST(:b AS jsonb), author = :a, approver = NULL, "
            + "revision = revision + 1, updated_at = now() WHERE template = :i AND version = :v AND revision = :r AND status = 'draft'")
        .bind("b", body.toString()).bind("a", by).bind("i", v.template()).bind("v", v.version()).bind("r", revision).execute()) > 0;
  }

  /** Deletes the open version, and the template with it when nothing of it was ever published. */
  public void discard(Template t, String by) {
    jdbi.useTransaction(h -> {
      int n = h.createUpdate("DELETE FROM request_template_version WHERE template = :i AND version = :v AND status = 'draft'")
          .bind("i", t.id()).bind("v", t.open().version()).execute();
      if (n == 0) {
        throw wrongState();
      }
      h.createUpdate("DELETE FROM request_template t WHERE id = :i AND NOT EXISTS (SELECT 1 FROM request_template_version v WHERE v.template = t.id)")
          .bind("i", t.id()).execute();
      audit(h, by, t.id(), "discard", "version " + t.open().version());
    });
  }

  /** Moves the open version on; publishing it supersedes the one before. */
  public void move(Version v, String from, String to, String approver, String note, String by) {
    jdbi.useTransaction(h -> {
      if ("published".equals(to)) {
        h.createUpdate("UPDATE request_template_version SET status = 'superseded' WHERE template = :i AND status = 'published'").bind("i", v.template()).execute();
        h.createUpdate("UPDATE request_template SET archived = false WHERE id = :i").bind("i", v.template()).execute();
      }
      int n = h.createUpdate("UPDATE request_template_version SET status = :to, approver = coalesce(:ap, approver), note = :n, updated_at = now() "
              + "WHERE template = :i AND version = :v AND status = :from AND revision = :r")
          .bind("to", to).bind("ap", approver).bind("n", note).bind("i", v.template()).bind("v", v.version()).bind("from", from).bind("r", v.revision()).execute();
      if (n == 0) {
        throw wrongState();
      }
      audit(h, by, v.template(), to, "version " + v.version() + (note == null ? "" : ": " + note));
    });
  }

  public void archive(String id, boolean archived, String by) {
    jdbi.useTransaction(h -> {
      h.createUpdate("UPDATE request_template SET archived = :a WHERE id = :i").bind("a", archived).bind("i", id).execute();
      audit(h, by, id, archived ? "archive" : "restore", null);
    });
  }

  static ProblemException wrongState() {
    return ProblemException.conflict("wrong_state", "The version changed since you opened it. Reload it.");
  }

  private static void audit(Handle h, String by, String id, String action, String detail) {
    h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'template', :t, :x, :d)")
        .bind("a", by).bind("t", id).bind("x", action).bind("d", detail).execute();
  }

  private static Template template(Handle h, ResultSet rs) throws SQLException {
    String id = rs.getString("id");
    List<Version> v = h.createQuery("SELECT *, body::text AS body_text FROM request_template_version WHERE template = :i AND status <> 'superseded'")
        .bind("i", id).map((r, c) -> version(r)).list();
    int[] n = h.createQuery("SELECT count(*) FILTER (WHERE state <> 'Draft'), count(*) FILTER (WHERE state = 'Rejected') FROM change_request WHERE template = :i")
        .bind("i", id).map((r, c) -> new int[] {r.getInt(1), r.getInt(2)}).one();
    return new Template(id, rs.getString("domain"), rs.getString("type"), rs.getBoolean("archived"),
        v.stream().filter(x -> x.status().equals("published")).findFirst().orElse(null),
        v.stream().filter(x -> !x.status().equals("published")).findFirst().orElse(null), n[0], n[1]);
  }

  private static Version version(ResultSet rs) throws SQLException {
    try {
      return new Version(rs.getString("template"), rs.getInt("version"), rs.getString("status"), M.readTree(rs.getString("body_text")),
          rs.getInt("revision"), rs.getString("author"), rs.getString("approver"), rs.getString("note"), rs.getObject("updated_at", OffsetDateTime.class));
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    }
  }
}
