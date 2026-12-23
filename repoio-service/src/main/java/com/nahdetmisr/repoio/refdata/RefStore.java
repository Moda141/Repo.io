package com.nahdetmisr.repoio.refdata;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.ProblemException;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/** Reference lists, their approved values and the batches that change them, in the control plane (ADR-0017 §5). */
public class RefStore {
  private static final ObjectMapper M = new ObjectMapper();
  private static final String LISTS = "SELECT l.*, l.levels::text AS levels_text, "
      + "(SELECT count(*) FROM ref_value v WHERE v.list = l.code AND NOT v.retired) AS approved, "
      + "(SELECT count(*) FROM ref_value v WHERE v.list = l.code AND v.retired) AS retired, "
      + "ARRAY(SELECT s.domain || '/' || s.system FROM ref_list_scope s WHERE s.list = l.code ORDER BY 1) AS scope, "
      + "ARRAY(SELECT c.code FROM ref_list c WHERE c.parent_list = l.code ORDER BY 1) AS children FROM ref_list l ";
  private static final String BATCHES = "SELECT b.*, (SELECT count(*) FROM ref_change c WHERE c.batch = b.id) AS changes FROM ref_batch b ";
  private static final String VALUES = "SELECT v.*, "
      + "ARRAY(SELECT p.parent_code FROM ref_value_parent p WHERE p.list = v.list AND p.code = v.code ORDER BY 1) AS parents, "
      + "(SELECT coalesce(jsonb_object_agg(c.system, c.system_code), '{}')::text FROM ref_value_code c WHERE c.list = v.list AND c.code = v.code) AS codes "
      + "FROM ref_value v ";

  private final Jdbi jdbi;

