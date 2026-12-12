import { test, expect } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { open, fromSqlite } from '../server/ops-db.mjs'
import { migrate } from '../server/migrate.mjs'
import { handle } from '../server/service.mjs'

const asD1 = (db: any) => ({ prepare: (sql: string) => { const wrap = (args: unknown[]) => ({
  first: async () => (await db.run(sql, args)).rows[0] ?? null, all: async () => ({ results: (await db.run(sql, args)).rows }), run: async () => { await db.run(sql, args) } })
  return { ...wrap([]), bind: (...args: unknown[]) => wrap(args) } } })
const origin = 'https://short.example'
const post = (path: string, body: unknown, headers: Record<string, string> = {}) => new Request(origin + path, { method: 'POST', body: JSON.stringify(body), headers: { origin, 'content-type': 'application/json', ...headers } })

test('migrations: fresh database, re-run, and pre-versioning database', async () => {
  const fresh = fromSqlite(new DatabaseSync(':memory:'))
  const extra = [{ version: 2, name: 'add note', statements: ['ALTER TABLE links ADD COLUMN note TEXT'] }]
  expect(await migrate(fresh, extra)).toEqual({ applied: [1, 2], current: 2 })
  expect(await migrate(fresh, extra)).toEqual({ applied: [], current: 2 })
  expect((await fresh.run('SELECT version,name FROM schema_migrations ORDER BY version')).rows.map(r => ({ ...r }))).toEqual([{ version: 1, name: 'baseline' }, { version: 2, name: 'add note' }])

  // A database created before versioning existed keeps its data and is recorded as version 1.
  const legacy = new DatabaseSync(':memory:')
  const handleLegacy = fromSqlite(legacy)
  await handleLegacy.exec((await import('node:fs')).readFileSync('server/schema.sql', 'utf8'))
  await handleLegacy.run("INSERT INTO links(alias,owner,created,destinations) VALUES('old','h',1,'[]')")
  expect((await migrate(handleLegacy, extra)).applied).toEqual([1, 2])
  expect((await handleLegacy.run('SELECT alias,note FROM links')).rows.map(r => ({ ...r }))).toEqual([{ alias: 'old', note: null }])
})

test('a failing migration rolls back completely and is retried next time', async () => {
  const db = fromSqlite(new DatabaseSync(':memory:'))
  const broken = [{ version: 2, name: 'broken', statements: ['ALTER TABLE links ADD COLUMN half_done TEXT', 'ALTER TABLE no_such_table ADD COLUMN x TEXT'] }]
  await expect(migrate(db, broken)).rejects.toThrow()
  expect((await db.run("SELECT name FROM pragma_table_info('links') WHERE name='half_done'")).rows).toHaveLength(0)
  expect((await db.run('SELECT version FROM schema_migrations')).rows.map(r => Number(r.version))).toEqual([1])
  const fixed = [{ version: 2, name: 'fixed', statements: ['ALTER TABLE links ADD COLUMN half_done TEXT'] }]
  expect((await migrate(db, fixed)).applied).toEqual([2])
})

test('invalid migration lists are rejected before anything is applied', async () => {
  const db = fromSqlite(new DatabaseSync(':memory:'))
  await expect(migrate(db, [{ version: 2, name: 'a', statements: [] }, { version: 2, name: 'b', statements: [] }])).rejects.toThrow(/Invalid migration/)
  await expect(migrate(db, [{ version: 1, name: 'bad', statements: [] }])).rejects.toThrow(/Invalid migration/)
})

test('health reports the schema version', async () => {
  const db = await open({ LINK_DB_FILE: ':memory:' })
  const res = await handle(new Request(origin + '/health'), asD1(db), '1.1.1.1', 's')
  expect(await res.json()).toEqual({ ok: true, schema: 3 })
})

test('server errors are logged with a request id and no request data, and the id is returned', async () => {
  const lines: string[] = []
  const original = console.error
  console.error = (...args: unknown[]) => { lines.push(args.map(String).join(' ')) }
  try {
    const broken = { prepare: () => { throw new Error('disk on fire') } }
    const key = 'SUPER-SECRET-EDIT-KEY'
    const res = await handle(new Request(origin + '/api/private-alias/manage', { headers: { authorization: key } }), broken as any, '1.1.1.1', 's')
    const body = await res.json()
    expect(res.status).toBe(500)
    expect(body.error).toBe('Unable to complete this request.')
    expect(body.requestId).toMatch(/^[0-9a-f]{8}$/)
    expect(res.headers.get('x-request-id')).toBe(body.requestId)
    expect(lines).toHaveLength(1)
    const entry = JSON.parse(lines[0].replace('[service] ', ''))
    expect(entry).toMatchObject({ id: body.requestId, method: 'GET', route: 'api', status: 500, message: 'disk on fire' })
    expect(lines[0]).not.toContain(key)
    expect(lines[0]).not.toContain('private-alias')

    // Pages for visitors show the reference but never internal details.
    const page = await handle(new Request(origin + '/s/some-link'), broken as any, '1.1.1.1', 's')
    const html = await page.text()
    expect(page.status).toBe(500)
    expect(html).toContain('Reference ' + page.headers.get('x-request-id'))
    expect(html).not.toContain('disk on fire')
    // Expected client errors are not logged.
    lines.length = 0
    const db = await open({ LINK_DB_FILE: ':memory:' })
    await handle(new Request(origin + '/s/missing'), asD1(db), '1.1.1.1', 's')
    expect(lines).toHaveLength(0)
  } finally { console.error = original }
})
