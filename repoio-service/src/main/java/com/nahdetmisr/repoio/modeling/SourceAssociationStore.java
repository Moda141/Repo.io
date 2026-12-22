package com.nahdetmisr.repoio.modeling;

import static com.nahdetmisr.repoio.modeling.ModelingSupport.M;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Draft;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Pair;
import com.nahdetmisr.repoio.modeling.SourceAssociation.Table;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;
import org.jdbi.v3.core.statement.UnableToExecuteStatementException;

/** The saved links and the columns ingest has seen, in the control plane. Every change is audited. */
final class SourceAssociationStore {
  private static final String SELECT = "SELECT id, from_domain, from_source, to_domain, to_source, relation, pairs::text, "
      + "bring::text, created_by, created_at, updated_by, updated_at FROM source_association ";

  private final Jdbi jdbi;

  SourceAssociationStore(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  List<SourceAssociation> all() {
    return jdbi.withHandle(h -> h.createQuery(SELECT + "ORDER BY created_at").map((rs, ctx) -> map(rs)).list());
  }

  /** The links of a table, whichever side it is on. */
  List<SourceAssociation> of(Table t) {
    return jdbi.withHandle(h -> h.createQuery(SELECT + "WHERE (from_domain = :d AND from_source = :s) "
            + "OR (to_domain = :d AND to_source = :s) ORDER BY created_at").bind("d", t.domain()).bind("s", t.source())
        .map((rs, ctx) -> map(rs)).list());
  }

  SourceAssociation create(Draft d, String who) {
    UUID id = UUID.randomUUID();
    return jdbi.inTransaction(h -> {
      try {
        h.createUpdate("INSERT INTO source_association (id, from_domain, from_source, to_domain, to_source, relation, pairs, "
                + "bring, created_by, updated_by) VALUES (:id, :fd, :fs, :td, :ts, :r, CAST(:p AS jsonb), CAST(:b AS jsonb), :w, :w)").bind("id", id)
            .bind("fd", d.from().domain()).bind("fs", d.from().source()).bind("td", d.to().domain()).bind("ts", d.to().source())
            .bind("r", d.relation()).bind("p", ModelingSupport.json(d.pairs())).bind("b", bring(d)).bind("w", who).execute();
      } catch (UnableToExecuteStatementException e) {
        if (e.getCause() instanceof SQLException s && "23505".equals(s.getSQLState())) {
          throw ProblemException.conflict("already_linked", "These two tables are already linked: open their link to change its columns.");
        }
        throw e;
      }
      audit(h, who, d.from(), d.to(), "link", d.summary());
      return find(h, id);
    });
  }

  /** The tables of a link stay; its relation and columns change. */
  SourceAssociation update(UUID id, Draft d, String who) {
    return jdbi.inTransaction(h -> {
      SourceAssociation old = find(h, id);
      if (!old.from().equals(d.from()) || !old.to().equals(d.to())) {
        throw ProblemException.badRequest("bad_tables", "The tables of a link do not change: remove it and link the others.");
      }
      h.createUpdate("UPDATE source_association SET relation = :r, pairs = CAST(:p AS jsonb), bring = CAST(:b AS jsonb), updated_by = :w, updated_at = now() "
              + "WHERE id = :id").bind("r", d.relation()).bind("p", ModelingSupport.json(d.pairs())).bind("b", bring(d))
          .bind("w", who).bind("id", id).execute();
      audit(h, who, d.from(), d.to(), "change link", d.summary());
      return find(h, id);
    });
  }

  void delete(UUID id, String who) {
    jdbi.useTransaction(h -> {
      SourceAssociation old = find(h, id);
      h.createUpdate("DELETE FROM source_association WHERE id = :id").bind("id", id).execute();
      audit(h, who, old.from(), old.to(), "remove link", new Draft(old.from(), old.to(), old.relation(), old.pairs(), old.bring()).summary());
    });
  }

  /** Every source table's columns with the sample ingest kept of each. */
  Map<Table, Map<String, String>> columns() {
    Map<Table, Map<String, String>> out = new LinkedHashMap<>();
    jdbi.useHandle(h -> h.createQuery("SELECT domain, source_system, field, sample FROM source_field ORDER BY 1, 2, 3")
        .map((rs, ctx) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4)})
        .forEach(r -> out.computeIfAbsent(new Table(r[0], r[1]), k -> new LinkedHashMap<>()).put(r[2], r[3] == null ? "" : r[3])));
    return out;
  }

  private static String bring(Draft d) {
    return d.bring() == null ? null : ModelingSupport.json(d.bring());
  }

  private static SourceAssociation find(Handle h, UUID id) {
    return h.createQuery(SELECT + "WHERE id = :id").bind("id", id).map((rs, ctx) -> map(rs)).findOne()
        .orElseThrow(() -> ProblemException.notFound("No such link."));
  }

  private static void audit(Handle h, String who, Table from, Table to, String action, String detail) {
    ModelingSupport.audit(h, who, "source", from + " - " + to, action, detail);
  }

  private static SourceAssociation map(ResultSet rs) throws SQLException {
    try {
      return new SourceAssociation(rs.getObject(1, UUID.class), new Table(rs.getString(2), rs.getString(3)),
          new Table(rs.getString(4), rs.getString(5)), rs.getString(6), M.readValue(rs.getString(7), new TypeReference<List<Pair>>() {}),
          rs.getString(8) == null ? null : M.readValue(rs.getString(8), new TypeReference<List<String>>() {}),
          rs.getString(9), rs.getObject(10, OffsetDateTime.class), rs.getString(11), rs.getObject(12, OffsetDateTime.class));
    } catch (JsonProcessingException e) {
      throw new SQLException(e);
    }
  }
}
