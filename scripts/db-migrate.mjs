// Applies pending schema migrations to local SQLite, or to Turso when TURSO_DATABASE_URL is set.
// Safe to re-run. Takes no backup itself: run `npm run db:backup` first on a database you care about.
import { open } from '../server/ops-db.mjs'
import { migrate } from '../server/migrate.mjs'

const db = await open(process.env, { migrate: false })
try {
  const result = await migrate(db)
  console.log(`${db.target}: schema version ${result.current}.`, result.applied.length ? 'Applied: ' + result.applied.join(', ') : 'Already up to date.')
} finally { await db.close() }
