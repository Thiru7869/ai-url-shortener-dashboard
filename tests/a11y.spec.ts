import { test, expect, type Page } from '@playwright/test'

// Structural accessibility smoke checks (names, labels, headings, landmarks). Not a substitute for an axe/manual audit.
async function problems(page: Page) {
  return page.evaluate(() => {
    const out: string[] = []
    const name = (el: Element) => (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby')!)?.textContent || (el as HTMLInputElement).labels?.[0]?.textContent || el.textContent || el.getAttribute('title') || '').trim()
    const visible = (el: Element) => !!(el as HTMLElement).offsetParent || getComputedStyle(el).position === 'fixed'
    document.querySelectorAll('input:not([type=hidden]),select,textarea').forEach(el => { if (visible(el) && !name(el) && !el.getAttribute('placeholder')) out.push('unnamed field ' + el.outerHTML.slice(0, 80)) })
    document.querySelectorAll('button,a[href]').forEach(el => { if (visible(el) && !name(el)) out.push('unnamed control ' + el.outerHTML.slice(0, 80)) })
    document.querySelectorAll('img').forEach(el => { if (!el.hasAttribute('alt')) out.push('img without alt') })
    if (document.querySelectorAll('h1').length !== 1) out.push('h1 count ' + document.querySelectorAll('h1').length)
    if (!document.documentElement.lang) out.push('missing lang')
    const ids = [...document.querySelectorAll('[id]')].map(e => e.id), dup = ids.filter((id, i) => ids.indexOf(id) !== i)
    if (dup.length) out.push('duplicate ids ' + [...new Set(dup)].join(','))
    if (!document.querySelector('main')) out.push('no main landmark')
    return out
  })
}

for (const route of ['/', '/#help', '/#tools', '/#manage', '/#inspect', '/#report', '/#policy', '/#links']) {
  test('structure of ' + route, async ({ page }) => {
    await page.goto(route)
    await page.waitForSelector('h1')
    expect(await problems(page)).toEqual([])
  })
}

test('result and manage dialog stay labelled', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Destination URL' }).fill('https://example.com/a11y')
  await page.locator('#creator .primary').click()
  await expect(page.locator('#publicAlias')).toBeVisible()
  expect(await problems(page)).toEqual([])
  await page.locator('#owner').click()
  await expect(page.locator('#modal')).toHaveAttribute('aria-label', /Manage/)
})
