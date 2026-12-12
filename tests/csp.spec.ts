import { test, expect } from '@playwright/test'
import { build, preview } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const config = JSON.parse(readFileSync('vercel.json', 'utf8'))
const csp = config.headers.find((h: any) => h.source === '/').headers.find((h: any) => h.key === 'Content-Security-Policy').value

test.setTimeout(90000)
test('the CSP in vercel.json matches the built page and lets the app work', async ({ page }) => {
  process.env.LINK_TEST_DB = 'memory'
  await build({ logLevel: 'error' })
  const html = readFileSync('dist/index.html', 'utf8')
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => 'sha256-' + createHash('sha256').update(m[1]).digest('base64'))
  expect(inline.length).toBeGreaterThan(0)
  for (const hash of inline) expect(csp).toContain(`'${hash}'`)
  expect(html).not.toMatch(/\sstyle="/)

  const server = await preview({ preview: { host: '127.0.0.1', port: 5178, strictPort: true } })
  try {
    const violations: string[] = []
    page.on('console', m => { if (/content security policy/i.test(m.text())) violations.push(m.text()) })
    await page.route('http://127.0.0.1:5178/', async route => {
      const response = await route.fetch()
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } })
    })
    await page.goto('http://127.0.0.1:5178/')
    await expect.poll(() => page.evaluate(() => Array.from(document.fonts).some(font => font.family === 'Inter' && font.status === 'loaded'))).toBe(true)
    await page.locator('#firstUrl').fill('https://example.com/csp')
    await page.getByText('Link options', { exact: true }).click()
    await page.getByLabel('Custom alias').fill('csp-check')
    await page.locator('#creator .primary').click()
    await expect(page.locator('#publicUrl')).toHaveValue(/\/csp-check$/)
    await expect(page.locator('#qrArea img')).toBeVisible()
    await expect(page.locator('.dest-card')).toHaveCount(1)
    await page.getByRole('button', { name: 'Customise QR' }).click()
    await expect(page.locator('#standaloneQr img')).toBeVisible()
    await page.getByLabel('Dot style').selectOption('rounded')
    await page.locator('.swatch').nth(1).click()
    await expect(page.locator('#standaloneQr img')).toBeVisible()
    await page.goto('http://127.0.0.1:5178/#links')
    await expect(page.locator('#rows')).toContainText('/csp-check')
    const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()])
    expect(csv.suggestedFilename()).toBe('links.csv')
    await page.locator('#theme').click()
    await page.goto('http://127.0.0.1:5178/#help')
    await expect(page.getByRole('heading', { level: 2, name: 'Help' })).toBeInViewport()
    expect(violations).toEqual([])
  } finally { await server.close() }
})
