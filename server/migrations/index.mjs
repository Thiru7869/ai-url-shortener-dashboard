// Ordered schema changes applied after the baseline (server/schema.sql, version 1).
// Each entry: { version, name, statements: [sql, ...] }. Statements run in one transaction together with the
// version record, so a failed migration leaves the database unchanged. Never edit a released migration; add a new one.
export const migrations = [
  {
    version: 2,
    name: 'moderation audit trail',
    statements: [
      'ALTER TABLE links ADD COLUMN blocked_reason TEXT',
      'ALTER TABLE links ADD COLUMN blocked_at INTEGER',
      "ALTER TABLE reports ADD COLUMN status TEXT NOT NULL DEFAULT 'open'",
      'ALTER TABLE reports ADD COLUMN resolved_at INTEGER',
      'CREATE INDEX IF NOT EXISTS reports_alias ON reports(alias)',
      'CREATE TABLE IF NOT EXISTS moderation_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, action TEXT NOT NULL, alias TEXT, detail TEXT)',
      'CREATE INDEX IF NOT EXISTS moderation_log_alias ON moderation_log(alias)'
    ]
  },
  {
    version: 3,
    name: 'shareable media',
    statements: [
      'ALTER TABLE links ADD COLUMN media_kind TEXT',
      'ALTER TABLE links ADD COLUMN media_label TEXT',
      'ALTER TABLE links ADD COLUMN media_desc TEXT',
      'ALTER TABLE links ADD COLUMN media_v INTEGER NOT NULL DEFAULT 0',
      'CREATE TABLE IF NOT EXISTS link_media (alias TEXT PRIMARY KEY, mime TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, bytes INTEGER NOT NULL, data TEXT NOT NULL)'
    ]
  }
]
