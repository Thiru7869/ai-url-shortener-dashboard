// Logical backup and restore of all service tables as portable JSON.
// Works with any database handle from ops-db.mjs, so the same file restores local SQLite or Turso.
// Backups made before a schema change restore into newer databases (new columns take their defaults); a backup that
// carries data for a column the target lacks is refused until the target is migrated.
export const tables = {
  links: { columns: ['alias', 'owner', 'created', 'destinations', 'expiry', 'cap', 'opens', 'paused', 'removed', 'blocked', 'revision', 'qr', 'counts', 'fallback', 'blocked_reason', 'blocked_at', 'media_kind', 'media_label', 'media_desc', 'media_v'], required: 14 },
  daily: { columns: ['alias', 'day', 'opens'], required: 3 },
  reports: { columns: ['alias', 'reason', 'created', 'status', 'resolved_at'], required: 3 },
  denied_hosts: { columns: ['host'], required: 1 },
  link_media: { columns: ['alias', 'mime', 'width', 'height', 'bytes', 'data'], required: 6, optionalTable: true },
  moderation_log: { columns: ['id', 'at', 'action', 'alias', 'detail'], required: 5, optionalTable: true }
}
// quotas are short-lived rate-limit counters and are intentionally not backed up.

const present = async (db, name) => new Set((await db.run(`SELECT name FROM pragma_table_info('${name}')`)).rows.map(row => row.name))

export async function dump(db) {
  const data = {}
  for (const [name, { columns }] of Object.entries(tables)) {
    const have = await present(db, name)
    const selected = columns.filter(c => have.has(c))
    data[name] = selected.length ? (await db.run(`SELECT ${selected.join(',')} FROM ${name}`)).rows.map(row => ({ ...row })) : []
  }
  const version = await db.run('SELECT MAX(version) AS v FROM schema_migrations').then(r => Number(r.rows[0]?.v) || 1, () => 1)
  return { format: 'url-shortener-backup', version: 1, schema: version, created: new Date().toISOString(), tables: data }
}

export async function restore(db, backup) {
  if (backup?.format !== 'url-shortener-backup' || backup.version !== 1) throw new Error('Not a URL Shortener backup file.')
  const plan = {}
  for (const [name, { columns, required, optionalTable }] of Object.entries(tables)) {
    const rows = backup.tables?.[name] ?? (optionalTable ? [] : undefined)
    if (!Array.isArray(rows)) throw new Error('Backup is missing table ' + name + '.')
    for (const row of rows) if (columns.slice(0, required).some(c => !(c in row)) && !optionalTable) throw new Error('Backup row in ' + name + ' is missing a column.')
    const have = await present(db, name)
    if (rows.length && !have.size) throw new Error('The target database has no ' + name + ' table. Run npm run db:migrate first.')
    const used = columns.filter(c => rows.some(row => c in row))
    const missing = used.filter(c => !have.has(c))
    if (missing.length) throw new Error(`The target database lacks ${name}.${missing[0]}. Run npm run db:migrate first.`)
    plan[name] = { rows, used, exists: have.size > 0 }
  }
  // Links and denied hosts are upserted; reports, daily history and the moderation log are replaced by the backup's copy.
  await db.transaction(run => {
    for (const name of ['reports', 'daily', 'moderation_log']) if (plan[name].exists) run(`DELETE FROM ${name}`)
    for (const [name, { rows, used, exists }] of Object.entries(plan)) {
      if (!exists) continue
      for (const row of rows) run(`INSERT OR REPLACE INTO ${name}(${used.join(',')}) VALUES(${used.map(() => '?').join(',')})`, used.map(c => row[c] ?? null))
    }
  })
  return Object.fromEntries(Object.keys(tables).map(name => [name, plan[name].rows.length]))
}

// Compares only the columns the backup carries, so older backups verify against a newer schema.
const project = (rows, keys) => rows.map(row => JSON.stringify(keys.map(k => [k, row[k] ?? null]))).sort()

// Proves a backup is restorable: loads it into a scratch in-memory database, dumps it again and compares.
export async function verifyBackup(backup) {
  const { open } = await import('./ops-db.mjs')
  const scratch = await open({ LINK_DB_FILE: ':memory:' })
  try {
    const counts = await restore(scratch, backup)
    const again = await dump(scratch)
    const problems = Object.keys(tables).filter(name => {
      const original = backup.tables[name] ?? []
      const keys = original[0] ? Object.keys(original[0]).sort() : []
      return JSON.stringify(project(original, keys)) !== JSON.stringify(project(again.tables[name], keys))
    })
    return { ok: problems.length === 0, counts, problems }
  } catch (error) {
    return { ok: false, counts: {}, problems: [error.message] }
  } finally { await scratch.close() }
}
