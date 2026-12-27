-- Custom field values on posts (defs live in board settings_json.customFields).
ALTER TABLE posts ADD COLUMN fields_json TEXT NOT NULL DEFAULT '{}';
