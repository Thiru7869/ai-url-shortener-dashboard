// Operator database access. Local SQLite (.data/links.sqlite) is the default;
// setting TURSO_DATABASE_URL targets a hosted libSQL database instead.
// open() resolves to { target, run(sql,args) -> {rows,changes}, transaction(fn), close() }.
export async function open(env = process.env, { migrate: autoMigrate = true } = {}) {
  if (env.TURSO_DATABASE_URL) {
    const { createClient } = await import('@libsql/client/web')
    const client = createClient({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN })
    const run = async (sql, args = []) => {
      const result = await client.execute({ sql, args })
      return { rows: result.rows.map(row => Object.fromEntries(result.columns.map((c, i) => [c, row[i]]))), changes: result.rowsAffected }
    }
    return {
      target: 'Turso database', run, close: () => client.close(),
      exec: script => client.executeMultiple(script),
      // Statements run as one atomic batch; fn receives a collector and the batch is sent when it returns.
      async transaction(fn) {
        const statements = []
        await fn((sql, args = []) => statements.push({ sql, args }))
        if (statements.length) await client.batch(statements, 'write')
      }
    }
  }
  const { DatabaseSync } = await import('node:sqlite')
  const { mkdirSync } = await import('node:fs')
  const { migrate } = await import('./migrate.mjs')
  const file = env.LINK_DB_FILE || '.data/links.sqlite'
  if (file !== ':memory:') mkdirSync('.data', { recursive: true })
  const db = new DatabaseSync(file)
  const handle = fromSqlite(db, 'local SQLite (' + file + ')')
  if (autoMigrate) await migrate(handle)
  return handle
}

// Wraps a node:sqlite DatabaseSync in the same interface as the hosted database handle.
export function fromSqlite(db, target = 'SQLite') {
  return {
    target, close: () => db.close(),
    exec: async script => { db.exec(script) },
    run: async (sql, args = []) => {
      const stmt = db.prepare(sql)
      if (/^\s*(select|pragma)|returning/i.test(sql)) { const rows = stmt.all(...args); return { rows, changes: rows.length } }
      return { rows: [], changes: Number(stmt.run(...args).changes) }
    },
    async transaction(fn) {
      const statements = []
      await fn((sql, args = []) => statements.push({ sql, args }))
      db.exec('BEGIN')
      try { for (const s of statements) db.prepare(s.sql).run(...s.args); db.exec('COMMIT') }
      catch (error) { db.exec('ROLLBACK'); throw error }
    }
  }
}
