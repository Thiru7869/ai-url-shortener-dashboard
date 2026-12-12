import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { buckets, mergeDaily, sumSince, weekStart } from '../src/analytics'
import { importRows, parseCsv, toCsv } from '../src/csv'
import { open } from '../server/ops-db.mjs'
import { handle } from '../server/service.mjs'

test('analytics buckets group UTC days into Monday weeks and calendar months', () => {
  expect(weekStart('2026-03-01')).toBe('2026-02-23') // Sunday belongs to the week starting Monday 23 Feb
  expect(weekStart('2026-03-02')).toBe('2026-03-02')
  const daily = [{ day: '2026-03-02', opens: 2 }, { day: '2026-03-01', opens: 5 }, { day: '2026-02-24', opens: 1 }, { day: '2026-01-31', opens: 4 }]
  expect(buckets(daily, 'day').map(b => b.opens)).toEqual([2, 5, 1, 4])
  expect(buckets(daily, 'week')).toEqual([{ label: 'Week of 2026-03-02', opens: 2 }, { label: 'Week of 2026-02-23', opens: 6 }, { label: 'Week of 2026-01-26', opens: 4 }])
  expect(buckets(daily, 'month')).toEqual([{ label: '2026-03', opens: 7 }, { label: '2026-02', opens: 1 }, { label: '2026-01', opens: 4 }])
  const now = Date.parse('2026-03-02T12:00:00Z')
  expect([sumSince(daily, 1, now), sumSince(daily, 7, now), sumSince(daily, 30, now)]).toEqual([2, 8, 8])
  expect(mergeDaily([[{ day: 'a', opens: 1 }], [{ day: 'a', opens: 2 }, { day: 'b', opens: 1 }]])).toEqual([{ day: 'b', opens: 1 }, { day: 'a', opens: 3 }])
  expect(buckets([], 'week')).toEqual([])
})

test('CSV export quotes values, neutralises formulas and round-trips', () => {
  const rows = [['alias', 'note'], ['a,b', 'say "hi"\nnow'], ['=cmd|x', '+1'], ['emoji-🎉', '']]
  const text = toCsv(rows)
  expect(text).toContain("'=cmd|x")
  expect(text).toContain("'+1")
  expect(parseCsv(text)).toEqual([['alias', 'note'], ['a,b', 'say "hi"\nnow'], ["'=cmd|x", "'+1"], ['emoji-🎉', '']])
  expect(parseCsv('﻿url,alias\r\nhttps://a.example,x\r\n\r\nhttps://b.example,\r\n')).toEqual([['url', 'alias'], ['https://a.example', 'x'], ['https://b.example', '']])
})

test('CSV import accepts headers in any order, or bare rows', () => {
  expect(importRows('label,URL,alias\nShop,https://a.example,shop')).toEqual([{ url: 'https://a.example', alias: 'shop', label: 'Shop' }])
  expect(importRows('https://a.example\nhttps://b.example,bee,B')).toEqual([{ url: 'https://a.example', alias: '', label: '' }, { url: 'https://b.example', alias: 'bee', label: 'B' }])
})

const asD1 = (db: any) => ({ prepare: (sql: string) => { const wrap = (args: unknown[]) => ({
  first: async () => (await db.run(sql, args)).rows[0] ?? null, all: async () => ({ results: (await db.run(sql, args)).rows }), run: async () => { await db.run(sql, args) } })
  return { ...wrap([]), bind: (...args: unknown[]) => wrap(args) } } })
const origin = 'https://short.example'
const req = (path: string, init: RequestInit = {}) => new Request(origin + path, { ...init, headers: { origin, 'content-type': 'application/json', ...init.headers as object } })

test('alias availability is rate limited per network address; manage returns a year of history', async () => {
  const db = await open({ LINK_DB_FILE: ':memory:' }), d1 = asD1(db)
  const probe = (ip: string) => handle(req('/api/some-alias/availability', { method: 'GET', headers: { 'content-type': 'text/plain' } }), d1, ip, 's')
  for (let i = 0; i < 120; i++) expect((await probe('9.9.9.9')).status).toBe(200)
  const blocked = await probe('9.9.9.9')
  expect(blocked.status).toBe(429)
  expect((await blocked.json()).error).toMatch(/limit/i)
  expect((await probe('8.8.8.8')).status).toBe(200)

  const created = await (await handle(req('/api', { method: 'POST', body: JSON.stringify({ alias: 'history', destinations: [{ url: 'https://example.com/h' }] }) }), d1, '7.7.7.7', 's')).json()
  for (let i = 0; i < 400; i++) await db.run('INSERT OR REPLACE INTO daily VALUES(?,?,?)', ['history', new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10), 1])
  const manage = await (await handle(req('/api/history/manage', { headers: { authorization: created.key } }), d1, '7.7.7.7', 's')).json()
  expect(manage.daily).toHaveLength(366)
  expect(manage.daily[0].day > manage.daily[365].day).toBe(true)
})

