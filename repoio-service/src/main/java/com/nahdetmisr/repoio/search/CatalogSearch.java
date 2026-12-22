package com.nahdetmisr.repoio.search;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jdbi.v3.core.Jdbi;

/**
 * Everything but golden records, read from the control plane as it is now: change requests, repositories, source tables
 * (found by their columns too), data quality tests, reference lists, templates and people. What the caller may not open
 * is left out here, before counting.
 */
public class CatalogSearch {
  /** steward: a Data Steward or an Admin; others see their own requests and the published templates. */
  public record Query(String text, String type, String domain, String source, String owner, int limit, UUID me, boolean steward) {}

  public record Found(List<Hit> hits, Map<String, Integer> counts) {}

  private static final String OBJECTS = """
      SELECT 'request' AS type, r.cr_number AS id, r.cr_number AS en, NULL AS ar, r.domain, NULL AS source, u.username AS owner, r.state AS status,
        concat_ws(' · ', r.type, r.master_id) AS detail, r.updated_at AS updated, concat_ws(' ', r.master_id, r.type) AS keys
      FROM change_request r JOIN app_user u ON u.id = r.requester_id WHERE :steward OR r.requester_id = :me
      UNION ALL
      SELECT 'repository', name, display_name, display_name_ar, domain, NULL, coalesce(owners[1], owner), status, description, created_at, name
      FROM repository WHERE :steward
      UNION ALL
      SELECT 'table', source_system || '.raw.' || domain, source_system || ' → raw.' || domain, NULL, domain, source_system, NULL, NULL,
        count(*)::text, max(seen_at), string_agg(field, ' ')
      FROM source_field WHERE :steward GROUP BY source_system, domain
      UNION ALL
      SELECT 'test', 'DQ-' || t.id, v.name_en, v.name_ar, t.domain, t.source_system, v.author,
        CASE WHEN t.live_version IS NULL THEN v.status WHEN t.paused THEN 'disabled' ELSE 'active' END, nullif(t.column_name, ''), v.updated_at, t.column_name || ' ' || t.check_type
      FROM dq_test t JOIN dq_test_version v ON v.test = t.id AND v.version = coalesce(t.live_version, (SELECT max(version) FROM dq_test_version x WHERE x.test = t.id))
      WHERE :steward
      UNION ALL
      SELECT 'list', l.code, l.name_en, l.name_ar, (SELECT min(s.domain) FROM ref_list_scope s WHERE s.list = l.code), NULL, l.owner, NULL,
        (SELECT count(*) FROM ref_value v WHERE v.list = l.code AND NOT v.retired)::text, l.updated_at, l.code
      FROM ref_list l WHERE :steward
      UNION ALL
      SELECT 'template', t.id, v.body ->> 'en', v.body ->> 'ar', t.domain, v.body ->> 'target', v.author, v.status, t.type, v.updated_at, t.type
      FROM request_template t JOIN LATERAL (SELECT * FROM request_template_version x WHERE x.template = t.id AND (x.status = 'published' OR :steward)
        ORDER BY x.status = 'published' DESC, x.version DESC LIMIT 1) v ON true WHERE NOT t.archived
      UNION ALL
      SELECT 'person', username, display_name, display_name_ar, NULL, NULL, NULL, NULL, coalesce(job_title_en, email), updated_at, concat_ws(' ', username, job_title_en, job_title_ar)
      FROM app_user WHERE :steward AND active AND username <> 'repoio-system'
      """;

  private static final String SQL = "WITH o AS (" + OBJECTS + """
      ), t AS (
        SELECT o.*, repoio_search_text(concat_ws(' ', en, ar)) AS title, repoio_search_text(concat_ws(' ', en, ar, id, keys)) AS doc FROM o
        WHERE (CAST(:type AS text) IS NULL OR type = :type) AND (CAST(:domain AS text) IS NULL OR domain = :domain) AND (CAST(:source AS text) IS NULL OR source = :source)
          AND (CAST(:owner AS text) IS NULL OR owner IN (SELECT username FROM app_user WHERE repoio_search_text(concat_ws(' ', display_name, display_name_ar, username)) LIKE '% ' || trim(repoio_search_text(:owner)) || '%'))
      ), w AS (SELECT string_to_array(trim(repoio_search_text(:q)), ' ') AS words, lower(trim(:q)) AS code
      ), s AS (
        SELECT t.*, CASE WHEN :q = '' THEN 1 WHEN lower(id) = code THEN 100 WHEN length(code) >= 3 AND code ~ '[0-9_.-]' AND strpos(lower(id), code) > 0 THEN 40
          WHEN strpos(title, ' ' || array_to_string(words, ' ')) = 1 THEN 20
          WHEN NOT EXISTS (SELECT 1 FROM unnest(words) x WHERE title NOT LIKE '% ' || x || '%') THEN 12
          WHEN NOT EXISTS (SELECT 1 FROM unnest(words) x WHERE doc NOT LIKE '% ' || x || '%') THEN 3 ELSE 0 END AS score
        FROM t, w WHERE :q = '' OR array_length(words, 1) > 0 AND words <> ARRAY['']
      ) SELECT * FROM (SELECT s.*, count(*) OVER (PARTITION BY type) AS n, row_number() OVER (PARTITION BY type ORDER BY score DESC, updated DESC NULLS LAST, id) AS k
        FROM s WHERE score > 0) x WHERE k <= :limit ORDER BY score DESC, updated DESC NULLS LAST, id
      """;

  private final Jdbi jdbi;

  public CatalogSearch(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  public Found find(Query q) {
    Map<String, Integer> counts = new LinkedHashMap<>();
    List<Hit> hits = jdbi.withHandle(h -> h.createQuery(SQL).bind("q", q.text()).bindByType("type", q.type(), String.class).bindByType("domain", q.domain(), String.class)
        .bindByType("source", q.source(), String.class).bindByType("owner", q.owner(), String.class).bind("limit", q.limit()).bind("me", q.me()).bind("steward", q.steward())
        .map((rs, c) -> {
          counts.put(rs.getString("type"), rs.getInt("n"));
          return new Hit(rs.getString("type"), rs.getString("id"), rs.getString("en"), rs.getString("ar"), rs.getString("domain"), rs.getString("source"),
              rs.getString("owner"), rs.getString("status"), rs.getString("detail"), null, List.of(), List.of(), rs.getObject("updated", OffsetDateTime.class), rs.getDouble("score"));
        }).list());
    return new Found(hits, counts);
  }

  /** How many golden records each indexed domain has, for "browse by type". */
  public int goldenDocuments() {
    return jdbi.withHandle(h -> h.createQuery("SELECT coalesce(sum(documents), 0) FROM search_index").mapTo(Integer.class).one());
  }
}
