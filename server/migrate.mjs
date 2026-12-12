import { readFileSync } from 'node:fs'
import { migrations as released } from './migrations/index.mjs'

export const baselineSql = () => readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')

// Brings a database (ops-db handle) up to date. Safe to run repeatedly and on databases created before versioning existed:
// the baseline is idempotent, so an existing database is simply recorded as version 1.
export async function migrate(db, list = released) {
  await db.run('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)')
  const done = new Set((await db.run('SELECT version FROM schema_migrations')).rows.map(row => Number(row.version)))
  const applied = []
  if (!done.has(1)) {
    await db.exec(baselineSql())
    await db.run('INSERT INTO schema_migrations(version,name,applied_at) VALUES(1,?,?)', ['baseline', Date.now()])
    applied.push(1)
  }
  const ordered = [...list].sort((a, b) => a.version - b.version)
  ordered.forEach((m, i) => { if (m.version <= 1 || (i && m.version === ordered[i - 1].version)) throw new Error('Invalid migration version ' + m.version) })
  for (const m of ordered) {
    if (done.has(m.version)) continue
    await db.transaction(run => {
      for (const sql of m.statements) run(sql)
      run('INSERT INTO schema_migrations(version,name,applied_at) VALUES(?,?,?)', [m.version, m.name, Date.now()])
    })
    applied.push(m.version)
  }
  return { applied, current: Math.max(1, ...ordered.map(m => m.version)) }
}
