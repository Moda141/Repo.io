-- A repository's owners are users of the platform, picked when it is created (the console lists the real users).
ALTER TABLE repository ADD COLUMN owners TEXT[] NOT NULL DEFAULT '{}';
UPDATE repository SET owners = ARRAY[owner] WHERE owner IS NOT NULL;
