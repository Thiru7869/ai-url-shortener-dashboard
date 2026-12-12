import { mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dump, verifyBackup } from './backup.mjs'

// Writes a verified JSON backup into dir unless one newer than maxAgeMs already exists, then keeps only the newest `keep`.
export async function autoBackup(db, { dir = 'backups/auto', maxAgeMs = 86_400_000, keep = 7, now = Date.now() } = {}) {
  mkdirSync(dir, { recursive: true })
  const list = () => readdirSync(dir).filter(f => /^links-.+\.json$/.test(f)).sort()
  const newest = list().at(-1)
  if (newest && now - statSync(join(dir, newest)).mtimeMs < maxAgeMs) return { skipped: true, file: join(dir, newest) }
  const backup = await dump(db)
  const check = await verifyBackup(backup)
  if (!check.ok) throw new Error('Backup failed verification: ' + check.problems.join('; '))
  const file = join(dir, `links-${new Date(now).toISOString().replace(/[:.]/g, '-')}.json`)
  writeFileSync(file + '.tmp', JSON.stringify(backup, null, 1), { mode: 0o600 })
  renameSync(file + '.tmp', file)
  for (const old of list().slice(0, -keep)) rmSync(join(dir, old))
  return { skipped: false, file, counts: check.counts }
}
