import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { open, fromSqlite } from '../server/ops-db.mjs'
import { migrate } from '../server/migrate.mjs'
import { dump, restore, verifyBackup } from '../server/backup.mjs'
import { prune } from '../server/retention.mjs'
import { handle } from '../server/service.mjs'
import { libsqlAdapter } from '../server/libsql-d1.mjs'

const asD1 = (db: any, counter?: { n: number; sql: string[] }) => ({ prepare: (sql: string) => {
  counter && (counter.n++, counter.sql.push(sql.slice(0, 40)))
  const wrap = (args: unknown[]) => ({ first: async () => (await db.run(sql, args)).rows[0] ?? null, all: async () => ({ results: (await db.run(sql, args)).rows }), run: async () => { await db.run(sql, args) } })
  return { ...wrap([]), bind: (...args: unknown[]) => wrap(args) } } })
const origin = 'https://short.example'
const send = (path: string, init: RequestInit = {}) => new Request(origin + path, { ...init, headers: { origin, 'content-type': 'application/json', ...init.headers as object } })
const create = async (d1: any, alias: string, url = 'https://example.com/x', extra: object = {}) => (await (await handle(send('/api', { method: 'POST', body: JSON.stringify({ alias, destinations: [{ url }], ...extra }) }), d1, '1.1.1.1', 's')).json()).key as string

test('moderation audit: block with reason, close reports, unblock, dismiss, log', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'mod3-')), 'db.sqlite')
  const env = { ...process.env, LINK_DB_FILE: file, TURSO_DATABASE_URL: '' }
  const db = await open({ LINK_DB_FILE: file }), d1 = asD1(db)
  await create(d1, 'bad-one')
  await create(d1, 'ok-one')
  await handle(send('/api/bad-one/report', { method: 'POST', body: JSON.stringify({ reason: 'phishing' }) }), d1, '2.2.2.2', 's')
  await handle(send('/api/ok-one/report', { method: 'POST', body: JSON.stringify({ reason: 'mistake' }) }), d1, '2.2.2.2', 's')
  const run = (...args: string[]) => execFileSync('node', ['server/moderate.mjs', ...args], { env, encoding: 'utf8' })
  expect(run('reports')).toContain('phishing')
  expect(run('block', 'bad-one', 'confirmed', 'phishing', 'page')).toContain('Link blocked.')
  const row = (await db.run("SELECT blocked,blocked_reason,blocked_at FROM links WHERE alias='bad-one'")).rows[0]
  expect(row).toMatchObject({ blocked: 1, blocked_reason: 'confirmed phishing page' })
  expect(Number(row.blocked_at)).toBeGreaterThan(0)
  expect((await handle(send('/s/bad-one'), d1, '3.3.3.3', 's')).status).toBe(410)
  expect((await db.run("SELECT status FROM reports WHERE alias='bad-one'")).rows[0].status).toBe('actioned')
  expect(run('reports')).not.toContain('phishing')
  expect(run('reports', '--all')).toContain('phishing')
  expect(run('dismiss', 'ok-one')).toContain('Dismissed 1')
  expect(run('dismiss', 'ok-one')).toContain('No open reports')
  expect(run('unblock', 'bad-one')).toContain('Link unblocked.')
  expect((await db.run("SELECT blocked,blocked_reason FROM links WHERE alias='bad-one'")).rows[0]).toMatchObject({ blocked: 0, blocked_reason: null })
  const log = (await db.run('SELECT action,alias,detail FROM moderation_log ORDER BY id')).rows.map(r => ({ ...r }))
  expect(log).toEqual([{ action: 'block', alias: 'bad-one', detail: 'confirmed phishing page' }, { action: 'dismiss', alias: 'ok-one', detail: '1 report(s)' }, { action: 'unblock', alias: 'bad-one', detail: null }])
  expect(run('log', 'bad-one')).toContain('unblock')
  expect(run('block', 'ghost')).toContain('Alias not found.')
  expect((await db.run('SELECT COUNT(*) AS n FROM moderation_log')).rows[0].n).toBe(3) // failed actions leave no log entry
  await db.close()
})

test('duplicate reports within a day are stored once', async () => {
  const db = await open({ LINK_DB_FILE: ':memory:' }), d1 = asD1(db)
  await create(d1, 'dupe')
  for (let i = 0; i < 3; i++) await handle(send('/api/dupe/report', { method: 'POST', body: JSON.stringify({ reason: 'same text' }) }), d1, '4.4.4.' + i, 's')
  await handle(send('/api/dupe/report', { method: 'POST', body: JSON.stringify({ reason: 'different' }) }), d1, '4.4.4.9', 's')
  expect((await db.run('SELECT COUNT(*) AS n FROM reports')).rows[0].n).toBe(2)
})

