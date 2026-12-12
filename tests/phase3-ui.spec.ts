import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseVaultFile } from '../src/data/vault'

test.use({ extraHTTPHeaders: { 'x-test-ip': '10.99.0.1' } })

test('theme follows the OS until a choice is made; the font is the system stack', async ({ browser }) => {
  const dark = await browser.newContext({ colorScheme: 'dark' })
  const page = await dark.newPage()
  await page.goto('http://127.0.0.1:5176/')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('button', { name: 'Light mode' })).toBeVisible()
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/system-ui/)
  // An explicit choice wins over the OS setting and survives a reload.
  await page.getByRole('button', { name: 'Light mode' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await dark.close()

  const light = await browser.newContext({ colorScheme: 'light' })
  const p2 = await light.newPage()
  await p2.goto('http://127.0.0.1:5176/')
  await expect(p2.locator('html')).toHaveAttribute('data-theme', 'light')
  await p2.emulateMedia({ colorScheme: 'dark' }) // live OS change, no stored choice
  await expect(p2.locator('html')).toHaveAttribute('data-theme', 'dark')
  await p2.getByRole('button', { name: 'Light mode' }).click()
  await p2.emulateMedia({ colorScheme: 'light' })
  await p2.emulateMedia({ colorScheme: 'dark' })
  await expect(p2.locator('html')).toHaveAttribute('data-theme', 'light') // stored choice is not overridden
  await light.close()
})

test('vault files: valid, malformed, foreign and partly invalid', () => {
  const good = { format: 'url-shortener-device-links', version: 1, links: [{ alias: 'a-1', key: 'k'.repeat(32) }, { alias: 'emoji-🎉', key: 'x'.repeat(40) }] }
  expect(parseVaultFile(JSON.stringify(good))).toEqual({ entries: good.links, skipped: 0 })
  const mixed = { ...good, links: [...good.links, { alias: 'bad alias!', key: 'k'.repeat(32) }, { alias: 'short-key', key: 'x' }, { alias: 5, key: 'k'.repeat(32) }, null] }
  expect(parseVaultFile(JSON.stringify(mixed))).toMatchObject({ skipped: 4 })
  expect(() => parseVaultFile('not json')).toThrow(/valid links file/)
  expect(() => parseVaultFile(JSON.stringify({ format: 'other', version: 1, links: [] }))).toThrow(/not a links file/)
  expect(() => parseVaultFile(JSON.stringify({ ...good, version: 2 }))).toThrow(/not a links file/)
})

test('edit-key rotation and device link export/import in the browser', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Destination URL', { exact: true }).fill('https://example.com/vault')
  await page.getByText('Link options', { exact: true }).click()
  await page.getByLabel('Custom alias').fill('vault-link')
  await page.getByRole('button', { name: 'Create short link' }).click()
  await expect(page.getByLabel('Public address')).toHaveValue(/vault-link$/)
  const oldKey = await page.evaluate(() => JSON.parse(localStorage.getItem('link-desk.saved.v1')!)[0].key as string)

  // Rotate from the manage dialog.
  await page.locator('#owner').click()
  const dialog = page.locator('#modal')
  await dialog.getByText('Edit key', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Replace edit key' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('link-desk.saved.v1')!)[0].key)).toBe(oldKey) // cancelled: nothing changed
  await dialog.getByRole('button', { name: 'Replace edit key' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Replace key' }).click()
  const newKey = await dialog.locator('#newKey').inputValue()
  expect(newKey).not.toBe(oldKey)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('link-desk.saved.v1')!)[0].key)).toBe(newKey)
  expect((await page.request.get('/api/vault-link/manage', { headers: { authorization: oldKey } })).status()).toBe(403)
  expect((await page.request.get('/api/vault-link/manage', { headers: { authorization: newKey } })).status()).toBe(200)
  // The same dialog keeps working with the new key.
  await dialog.getByRole('button', { name: 'Pause' }).click()
  await expect(dialog).toContainText('Paused')
  await page.getByRole('button', { name: 'Close dialog' }).click()

  // Export, wipe, import.
  await page.goto('/#links')
  await expect(page.locator('#rows')).toContainText('/vault-link')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export links' }).click()])
  expect(download.suggestedFilename()).toBe('short-link-device-links.json')
  const text = readFileSync(await download.path()!, 'utf8')
  expect(JSON.parse(text).links).toEqual([{ alias: 'vault-link', key: newKey }])
  await page.getByRole('button', { name: 'Forget all links' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Forget all' }).click()
  await expect(page.locator('#emptyDash')).toBeVisible()
  await page.locator('#importVault').setInputFiles(download.suggestedFilename() && join(await (async () => { const d = mkdtempSync(join(tmpdir(), 'vault-')); writeFileSync(join(d, 'links.json'), text); return d })(), 'links.json'))
  await expect(page.locator('#vaultStatus')).toContainText('Imported 1 link.')
  await expect(page.locator('#rows')).toContainText('/vault-link')
  await expect(page.locator('#rows')).toContainText('Paused')

  // A bad file is rejected without touching saved links.
  const bad = join(mkdtempSync(join(tmpdir(), 'vault-')), 'bad.json'); writeFileSync(bad, '{"format":"nope"}')
  await page.locator('#importVault').setInputFiles(bad)
  await expect(page.locator('#vaultStatus')).toContainText('not a links file')
  await expect(page.locator('#rows')).toContainText('/vault-link')
})
