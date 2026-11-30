-- Repository-defined attributes (openspec/changes/repository-attributes, ADR-0028).
-- A model's attributes become definitions: {"name", "en", "ar", "type", "sensitivity", "mask"}; the technical name is
-- the column in the lake tables. Models and flows saved before keep working: an attribute path becomes its column
-- (the snake_case of its last segment, as the mastering job names columns), and the service and the job fill a
-- missing type, sensitivity or mask from the domain's suggestion of the same name.

CREATE FUNCTION pg_temp.attr_column(p TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(regexp_replace(regexp_replace(p, '^.*\.', ''), '([a-z0-9])([A-Z])', '\1_\2', 'g'))
$$;

UPDATE data_model SET
  attributes = (SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(e) = 'string'
                                               THEN jsonb_build_object('name', pg_temp.attr_column(e #>> '{}')) ELSE e END
                                          ORDER BY i), '[]'::jsonb)
                FROM jsonb_array_elements(attributes) WITH ORDINALITY AS a(e, i)),
  required = (SELECT coalesce(jsonb_agg(to_jsonb(pg_temp.attr_column(e #>> '{}')) ORDER BY i), '[]'::jsonb)
              FROM jsonb_array_elements(required) WITH ORDINALITY AS a(e, i));

UPDATE sync_flow SET mapping = (SELECT coalesce(jsonb_object_agg(pg_temp.attr_column(k), v), '{}'::jsonb)
                                FROM jsonb_each(mapping) AS m(k, v));