test.describe('dashboard', () => {
  test.use({ extraHTTPHeaders: { 'x-test-ip': '10.20.30.40' } })

  test('remembered links, analytics periods, bulk actions, CSV export and CSV import', async ({ page }) => {
    const confirmRetire = (label: string) => page.getByRole('alertdialog').getByRole('button', { name: label, exact: true }).click()
    await page.goto('/')
    const create = async (alias: string, url: string) => {
      await page.goto('/#/')
      await page.getByLabel('Destination URL', { exact: true }).fill(url)
      await page.getByText('Link options', { exact: true }).click()
      await page.getByLabel('Custom alias').fill(alias)
      await page.getByRole('button', { name: 'Create short link' }).click()
      await expect(page.getByLabel('Public address')).toHaveValue(new RegExp(alias + '$'))
      await expect(page.getByLabel('Remember this link on this device')).toBeChecked()
    }
    await create('dash-one', 'https://example.com/one')
    await create('dash-two', 'https://example.org/two')
    for (let i = 0; i < 3; i++) await page.request.get('/s/dash-one', { maxRedirects: 0 })

    await page.getByRole('navigation').getByRole('link', { name: 'Dashboard' }).click()
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    const row = (alias: string) => page.locator('#rows tr', { hasText: '/' + alias })
    await expect(row('dash-one')).toContainText('Active')
    await expect(row('dash-one').locator('td').nth(2)).toHaveText('3')
    await expect(page.locator('#totals')).toContainText('Total opens')
    await expect(page.locator('#totalsActivity')).toContainText('3')
    await page.getByRole('button', { name: 'Weekly' }).click()
    await expect(page.locator('#totalsActivity')).toContainText('Week of')
    await page.getByRole('button', { name: 'Monthly' }).click()
    await expect(page.locator('#totalsActivity th[scope=row]').first()).toHaveText(/^\d{4}-\d{2}$/)

    // Per-link analytics in the manage dialog.
    await row('dash-one').getByRole('button', { name: /Manage/ }).click()
    await expect(page.locator('#modal')).toContainText('Activity (UTC)')
    await page.locator('#modal').getByRole('button', { name: 'Weekly' }).click()
    await expect(page.locator('#activityList')).toContainText('Week of')
    await page.getByRole('button', { name: 'Close dialog' }).click()

    // Bulk pause / resume.
    await page.getByLabel('Select all links').check()
    await page.getByRole('button', { name: 'Pause selected' }).click()
    await expect(page.locator('#bulkStatus')).toContainText('2 of 2 updated')
    await expect(row('dash-two')).toContainText('Paused')
    expect((await page.request.get('/s/dash-two', { maxRedirects: 0 })).status()).toBe(410)
    await page.getByLabel('Select all links').check()
    await page.getByRole('button', { name: 'Resume selected' }).click()
    await expect(row('dash-two')).toContainText('Active')

    // CSV export contains links and statistics but never edit keys.
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()])
    const exported = readFileSync(await download.path()!, 'utf8')
    expect(download.suggestedFilename()).toBe('links.csv')
    expect(exported).toContain('dash-one')
    expect(exported).toContain('https://example.org/two')
    const keyOf = await page.evaluate(() => JSON.parse(localStorage.getItem('link-desk.saved.v1')!)[0].key as string)
    expect(exported).not.toContain(keyOf)

    // Bulk creation reports every row, saves keys, and offers a keys file.
    await page.locator('#csvText').fill('url,alias,label\nhttps://example.com/b1,bulk-1,First\nnot a url,bulk-bad,Bad\nhttps://example.com/b2,dash-one,Dup\nhttps://example.com/b3,,')
    await page.getByRole('button', { name: 'Create links' }).click()
    await expect(page.locator('#bulkResult')).toContainText('2 of 4 created')
    const results = page.locator('#bulkTable tbody tr')
    await expect(results.nth(0)).toContainText('Created')
    await expect(results.nth(1)).not.toContainText('Created')
    await expect(results.nth(2)).toContainText('taken')
    const [keys] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download keys CSV' }).click()])
    expect(readFileSync(await keys.path()!, 'utf8')).toContain('bulk-1')
    await expect(row('bulk-1')).toContainText('Active')

    // Retire from the dashboard, then forget everything.
    await row('bulk-1').getByLabel(/Select/).check()
    await page.getByRole('button', { name: 'Retire selected' }).click()
    await confirmRetire('Retire')
    await expect(page.locator('#bulkStatus')).toContainText('1 of 1 updated')
    await expect(row('bulk-1')).toHaveCount(0)
    expect((await page.request.get('/s/bulk-1', { maxRedirects: 0 })).status()).toBe(404)
    await page.getByRole('button', { name: 'Forget all links' }).click()
    await confirmRetire('Forget all')
    await expect(page.locator('#emptyDash')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('link-desk.saved.v1'))).toBe('[]')
  })

  test('opting out of remembering keeps the key off this device; wrong keys show an actionable error', async ({ page }) => {
    await page.goto('/')
    await page.getByLabel('Destination URL', { exact: true }).fill('https://example.com/private')
    await page.getByText('Link options', { exact: true }).click()
    await page.getByLabel('Custom alias').fill('not-remembered')
    await page.getByRole('button', { name: 'Create short link' }).click()
    await page.getByLabel('Remember this link on this device').uncheck()
    expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('link-desk.saved.v1') || '[]') as unknown[]).length)).toBe(0)
    await page.goto('/#links')
    await expect(page.locator('#emptyDash')).toBeVisible()
    await page.getByLabel('Alias', { exact: true }).fill('not-remembered')
    await page.getByLabel('Private edit key').fill('wrong-key')
    await page.getByRole('button', { name: 'Add to Dashboard' }).click()
    await expect(page.locator('#addStatus')).toContainText('Incorrect alias or edit key')
    await page.getByRole('button', { name: 'Create links' }).click()
    await expect(page.locator('#bulkResult')).toContainText('Add at least one row')
  })
})
