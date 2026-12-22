-- An applied Create request names the golden record it made. V1 refused a master ID on any Create, so the mastering job
-- could not mark one Deployed (found 2026-12-22 by the end-to-end test of request templates).
ALTER TABLE change_request DROP CONSTRAINT change_request_check;
ALTER TABLE change_request ADD CONSTRAINT change_request_master_id
  CHECK (CASE type WHEN 'Create' THEN master_id IS NULL OR state = 'Deployed' WHEN 'Merge' THEN true ELSE master_id IS NOT NULL END);
