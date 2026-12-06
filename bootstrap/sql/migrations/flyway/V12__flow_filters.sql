-- p1-trial: a Data sync flow takes only the source records its filters keep (all conditions must hold).
-- [{"col": "AccountType", "op": "eq|ne|in|notIn|between", "val": "02", "val2": null}]
ALTER TABLE sync_flow ADD COLUMN filters JSONB NOT NULL DEFAULT '[]';
