package com.nahdetmisr.repoio.modeling;

import static com.nahdetmisr.repoio.modeling.ModelingSupport.M;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.audit;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.blank;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.json;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.list;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.lowered;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.matchRules;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.names;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.sensitivity;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.strings;
import static com.nahdetmisr.repoio.modeling.ModelingSupport.text;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.repositories.Repository;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.jdbi.v3.core.Handle;
import org.jdbi.v3.core.Jdbi;

/** The models in the control plane: a draft is edited, a published version never changes (split from ModelResource). */
final class ModelStore {
  /** An attribute list as the names and types matching reads (a SQL function applied to a jsonb array). */
  private static final String TYPED = "repoio_typed_attributes";
  private static final String SELECT = "SELECT m.*, ARRAY(SELECT f.source_system FROM sync_flow f WHERE f.repository_id = m.repository_id "
      + "ORDER BY f.created_at, f.source_system) AS flow_sources FROM data_model m ";

  private final Jdbi jdbi;
  private final Catalogue catalogue;

  ModelStore(Jdbi jdbi, Catalogue catalogue) {
    this.jdbi = jdbi;
    this.catalogue = catalogue;
  }

  List<Model> all(UUID repository, String domain) {
    return jdbi.withHandle(h -> h.createQuery(SELECT + "WHERE (CAST(:r AS uuid) IS NULL OR m.repository_id = CAST(:r AS uuid)) "
        + "AND (CAST(:d AS text) IS NULL OR m.domain = CAST(:d AS text)) ORDER BY m.domain, m.name, m.version DESC")
        .bind("r", repository).bind("d", domain).map((rs, ctx) -> model(rs)).list());
  }

  Model get(UUID id) {
    return jdbi.withHandle(h -> find(h, id));
  }

  /** A repository's next version, as a draft: it has one draft at most. */
  Model create(Repository repo, Model.Input in, List<Catalogue.AttributeDef> attrs, String who) {
    String name = text(in.name(), "Name the model.");
    UUID id = UUID.randomUUID();
    jdbi.useTransaction(h -> {
      if (h.createQuery("SELECT count(*) FROM data_model WHERE repository_id = :r AND status = 'draft'").bind("r", repo.id())
          .mapTo(Integer.class).one() > 0) {
        throw ProblemException.conflict("draft_exists", "The repository already has a draft model: edit it or publish it first.");
      }
      int version = h.createQuery("SELECT coalesce(max(version), 0) + 1 FROM data_model WHERE repository_id = :r").bind("r", repo.id())
          .mapTo(Integer.class).one();
      h.createUpdate("INSERT INTO data_model (id, repository_id, domain, name, name_ar, description, version, status, attributes, required, "
          + "comparisons, auto_merge, review, source_priority, match_rules, survivorship, created_by) VALUES (:id, :r, :d, :n, :na, :desc, :v, "
          + "'draft', CAST(:a AS jsonb), CAST(:req AS jsonb), CAST(:c AS jsonb), :am, :rv, CAST(:sp AS jsonb), CAST(:mr AS jsonb), "
          + "CAST(:sv AS jsonb), :who)")
          .bind("id", id).bind("r", repo.id()).bind("d", repo.domain()).bind("n", name).bind("na", blank(in.nameAr()))
          .bind("desc", blank(in.description())).bind("v", version).bind("a", json(attrs)).bind("req", json(names(in.required())))
          .bind("c", json(list(in.comparisons())))
          .bind("am", in.autoMerge() == null ? 0.95 : in.autoMerge()).bind("rv", in.review() == null ? 0.80 : in.review())
          .bind("sp", json(list(in.sourcePriority()))).bind("mr", json(in.match() == null ? MatchRules.empty() : in.match()))
          .bind("sv", json((in.survivorship() == null ? Survivorship.empty() : in.survivorship()).within(attrs)))
          .bind("who", who).execute();
      audit(h, who, "model", repo.name() + " · " + name + " v" + version, "create", attrs.size() + " attributes");
    });
    return get(id);
  }

  /** Saves a draft; attrs null keeps its attributes. */
  Model update(UUID id, Model.Input in, List<Catalogue.AttributeDef> sent, String who) {
    jdbi.useTransaction(h -> {
      Model m = find(h, id);
      if (!m.status().equals("draft")) {
        throw ProblemException.conflict("published", "A published model does not change: create version " + (m.version() + 1) + ".");
      }
      List<Catalogue.AttributeDef> attrs = sent == null ? m.attributes() : sent;
      h.createUpdate("UPDATE data_model SET name = :n, name_ar = :na, description = :desc, attributes = CAST(:a AS jsonb), "
          + "required = CAST(:req AS jsonb), comparisons = CAST(:c AS jsonb), auto_merge = :am, review = :rv, "
          + "source_priority = CAST(:sp AS jsonb), match_rules = CAST(:mr AS jsonb), survivorship = CAST(:sv AS jsonb), "
          // learned weights belong to the roles and attributes they were trained on (openspec/changes/match-training)
          // (names and types: an edited label or sensitivity keeps them)
          + "match_weights = CASE WHEN match_rules = CAST(:mr AS jsonb) AND " + TYPED + "(attributes) = " + TYPED + "(CAST(:a AS jsonb)) "
          + "THEN match_weights ELSE '{}'::jsonb END, updated_at = now() WHERE id = :id")
          .bind("id", id).bind("n", in.name() == null ? m.name() : text(in.name(), "Name the model."))
          .bind("na", in.nameAr() == null ? m.nameAr() : blank(in.nameAr()))
          .bind("desc", in.description() == null ? m.description() : blank(in.description())).bind("a", json(attrs))
          .bind("req", json(in.required() == null ? m.required() : names(in.required())))
          .bind("c", json(in.comparisons() == null ? m.comparisons() : in.comparisons()))
          .bind("am", in.autoMerge() == null ? m.autoMerge() : in.autoMerge())
          .bind("rv", in.review() == null ? m.review() : in.review())
          .bind("sp", json(in.sourcePriority() == null ? m.sourcePriority() : in.sourcePriority()))
          .bind("mr", json(in.match() == null ? m.match() : in.match()))
          .bind("sv", json((in.survivorship() == null ? m.survivorship() : in.survivorship()).within(attrs))).execute();
      audit(h, who, "model", m.title(), "update", sensitivity(attrs));
    });
    return get(id);
  }

