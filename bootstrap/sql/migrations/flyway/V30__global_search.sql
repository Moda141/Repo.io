-- Global search (ADR-0014, openspec/changes/global-search): the text a search compares, and the state of the golden
-- records' index (its documents live in OpenSearch and are rebuilt from Iceberg).
-- Hamza forms, taa marbuta, alef maqsura, diacritics, tatweel and Arabic digits are folded, as the index's analyser does;
-- what is no letter or digit becomes one space, and the text starts with a space so that ' word' is a word's beginning.
CREATE FUNCTION repoio_search_text(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT ' ' || regexp_replace(translate(lower(regexp_replace(coalesce(t, ''), '[\u064B-\u065F\u0670\u0640]', '', 'g')),
    'أإآٱىةؤئ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', 'اااايهوي01234567890123456789'), '[^0-9a-z\u0620-\u064A]+', ' ', 'g')
$$;
CREATE TABLE search_index (
  domain     TEXT PRIMARY KEY,
  stamp      TEXT,                 -- the model version its documents were made with
  documents  BIGINT NOT NULL DEFAULT 0,
  built_at   TIMESTAMPTZ,          -- the last complete build
  synced_at  TIMESTAMPTZ,          -- the last change written
  error      TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
