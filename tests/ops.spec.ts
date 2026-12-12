import { test, expect } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { open } from '../server/ops-db.mjs'
import { dump, restore } from '../server/backup.mjs'
import { handle } from '../server/service.mjs'

const mem = { LINK_DB_FILE: ':memory:' }
const asD1 = (db: any) => ({ prepare: (sql: string) => { const wrap = (args: unknown[]) => ({
  first: async () => (await db.run(sql, args)).rows[0] ?? null, all: async () => ({ results: (await db.run(sql, args)).rows }), run: async () => { await db.run(sql, args) } })
  return { ...wrap([]), bind: (...args: unknown[]) => wrap(args) } } })
const origin = 'https://short.example'
const req = (path: string, init: RequestInit = {}) => new Request(origin + path, { ...init, headers: { origin, 'content-type': 'application/json', ...init.headers as object } })

test('backup and restore reproduce links, history, reports and denied hosts', async () => {
  const source = await open(mem), target = await open(mem)
  const d1 = asD1(source)
  const created = await (await handle(req('/api', { method: 'POST', body: JSON.stringify({ alias: 'keep-me', destinations: [{ url: 'https://example.com/x', label: 'X' }] }) }), d1, '1.1.1.1', 's')).json()
  await handle(req('/s/keep-me?via=email'), d1, '1.1.1.1', 's')
  await handle(req('/s/keep-me'), d1, '1.1.1.1', 's')
  await handle(req('/api/keep-me/report', { method: 'POST', body: JSON.stringify({ reason: 'test' }) }), d1, '1.1.1.1', 's')
  await source.run('INSERT INTO denied_hosts(host) VALUES(?)', ['bad.example'])

  const backup = JSON.parse(JSON.stringify(await dump(source)))
  expect(backup.tables.links).toHaveLength(1)
  await target.run("INSERT INTO reports(alias,reason,created) VALUES('stale','old',1)")
  expect(await restore(target, backup)).toEqual({ links: 1, daily: 1, reports: 1, denied_hosts: 1, link_media: 0, moderation_log: 0 })
  expect((await dump(target)).tables).toEqual(backup.tables)

  // The restored database still serves the link and honours the original private edit key.
  const d2 = asD2(target)
  expect((await handle(req('/s/keep-me'), d2, '2.2.2.2', 's')).headers.get('location')).toBe('https://example.com/x')
  const manage = await (await handle(req('/api/keep-me/manage', { headers: { authorization: created.key } }), d2, '2.2.2.2', 's')).json()
  expect(manage.item.opens).toBe(3)
  function asD2(db: unknown) { return asD1(db) }
})

test('restore rejects malformed backups without changing data', async () => {
  const db = await open(mem)
  await expect(restore(db, { format: 'other' })).rejects.toThrow(/Not a URL Shortener backup/)
  await expect(restore(db, { format: 'url-shortener-backup', version: 1, tables: { links: [], daily: [], reports: [] } })).rejects.toThrow(/missing table/)
  await expect(restore(db, { format: 'url-shortener-backup', version: 1, tables: { links: [{ alias: 'a' }], daily: [], reports: [], denied_hosts: [] } })).rejects.toThrow(/missing a column/)
  expect((await db.run('SELECT COUNT(*) AS n FROM links')).rows[0].n).toBe(0)
})

test('restore CLI rejects conflicting database targets before opening either database', () => {
  const result = spawnSync(process.execPath, ['scripts/db-restore.mjs', 'unused.json', '--yes'], {
    env: { ...process.env, LINK_DB_FILE: ':memory:', TURSO_DATABASE_URL: 'invalid-url' },
    encoding: 'utf8'
  })
  expect(result.status).toBe(1)
  expect(result.stderr.trim()).toBe('Restore target is ambiguous. Unset TURSO_DATABASE_URL for local SQLite, or unset LINK_DB_FILE for Turso.')
})

test('moderation CLI blocks, unblocks and lists reports on a database file', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'mod-')), 'db.sqlite')
  const env = { ...process.env, LINK_DB_FILE: file, TURSO_DATABASE_URL: '' }
  const db = await open({ LINK_DB_FILE: file })
  const d1 = asD1(db)
  await handle(req('/api', { method: 'POST', body: JSON.stringify({ alias: 'modme', destinations: [{ url: 'https://example.com/m' }] }) }), d1, '3.3.3.3', 's')
  const run = (...args: string[]) => execFileSync('node', ['server/moderate.mjs', ...args], { env, encoding: 'utf8' })
  expect(run('block', 'modme')).toContain('Link blocked.')
  expect((await handle(req('/s/modme'), d1, '3.3.3.3', 's')).status).toBe(410)
  run('unblock', 'modme')
  expect((await handle(req('/s/modme'), d1, '3.3.3.3', 's')).status).toBe(303)
  expect(run('block', 'nope')).toContain('Alias not found.')
  const list = join(tmpdir(), 'hosts-' + Date.now() + '.txt'); writeFileSync(list, '# c\nbad.example\n')
  run('import-denied-hosts', list)
  expect((await db.run('SELECT host FROM denied_hosts')).rows).toEqual([{ host: 'bad.example' }])
  expect(() => run('import-denied-hosts', writeBad())).toThrow()
  function writeBad() { const f = join(tmpdir(), 'bad-' + Date.now() + '.txt'); writeFileSync(f, 'not a domain!'); return f }
  await db.close()
})

import { autoBackup } from '../server/auto-backup.mjs'
import { verifyBackup } from '../server/backup.mjs'
import { readdirSync, readFileSync, utimesSync } from 'node:fs'

test('automatic backups are verified, rate limited and rotated; corruption is detected', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'auto-')), 'auto')
  const db = await open(mem)
  await handle(req('/api', { method: 'POST', body: JSON.stringify({ alias: 'auto-1', destinations: [{ url: 'https://example.com/auto' }] }) }), asD1(db), '4.4.4.4', 's')
  const day = 86_400_000, t0 = Date.parse('2026-01-01T00:00:00Z')
  const first = await autoBackup(db, { dir, now: t0 })
  expect(first.skipped).toBe(false)
  expect(first.counts.links).toBe(1)
  // Within a day: skipped. Backdate the file's mtime to the fake clock so age checks are deterministic.
  utimesSync(first.file, t0 / 1000, t0 / 1000)
  expect((await autoBackup(db, { dir, now: t0 + 1000 })).skipped).toBe(true)
  for (let i = 1; i <= 9; i++) {
    const r = await autoBackup(db, { dir, now: t0 + i * day, keep: 7 })
    expect(r.skipped).toBe(false)
    utimesSync(r.file, (t0 + i * day) / 1000, (t0 + i * day) / 1000)
  }
  const files = readdirSync(dir)
  expect(files).toHaveLength(7)
  expect(files.some(f => f.endsWith('.tmp'))).toBe(false)
  expect(files.sort().at(-1)).toContain('2026-01-10')

  const saved = JSON.parse(readFileSync(join(dir, files[0]), 'utf8'))
  expect((await verifyBackup(saved)).ok).toBe(true)
  saved.tables.links[0].destinations = 123 // wrong type survives JSON but must not be silently accepted as the same data
  delete saved.tables.links[0].owner
  expect((await verifyBackup(saved)).ok).toBe(false)
})
