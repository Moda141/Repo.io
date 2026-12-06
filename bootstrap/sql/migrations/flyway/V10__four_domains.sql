-- ADR-0029: four domains (customer, vendor, product, employee). Author and store had no source or data; anything
-- recorded for them is removed, and every domain check is narrowed to the four.
DELETE FROM change_request_event e USING change_request c
 WHERE e.change_request_id = c.id AND c.domain IN ('author', 'store');
DELETE FROM change_request WHERE domain IN ('author', 'store');
DELETE FROM sync_flow WHERE domain IN ('author', 'store');
UPDATE repository SET model_id = NULL WHERE domain IN ('author', 'store');
DELETE FROM data_model WHERE domain IN ('author', 'store');
DELETE FROM repository WHERE domain IN ('author', 'store');
DELETE FROM ingest_batch WHERE domain IN ('author', 'store');
DELETE FROM steward_action WHERE domain IN ('author', 'store');
DELETE FROM source_field WHERE domain IN ('author', 'store');

ALTER TABLE repository DROP CONSTRAINT IF EXISTS repository_domain_check;
ALTER TABLE repository ADD CONSTRAINT repository_domain_check CHECK (domain IN ('customer', 'vendor', 'product', 'employee'));
ALTER TABLE change_request DROP CONSTRAINT IF EXISTS change_request_domain_check;
ALTER TABLE change_request ADD CONSTRAINT change_request_domain_check CHECK (domain IN ('customer', 'vendor', 'product', 'employee'));
ALTER TABLE ingest_batch DROP CONSTRAINT IF EXISTS ingest_batch_domain_check;
ALTER TABLE ingest_batch ADD CONSTRAINT ingest_batch_domain_check CHECK (domain IN ('customer', 'vendor', 'product', 'employee'));
ALTER TABLE data_model DROP CONSTRAINT IF EXISTS data_model_domain_check;
ALTER TABLE data_model ADD CONSTRAINT data_model_domain_check CHECK (domain IN ('customer', 'vendor', 'product', 'employee'));
ALTER TABLE steward_action DROP CONSTRAINT IF EXISTS steward_action_domain_check;
ALTER TABLE steward_action ADD CONSTRAINT steward_action_domain_check CHECK (domain IN ('customer', 'vendor', 'product', 'employee'));
