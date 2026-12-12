// Usage: node scripts/db-verify.mjs FILE
// Loads a backup into a scratch in-memory database and confirms it round-trips. Touches no real database.
import { readFileSync } from 'node:fs'
import { verifyBackup } from '../server/backup.mjs'

const file = process.argv[2]
if (!file) { console.error('Usage: node scripts/db-verify.mjs FILE'); process.exit(1) }
const result = await verifyBackup(JSON.parse(readFileSync(file, 'utf8')))
console.log(result.ok ? 'Backup is restorable.' : 'Backup FAILED verification.', result.ok ? result.counts : result.problems)
process.exit(result.ok ? 0 : 1)