test('backups: new data round-trips; old-format backups restore into the new schema; unmigrated targets are refused', async () => {
  const src = await open({ LINK_DB_FILE: ':memory:' }), d1 = asD1(src)
  await create(d1, 'audit-me')
  await src.run("UPDATE links SET blocked=1,blocked_reason='r',blocked_at=5 WHERE alias='audit-me'")
  await src.run("INSERT INTO moderation_log(at,action,alias,detail) VALUES(1,'block','audit-me','r')")
  const full = JSON.parse(JSON.stringify(await dump(src)))
  expect(full.schema).toBe(3)
  expect((await verifyBackup(full)).ok).toBe(true)
  const target = await open({ LINK_DB_FILE: ':memory:' })
  await restore(target, full)
  expect((await dump(target)).tables).toEqual(full.tables)

  // A backup written before migrations 2 and 3 (no new columns, no moderation_log or link_media table).
  const old = JSON.parse(JSON.stringify(full))
  delete old.tables.moderation_log
  delete old.tables.link_media
  old.tables.links = old.tables.links.map(({ blocked_reason, blocked_at, media_kind, media_label, media_desc, media_v, ...rest }: any) => rest)
  old.tables.reports = []
  expect((await verifyBackup(old)).ok).toBe(true)
  const fresh = await open({ LINK_DB_FILE: ':memory:' })
  await restore(fresh, old)
  expect((await fresh.run("SELECT alias,blocked,blocked_reason FROM links")).rows[0]).toMatchObject({ alias: 'audit-me', blocked: 1, blocked_reason: null })

  // A target that has not been migrated cannot silently lose the moderation data.
  const legacy = fromSqlite(new DatabaseSync(':memory:'))
  await migrate(legacy, [])
  await expect(restore(legacy, full)).rejects.toThrow(/db:migrate/)
  expect((await legacy.run('SELECT COUNT(*) AS n FROM links')).rows[0].n).toBe(0)
  await restore(legacy, old) // legacy-shaped data is fine
  expect((await legacy.run('SELECT COUNT(*) AS n FROM links')).rows[0].n).toBe(1)
})

test('retention removes only old, unused rows and supports a dry run', async () => {
  const db = await open({ LINK_DB_FILE: ':memory:' })
  const day = 86_400_000, now = Date.parse('2026-06-01T12:00:00Z')
  await db.run("INSERT INTO links(alias,owner,created,destinations) VALUES('a','h',1,'[]')")
  for (const d of ['2024-01-01', '2025-04-01', '2026-05-31']) await db.run('INSERT INTO daily VALUES(?,?,1)', ['a', d])
  await db.run("INSERT INTO reports(alias,reason,created,status,resolved_at) VALUES('a','old closed',1,'dismissed',?)", [now - 200 * day])
  await db.run("INSERT INTO reports(alias,reason,created,status,resolved_at) VALUES('a','recent closed',1,'actioned',?)", [now - 10 * day])
  await db.run("INSERT INTO reports(alias,reason,created,status) VALUES('a','ancient but open',1,'open')")
  await db.run("INSERT INTO moderation_log(at,action) VALUES(1,'block')")
  await db.run('INSERT INTO quotas VALUES(?,?,1)', ['old', Math.floor(now / 3_600_000) - 5])
  await db.run('INSERT INTO quotas VALUES(?,?,1)', ['now', Math.floor(now / 3_600_000)])
  expect(await prune(db, { now, dryRun: true })).toEqual({ daily: 2, reports: 1, quotas: 1 })
  expect((await db.run('SELECT COUNT(*) AS n FROM daily')).rows[0].n).toBe(3)
  expect(await prune(db, { now })).toEqual({ daily: 2, reports: 1, quotas: 1 })
  expect((await db.run('SELECT day FROM daily')).rows.map(r => r.day)).toEqual(['2026-05-31'])
  expect((await db.run('SELECT reason FROM reports ORDER BY reason')).rows.map(r => r.reason)).toEqual(['ancient but open', 'recent closed'])
  expect((await db.run('SELECT COUNT(*) AS n FROM moderation_log')).rows[0].n).toBe(1)
  expect((await db.run('SELECT bucket FROM quotas')).rows.map(r => r.bucket)).toEqual(['now'])
})

