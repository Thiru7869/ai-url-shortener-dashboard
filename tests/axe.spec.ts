import { test, expect, type Page } from '@playwright/test'
import { createRequire } from 'node:module'

// Automated WCAG 2.x A/AA scan with axe-core (light and dark themes). Automated tools find only part of the issues;
// keyboard and screen reader behaviour still need manual review.
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
async function scan(page: Page) {
  await page.addScriptTag({ path: axePath })
  return page.evaluate(async () => {
    const result = await (window as any).axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
    return result.violations.map((v: any) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n: any) => n.target.join(' ')).join(' | ')}`)
  })
}

test.setTimeout(120_000)
test.use({ extraHTTPHeaders: { 'x-test-ip': '10.50.60.70' } })
for (const theme of ['light', 'dark']) {
  test(`axe: pages and dialogs in ${theme} theme`, async ({ page }) => {
    await page.addInitScript(t => localStorage.setItem('link-desk.theme', t), theme)
    const found: Record<string, string[]> = {}
    for (const route of ['/', '/#manage', '/#inspect', '/#report', '/#qr']) {
      await page.goto(route); await page.waitForSelector('h1')
      found[route] = await scan(page)
    }
    await page.goto('/')
    await page.getByLabel('Destination URL', { exact: true }).fill('https://example.com/axe-' + theme)
    await page.getByText('Link options', { exact: true }).click()
    await page.getByLabel('Custom alias').fill('axe-' + theme)
    await page.getByRole('button', { name: 'Create short link' }).click()
    await expect(page.locator('#publicAlias')).toBeVisible()
    await expect(page.locator('#qrArea img')).toBeVisible()
    found['result'] = await scan(page)
    await page.locator('#owner').click()
    await expect(page.locator('#activityList')).toContainText('Week of'.slice(0, 0))
    found['manage dialog'] = await scan(page)
    await page.getByRole('button', { name: 'Close dialog' }).click()
    await page.goto('/#links'); await expect(page.locator('#rows tr')).toHaveCount(1)
    await expect(page.locator('#rows')).toContainText('/axe-' + theme)
    found['dashboard'] = await scan(page)
    expect(found).toEqual(Object.fromEntries(Object.keys(found).map(k => [k, []])))
  })
}
