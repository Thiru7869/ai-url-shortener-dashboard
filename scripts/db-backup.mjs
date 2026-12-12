// Usage: node scripts/db-backup.mjs [FILE]   (default backups/links-<timestamp>.json)
//        node scripts/db-backup.mjs --auto    (verified, at most one per day, keeps the newest 7 in backups/auto; for schedulers)
// Backs up local SQLite, or Turso when TURSO_DATABASE_URL is set. The file contains hashed edit keys: store it privately.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { open } from '../server/ops-db.mjs'
import { autoBackup } from '../server/auto-backup.mjs'
import { dump } from '../server/backup.mjs'

const db = await open()
try {
  if (process.argv[2] === '--auto') {
    console.log(await autoBackup(db))
  } else {
    const file = process.argv[2] || `backups/links-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    const backup = await dump(db)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(backup, null, 1), { mode: 0o600 })
    console.log(`Backed up ${db.target} to ${file}:`, Object.fromEntries(Object.entries(backup.tables).map(([k, v]) => [k, v.length])))
  }
} finally { await db.close() }
