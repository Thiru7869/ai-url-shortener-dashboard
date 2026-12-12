import { test, expect } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { fromSqlite } from '../server/ops-db.mjs'
import { migrate } from '../server/migrate.mjs'
import { createHandler } from '../server/vercel.mjs'
import { libsqlAdapter } from '../server/libsql-d1.mjs'

// Exercises the production (Vercel) entry point through the libSQL adapter. A fake libSQL client backed by
// node:sqlite stands in for Turso, so the adapter's row/argument mapping is verified without network access.
test.describe.configure({ mode: 'serial' })
const sqlite = new DatabaseSync(':memory:')
test.beforeAll(async () => { await migrate(fromSqlite(sqlite)) })
const fakeClient = {
  async execute({ sql, args }: { sql: string; args: unknown[] }) {
    const stmt = sqlite.prepare(sql)
    if (/^\s*(select|insert|update|delete)/i.test(sql) && /returning|^\s*select/i.test(sql)) {
      const rows = stmt.all(...(args as never[])) as Record<string, unknown>[]
      const columns = rows[0] ? Object.keys(rows[0]) : []
      return { columns, rows: rows.map(r => columns.map(c => r[c])), rowsAffected: 0 }
    }
    const r = stmt.run(...(args as never[]))
    return { columns: [], rows: [], rowsAffected: Number(r.changes) }
  }
}
const handler = createHandler(() => libsqlAdapter(fakeClient), { QUOTA_SECRET: 'test-secret' })
const origin = 'https://short.example'
const call = (path: string, init: RequestInit = {}) =>
  handler.fetch(new Request('http://internal.local' + path, { ...init, headers: { host: 'short.example', 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.9', ...init.headers as object } }))

test('health, create, redirect, count, manage, edit, pause, delete', async () => {
  expect((await call('/health')).status).toBe(200)
  const created = await call('/api', { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ alias: 'vercel-🚀', destinations: [{ url: 'https://example.com/a', label: 'A' }] }) })
  expect(created.status).toBe(201)
  const { key } = await created.json()
  const alias = encodeURIComponent('vercel-🚀')
  const hit = await call(`/s/${alias}?via=qr`)
  expect(hit.status).toBe(303)
  expect(hit.headers.get('location')).toBe('https://example.com/a')
  const manage = await (await call(`/api/${alias}/manage`, { headers: { authorization: key } })).json()
  expect(manage.item.opens).toBe(1)
  expect(manage.qr).toBe(1)
  expect(manage.daily[0].opens).toBe(1)
  expect((await call(`/api/${alias}/manage`, { headers: { authorization: 'wrong' } })).status).toBe(403)
  const edit = await call(`/api/${alias}/edit`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: key, origin }, body: JSON.stringify({ destinations: [{ url: 'https://example.org/b', label: 'B' }] }) })
  expect(edit.status).toBe(200)
  expect((await call(`/s/${alias}`)).headers.get('location')).toBe('https://example.org/b')
  await call(`/api/${alias}/pause`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: key, origin }, body: '{}' })
  expect((await call(`/s/${alias}`)).status).toBe(410)
  await call(`/api/${alias}/delete`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: key, origin }, body: '{}' })
  expect((await call(`/s/${alias}`)).status).toBe(404)
})

test('cross-origin writes, bad input and missing links are rejected', async () => {
  const body = JSON.stringify({ destinations: [{ url: 'https://example.com' }] })
  const json = { 'content-type': 'application/json' }
  expect((await call('/api', { method: 'POST', headers: { ...json, origin: 'https://evil.example' }, body })).status).toBe(403)
  expect((await call('/api', { method: 'POST', headers: { ...json, origin }, body: JSON.stringify({ destinations: [{ url: 'http://127.0.0.1' }] }) })).status).toBe(400)
  expect((await call('/s/nothing-here')).status).toBe(404)
})

test('hourly creation quota returns 429', async () => {
  const json = { 'content-type': 'application/json', origin, 'x-forwarded-for': '198.51.100.7' }
  let last = 0
  for (let i = 0; i < 31; i++) last = (await call('/api', { method: 'POST', headers: json, body: JSON.stringify({ destinations: [{ url: 'https://example.com/q' + i }] }) })).status
  expect(last).toBe(429)
})

test('missing database configuration fails closed without leaking details', async () => {
  const broken = createHandler(() => { throw new Error('TURSO_DATABASE_URL is not set') }, {})
  const res = await broken.fetch(new Request('https://short.example/health'))
  expect(res.status).toBe(500)
  expect(JSON.stringify(await res.json())).not.toMatch(/TURSO/)
})