test('edit-key rotation revokes the old key and keeps the link', async () => {
  const db = await open({ LINK_DB_FILE: ':memory:' }), d1 = asD1(db)
  const oldKey = await create(d1, 'rotate-me')
  const res = await handle(send('/api/rotate-me/rotate-key', { method: 'POST', headers: { authorization: oldKey }, body: '{}' }), d1, '5.5.5.5', 's')
  expect(res.status).toBe(200)
  const { key } = await res.json()
  expect(key).not.toBe(oldKey)
  expect((await handle(send('/api/rotate-me/manage', { headers: { authorization: oldKey } }), d1, '5.5.5.5', 's')).status).toBe(403)
  expect((await handle(send('/api/rotate-me/manage', { headers: { authorization: key } }), d1, '5.5.5.5', 's')).status).toBe(200)
  expect((await handle(send('/api/rotate-me/rotate-key', { method: 'POST', headers: { authorization: oldKey }, body: '{}' }), d1, '5.5.5.5', 's')).status).toBe(403)
  expect((await handle(send('/s/rotate-me'), d1, '6.6.6.6', 's')).status).toBe(303)
  expect((await handle(send('/api/rotate-me/rotate-key', { method: 'POST', headers: { authorization: key, origin: 'https://evil.example' }, body: '{}' }), d1, '5.5.5.5', 's')).status).toBe(403)
})

test('a plain visit to a single-destination link needs two statements; blocked hosts still block', async () => {
  const db = await open({ LINK_DB_FILE: ':memory:' })
  await create(asD1(db), 'quick', 'https://example.com/quick')
  const counter = { n: 0, sql: [] as string[] }
  const hit = await handle(send('/s/quick'), asD1(db, counter), '7.7.7.7', 's')
  expect(hit.status).toBe(303)
  expect(counter.n).toBe(2)

  await db.run("INSERT INTO denied_hosts VALUES('example.com')")
  const blocked = await handle(send('/s/quick'), asD1(db), '7.7.7.7', 's')
  expect(blocked.status).toBe(410)
  expect(await blocked.text()).toContain('Destination blocked')
  expect((await db.run("SELECT opens FROM links WHERE alias='quick'")).rows[0].opens).toBe(1) // the blocked visit was not counted
  // HEAD, collections and capped links keep the full check.
  expect((await handle(send('/s/quick', { method: 'HEAD' }), asD1(db), '7.7.7.7', 's')).status).toBe(410)
  await db.run('DELETE FROM denied_hosts')
  await create(asD1(db), 'capped', 'https://example.com/c', { limit: 5 })
  const cap = await handle(send('/s/capped'), asD1(db), '7.7.7.7', 's')
  expect(cap.status).toBe(200) // chooser page, not a redirect
})

test('database calls time out quickly; reads retry once and writes never retry', async () => {
  const never = new Promise(() => {})
  let calls = 0
  const hanging = { execute: () => { calls++; return never } }
  const adapter = libsqlAdapter(hanging as any, { timeoutMs: 40 })
  const started = Date.now()
  await expect(adapter.prepare('SELECT 1').first()).rejects.toMatchObject({ status: 503, message: expect.stringMatching(/did not respond/) })
  expect(calls).toBe(2)
  expect(Date.now() - started).toBeLessThan(1000)
  calls = 0
  await expect(adapter.prepare('UPDATE links SET opens=1').bind().run()).rejects.toMatchObject({ status: 503 })
  expect(calls).toBe(1)

  let flaky = 0
  const recovering = { execute: async () => { if (flaky++ === 0) throw new Error('network reset'); return { columns: ['x'], rows: [[1]], rowsAffected: 0 } } }
  expect(await libsqlAdapter(recovering as any).prepare('SELECT 1 AS x').first()).toEqual({ x: 1 })

  // Through the service the failure is a 503 with a request id and a plain message.
  const lines: string[] = []
  const original = console.error
  console.error = (...a: unknown[]) => { lines.push(a.join(' ')) }
  try {
    const res = await handle(send('/api/some/availability'), libsqlAdapter(hanging as any, { timeoutMs: 20 }), '8.8.8.8', 's')
    expect(res.status).toBe(503)
    expect((await res.json()).error).toMatch(/try again/)
    expect(lines.some(l => l.includes('"status":503'))).toBe(true)
  } finally { console.error = original }
})
