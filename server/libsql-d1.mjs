// Adapts a libSQL client (Turso or a local file) to the small D1-style interface
// that server/service.mjs uses: prepare(sql).first()/all() and prepare(sql).bind(...).first()/run()/all().
// Every call has a timeout so a slow database fails the request quickly instead of using the whole function budget,
// and plain reads are retried once. Writes are never retried automatically.
const plain = (result, row) => Object.fromEntries(result.columns.map((name, i) => [name, row[i]]))

export function libsqlAdapter(client, { timeoutMs = 4000 } = {}) {
  const attempt = (sql, args) => {
    let timer
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('Database timeout'), { status: 503, timeout: true })), timeoutMs) })
    return Promise.race([client.execute({ sql, args }), timeout]).finally(() => clearTimeout(timer))
  }
  const exec = async (sql, args = []) => {
    let result
    try { result = await attempt(sql, args) }
    catch (error) {
      if (!/^\s*select/i.test(sql)) throw error.timeout ? Object.assign(error, { message: 'The database did not respond in time. Please try again.' }) : error
      try { result = await attempt(sql, args) }
      catch (second) { throw second.timeout ? Object.assign(second, { message: 'The database did not respond in time. Please try again.' }) : second }
    }
    return { results: result.rows.map(row => plain(result, row)), changes: result.rowsAffected }
  }
  const statement = (sql, args) => ({
    first: async () => (await exec(sql, args)).results[0] ?? null,
    all: async () => ({ results: (await exec(sql, args)).results }),
    run: async () => { await exec(sql, args); return { success: true } }
  })
  return { prepare: sql => ({ ...statement(sql, []), bind: (...args) => statement(sql, args) }) }
}
