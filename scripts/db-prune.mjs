// Usage: node scripts/db-prune.mjs [--yes]
// Removes old history the service no longer reads (see server/retention.mjs). Without --yes it only reports counts.
// Run `npm run db:backup` first. Targets local SQLite, or Turso when TURSO_DATABASE_URL is set.
import { open } from '../server/ops-db.mjs'
import { prune } from '../server/retention.mjs'

const db = await open()
try {
  const dryRun = process.argv[2] !== '--yes'
  const result = await prune(db, { dryRun })
  console.log(`${db.target}: ${dryRun ? 'would remove' : 'removed'}`, result)
  if (dryRun) console.log('Re-run with --yes to delete.')
} finally { await db.close() }