  /** Publishes a draft and assigns it to its repository: the mastering job then merges raw with it. */
  Model publish(UUID id, String who) {
    jdbi.useTransaction(h -> {
      Model m = find(h, id);
      if (!m.status().equals("draft")) {
        throw ProblemException.conflict("not_draft", "Only a draft is published.");
      }
      List<String> problems = new java.util.ArrayList<>(
          catalogue.validate(m.domain(), m.attributes(), m.required(), m.comparisons(), m.autoMerge(), m.review()));
      problems.addAll(m.match().problems(m.attributes()));
      problems.addAll(m.survivorship().problems(m.attributes()));
      if (!problems.isEmpty()) {
        throw ProblemException.badRequest("model_incomplete", String.join(" ", problems));
      }
      String other = h.createQuery("SELECT name FROM repository WHERE domain = :d AND model_id IS NOT NULL AND id <> :r LIMIT 1")
          .bind("d", m.domain()).bind("r", m.repositoryId()).mapTo(String.class).findOne().orElse(null);
      if (other != null) {
        throw ProblemException.conflict("domain_has_receiving_repository", "Repository " + other + " already receives the "
            + m.domain() + " domain's records; one receiving repository per domain for now.");
      }
      // Lowering an attribute's sensitivity is recorded with the level it had (openspec/changes/repository-attributes, rule 5)
      List<String> lowered = h.createQuery("SELECT attributes::text FROM data_model WHERE repository_id = :r AND status = 'published'")
          .bind("r", m.repositoryId()).mapTo(String.class).findOne()
          .map(prev -> lowered(catalogue.defs(m.domain(), Catalogue.parse(prev)), m.attributes())).orElse(List.of());
      h.createUpdate("UPDATE data_model SET status = 'retired' WHERE repository_id = :r AND status = 'published'")
          .bind("r", m.repositoryId()).execute();
      h.createUpdate("UPDATE data_model SET status = 'published', published_by = :who, published_at = now(), updated_at = now() WHERE id = :id")
          .bind("who", who).bind("id", id).execute();
      h.createUpdate("UPDATE repository SET model_id = :id, status = 'active' WHERE id = :r").bind("id", id).bind("r", m.repositoryId()).execute();
      audit(h, who, "model", m.title(), "publish", "assigned to its repository; " + sensitivity(m.attributes())
          + (lowered.isEmpty() ? "" : "; sensitivity lowered: " + String.join(", ", lowered)));
    });
    return get(id);
  }

  private Model find(Handle h, UUID id) {
    return h.createQuery(SELECT + "WHERE m.id = :id").bind("id", id).map((rs, ctx) -> model(rs)).findOne()
        .orElseThrow(() -> ProblemException.notFound("No such model."));
  }

  private Model model(ResultSet rs) throws SQLException {
    String domain = rs.getString("domain");
    List<Catalogue.AttributeDef> attrs = catalogue.defs(domain, Catalogue.parse(rs.getString("attributes")));
    return new Model(rs.getObject("id", UUID.class), rs.getObject("repository_id", UUID.class), domain,
        rs.getString("name"), rs.getString("name_ar"), rs.getString("description"), rs.getInt("version"), rs.getString("status"),
        attrs, strings(rs.getString("required")), strings(rs.getString("comparisons")), catalogue.comparisons(domain, attrs),
        rs.getDouble("auto_merge"), rs.getDouble("review"),
        Survivorship.order(strings(rs.getString("source_priority")), List.of((String[]) rs.getArray("flow_sources").getArray())),
        rs.getString("created_by"), rs.getObject("created_at", OffsetDateTime.class), rs.getObject("updated_at", OffsetDateTime.class),
        rs.getString("published_by"), rs.getObject("published_at", OffsetDateTime.class), matchRules(rs.getString("match_rules")),
        survivorship(rs.getString("survivorship")));
  }

  private static Survivorship survivorship(String json) throws SQLException {
    try {
      return M.readValue(json, Survivorship.class);
    } catch (JsonProcessingException e) {
      throw new SQLException(e);
    }
  }
}