  public RefStore(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  public List<RefList> lists(String domain, String system) {
    return jdbi.withHandle(h -> {
      Map<String, RefList.Batch> open = new HashMap<>();
      h.createQuery(BATCHES + "WHERE b.status = 'proposed'").map((rs, c) -> Map.entry(rs.getString("list"), batch(rs))).list()
          .forEach(x -> open.put(x.getKey(), x.getValue()));
      return h.createQuery(LISTS + "WHERE (CAST(:d AS text) IS NULL AND CAST(:s AS text) IS NULL) OR EXISTS (SELECT 1 FROM ref_list_scope x "
              + "WHERE x.list = l.code AND x.domain = coalesce(CAST(:d AS text), x.domain) AND x.system = coalesce(CAST(:s AS text), x.system)) "
              + "ORDER BY lower(l.name_en), l.code")
          .bind("d", domain).bind("s", system).map((rs, c) -> list(rs, open.get(rs.getString("code")))).list();
    });
  }

  public Optional<RefList> list(String code) {
    return jdbi.withHandle(h -> list(h, code));
  }

  private Optional<RefList> list(Handle h, String code) {
    RefList.Batch open = h.createQuery(BATCHES + "WHERE b.list = :c AND b.status = 'proposed'").bind("c", code)
        .map((rs, c) -> batch(rs)).findOne().orElse(null);
    return h.createQuery(LISTS + "WHERE l.code = :c").bind("c", code).map((rs, c) -> list(rs, open)).findOne();
  }

  /** Creates a list; its code comes from the English name, with a number when it is taken. */
  public String create(RefDataResource.NewList n, String owner) {
    String base = n.nameEn().toUpperCase(java.util.Locale.ROOT).replaceAll("[^A-Z0-9]+", "_").replaceAll("^[_0-9]+|_+$", "");
    String stem = base.length() < 2 ? "LIST" : base.substring(0, Math.min(20, base.length()));
    return jdbi.inTransaction(h -> {
      h.execute("LOCK TABLE ref_list IN SHARE ROW EXCLUSIVE MODE");
      Set<String> taken = new HashSet<>(h.createQuery("SELECT code FROM ref_list").mapTo(String.class).list());
      String code = stem;
      for (int i = 2; taken.contains(code); i++) {
        code = stem + "_" + i;
      }
      h.createUpdate("INSERT INTO ref_list (code, name_ar, name_en, kind, parent_list, levels, leaves_only, owner, backup) "
              + "VALUES (:c, :a, :e, :k, :p, CAST(:l AS jsonb), :lo, :o, :b)")
          .bind("c", code).bind("a", n.nameAr()).bind("e", n.nameEn()).bind("k", n.kind()).bind("p", n.parentList())
          .bind("l", json(n.levels())).bind("lo", n.leavesOnly()).bind("o", owner).bind("b", n.backup()).execute();
      for (RefList.Scope s : new HashSet<>(n.scope())) {
        h.createUpdate("INSERT INTO ref_list_scope (list, domain, system) VALUES (:c, :d, :s)")
            .bind("c", code).bind("d", s.domain()).bind("s", s.system()).execute();
      }
      audit(h, owner, code, "create", n.nameEn());
      return code;
    });
  }

  public void delete(String code, String by) {
    jdbi.useTransaction(h -> {
      if (h.createQuery("SELECT count(*) FROM ref_list WHERE parent_list = :c").bind("c", code).mapTo(Integer.class).one() > 0) {
        throw ProblemException.conflict("list_in_use", "Another list hangs under this one.");
      }
      h.createUpdate("DELETE FROM ref_list WHERE code = :c").bind("c", code).execute();
      audit(h, by, code, "delete", null);
    });
  }

  /** Every value of a list, retired ones included, by code. */
  public Map<String, RefValue> values(String list) {
    return jdbi.withHandle(h -> values(h, list));
  }

  private Map<String, RefValue> values(Handle h, String list) {
    Map<String, RefValue> out = new LinkedHashMap<>();
    h.createQuery(VALUES + "WHERE v.list = :c ORDER BY v.level, v.code").bind("c", list).map((rs, c) -> value(rs)).list()
        .forEach(v -> out.put(v.code(), v));
    return out;
  }

  public Set<String> activeCodes(String list) {
    return new HashSet<>(jdbi.withHandle(h -> h.createQuery("SELECT code FROM ref_value WHERE list = :c AND NOT retired")
        .bind("c", list).mapTo(String.class).list()));
  }

  /** The values a form offers: approved, valid in the system, under a parent when one is given. */
  public List<RefValue> choices(String list, String system, String parent, boolean leavesOnly) {
    return jdbi.withHandle(h -> h.createQuery(VALUES + "WHERE v.list = :c AND NOT v.retired AND (v.systems IS NULL OR :s = ANY(v.systems)) "
            + "AND (CAST(:p AS text) IS NULL OR EXISTS (SELECT 1 FROM ref_value_parent x WHERE x.list = v.list AND x.code = v.code AND x.parent_code = :p)) "
            + "AND (NOT :lo OR NOT EXISTS (SELECT 1 FROM ref_value_parent x JOIN ref_value k ON k.list = x.list AND k.code = x.code "
            + "WHERE x.list = v.list AND x.parent_list = v.list AND x.parent_code = v.code AND NOT k.retired)) ORDER BY v.level, v.code")
        .bind("c", list).bind("s", system).bind("p", parent).bind("lo", leavesOnly).map((rs, c) -> value(rs)).list());
  }

  public UUID propose(String list, String source, String file, String by, Map<RefValue, String> changes) {
    UUID id = UUID.randomUUID();
    jdbi.useTransaction(h -> {
      h.createQuery("SELECT code FROM ref_list WHERE code = :c FOR UPDATE").bind("c", list).mapTo(String.class).one();
      if (h.createQuery("SELECT count(*) FROM ref_batch WHERE list = :c AND status = 'proposed'").bind("c", list).mapTo(Integer.class).one() > 0) {
        throw ProblemException.conflict("batch_waiting", "Changes to this list are already waiting for approval: decide them first.");
      }
      h.createUpdate("INSERT INTO ref_batch (id, list, source, file_name, proposed_by) VALUES (:i, :c, :s, :f, :b)")
          .bind("i", id).bind("c", list).bind("s", source).bind("f", file).bind("b", by).execute();
      var b = h.prepareBatch("INSERT INTO ref_change (batch, code, action, value) VALUES (:i, :c, :a, CAST(:v AS jsonb))");
      changes.forEach((v, action) -> b.bind("i", id).bind("c", v.code()).bind("a", action).bind("v", json(v)).add());
      b.execute();
      audit(h, by, list, "propose", changes.size() + " changes" + (file == null ? "" : " from " + file));
    });
    return id;
  }

  public record Change(String action, RefValue value) {}

  public List<Change> changes(UUID batch) {
    return jdbi.withHandle(h -> changes(h, batch));
  }

  private List<Change> changes(Handle h, UUID batch) {
    return h.createQuery("SELECT action, value::text AS v FROM ref_change WHERE batch = :b ORDER BY action, code").bind("b", batch)
        .map((rs, c) -> new Change(rs.getString("action"), read(rs.getString("v"), new TypeReference<RefValue>() {}))).list();
  }

  /** Approves or rejects the waiting batch. Approving writes the values and publishes a new version of the list. */
  public void decide(RefList l, UUID batch, boolean approve, String by, String note) {
    jdbi.useTransaction(h -> {
      int n = h.createUpdate("UPDATE ref_batch SET status = :s, decided_by = :b, decided_at = now(), note = :n "
              + "WHERE id = :i AND list = :c AND status = 'proposed'")
          .bind("s", approve ? "approved" : "rejected").bind("b", by).bind("n", note).bind("i", batch).bind("c", l.code()).execute();
      if (n == 0) {
        throw ProblemException.conflict("already_decided", "This batch is already decided.");
      }
      List<Change> ch = changes(h, batch);
      if (approve) {
        if (l.parentList() != null) {
          stillThere(h, l, ch);
        }
        // the codes a batch gives up are free before it takes others
        for (Change c : ch) {
          for (String t : List.of("ref_value_code", "ref_value_parent")) {
            if (!"retire".equals(c.action())) {
              h.createUpdate("DELETE FROM " + t + " WHERE list = :l AND code = :c").bind("l", l.code()).bind("c", c.value().code()).execute();
            }
          }
        }
        ch.forEach(c -> write(h, l, c));
        h.createUpdate("UPDATE ref_list SET version = version + 1, updated_at = now() WHERE code = :c").bind("c", l.code()).execute();
      }
      audit(h, by, l.code(), approve ? "approve" : "reject", ch.size() + " changes" + (note == null ? "" : ": " + note));
    });
  }

  /** A parent retired in its own list since the proposal stops the approval. */
  private static void stillThere(Handle h, RefList l, List<Change> ch) {
    Set<String> need = new HashSet<>();
    ch.stream().filter(c -> !"retire".equals(c.action())).forEach(c -> need.addAll(c.value().parents()));
    need.removeAll(h.createQuery("SELECT code FROM ref_value WHERE list = :p AND NOT retired FOR SHARE").bind("p", l.parentList())
        .mapTo(String.class).list());
    if (!need.isEmpty()) {
      throw ProblemException.conflict("parent_gone", "No longer in " + l.parentList() + ": " + String.join(", ", need) + ". Reject the batch and upload again.");
    }
  }

  private static void write(Handle h, RefList l, Change c) {
    RefValue v = c.value();
    if ("retire".equals(c.action())) {
      int under = h.createQuery("SELECT count(*) FROM ref_value_parent p JOIN ref_value k ON k.list = p.list AND k.code = p.code "
          + "WHERE p.parent_list = :l AND p.parent_code = :c AND NOT k.retired").bind("l", l.code()).bind("c", v.code()).mapTo(Integer.class).one();
      if (under > 0) {
        throw ProblemException.conflict("has_children", v.code() + " has " + under + " active values under it: move or retire them first.");
      }
      h.createUpdate("UPDATE ref_value SET retired = true WHERE list = :l AND code = :c").bind("l", l.code()).bind("c", v.code()).execute();
      return;
    }
    h.createUpdate("INSERT INTO ref_value (list, code, name_ar, name_en, level, systems) VALUES (:l, :c, :a, :e, :v, :s) "
            + "ON CONFLICT (list, code) DO UPDATE SET name_ar = EXCLUDED.name_ar, name_en = EXCLUDED.name_en, level = EXCLUDED.level, "
            + "systems = EXCLUDED.systems, retired = false")
        .bind("l", l.code()).bind("c", v.code()).bind("a", v.nameAr()).bind("e", v.nameEn()).bind("v", v.level())
        .bind("s", v.systems().isEmpty() ? null : v.systems().toArray(new String[0])).execute();
    v.codes().forEach((s, x) -> h.createUpdate("INSERT INTO ref_value_code (list, code, system, system_code) VALUES (:l, :c, :s, :x)")
        .bind("l", l.code()).bind("c", v.code()).bind("s", s).bind("x", x).execute());
    String pl = l.isTree() ? l.code() : l.parentList();
    v.parents().forEach(p -> h.createUpdate("INSERT INTO ref_value_parent (list, code, parent_list, parent_code) VALUES (:l, :c, :pl, :p)")
        .bind("l", l.code()).bind("c", v.code()).bind("pl", pl).bind("p", p).execute());
  }

  /** How many active values hang under one, in this list or in a list below it. */
  public int childrenOf(String list, String code) {
    return jdbi.withHandle(h -> h.createQuery("SELECT count(*) FROM ref_value_parent p JOIN ref_value k ON k.list = p.list AND k.code = p.code "
        + "WHERE p.parent_list = :l AND p.parent_code = :c AND NOT k.retired").bind("l", list).bind("c", code).mapTo(Integer.class).one());
  }

  public List<RefList.Batch> history(String list) {
    return jdbi.withHandle(h -> h.createQuery(BATCHES + "WHERE b.list = :c ORDER BY b.proposed_at DESC LIMIT 100").bind("c", list)
        .map((rs, c) -> batch(rs)).list());
  }

  /** An active steward (an administrator is one too), who can own or back up a list. */
  public boolean isSteward(String username) {
    return username != null && jdbi.withHandle(h -> h.createQuery("SELECT count(DISTINCT u.id) FROM app_user u JOIN user_role r ON r.user_id = u.id "
        + "WHERE u.active AND u.username = :u AND r.role IN ('STEWARD', 'ADMIN')").bind("u", username).mapTo(Integer.class).one()) > 0;
  }

  private static void audit(Handle h, String by, String list, String action, String detail) {
    h.createUpdate("INSERT INTO config_event (actor, kind, target, action, detail) VALUES (:a, 'refdata', :t, :x, :d)")
        .bind("a", by).bind("t", list).bind("x", action).bind("d", detail).execute();
  }

  private static RefList list(ResultSet rs, RefList.Batch open) throws SQLException {
    List<RefList.Scope> scope = new ArrayList<>();
    for (String s : strings(rs.getArray("scope"))) {
      scope.add(new RefList.Scope(s.substring(0, s.indexOf('/')), s.substring(s.indexOf('/') + 1)));
    }
    return new RefList(rs.getString("code"), rs.getString("name_ar"), rs.getString("name_en"), rs.getString("kind"), rs.getString("parent_list"),
        read(rs.getString("levels_text"), new TypeReference<List<RefList.Level>>() {}), rs.getBoolean("leaves_only"), rs.getString("origin"),
        rs.getString("owner"), rs.getString("backup"), rs.getInt("version"), rs.getObject("updated_at", OffsetDateTime.class), scope,
        rs.getInt("approved"), rs.getInt("retired"), open, strings(rs.getArray("children")));
  }

  private static RefList.Batch batch(ResultSet rs) throws SQLException {
    return new RefList.Batch(rs.getObject("id", UUID.class), rs.getString("source"), rs.getString("file_name"), rs.getString("status"),
        rs.getString("proposed_by"), rs.getObject("proposed_at", OffsetDateTime.class), rs.getString("decided_by"),
        rs.getObject("decided_at", OffsetDateTime.class), rs.getString("note"), rs.getInt("changes"));
  }

  private static RefValue value(ResultSet rs) throws SQLException {
    return new RefValue(rs.getString("code"), rs.getString("name_ar"), rs.getString("name_en"), rs.getInt("level"),
        strings(rs.getArray("parents")), strings(rs.getArray("systems")),
        read(rs.getString("codes"), new TypeReference<java.util.TreeMap<String, String>>() {}), rs.getBoolean("retired"));
  }

  private static List<String> strings(Array a) throws SQLException {
    return a == null ? List.of() : Arrays.stream((String[]) a.getArray()).sorted().toList();
  }

  private static <T> T read(String s, TypeReference<T> t) {
    try {
      return M.readValue(s, t);
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    }
  }

  private static String json(Object o) {
    try {
      return M.writeValueAsString(o);
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    }
  }
}
