// Usage: node scripts/db-restore.mjs FILE --yes
// Restores a backup into local SQLite, or Turso when TURSO_DATABASE_URL is set. Existing rows with the same key are replaced.
import { readFileSync } from 'node:fs'
import { open } from '../server/ops-db.mjs'
import { restore } from '../server/backup.mjs'

const [file, confirm] = process.argv.slice(2)
if (!file) { console.error('Usage: node scripts/db-restore.mjs FILE --yes'); process.exit(1) }
if (process.env.TURSO_DATABASE_URL && process.env.LINK_DB_FILE) {
  console.error('Restore target is ambiguous. Unset TURSO_DATABASE_URL for local SQLite, or unset LINK_DB_FILE for Turso.')
  process.exit(1)
}
const db = await open()
try {
  if (confirm !== '--yes') { console.error(`Would restore ${file} into ${db.target}. Re-run with --yes to proceed.`); process.exit(1) }
  console.log(`Restored into ${db.target}:`, await restore(db, JSON.parse(readFileSync(file, 'utf8'))))
} finally { await db.close() }
