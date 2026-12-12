import { test, expect } from '@playwright/test'

test.use({ extraHTTPHeaders: { 'x-test-ip': '10.88.0.1' } })

async function make(request: import('@playwright/test').APIRequestContext, body: object) {
  const res = await request.post('/api', { data: body })
  expect(res.status()).toBe(201)
  return (await res.json()).key as string
}

test('recipient pages share the app look, follow the OS theme and fit small screens', async ({ page, request }) => {
  const key = await make(request, { alias: 'recipient-set', destinations: [{ url: 'https://example.com/a', label: 'Venue map' }, { url: 'https://example.org/b', label: 'Tickets' }] })
  await page.setViewportSize({ width: 320, height: 700 })
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/s/recipient-set')
    await expect(page.getByRole('heading', { name: '/recipient-set' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Venue map/ })).toBeVisible()
    const colours = await page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, text: getComputedStyle(document.body).color, font: getComputedStyle(document.body).fontFamily, overflow: document.documentElement.scrollWidth > innerWidth }))
    expect(colours.bg).toBe(scheme === 'dark' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
    expect(colours.text).toBe(scheme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')
    expect(colours.font).toMatch(/system-ui/)
    expect(colours.overflow).toBe(false)
  }
  // The states recipients meet most often.
  await request.post('/api/recipient-set/pause', { headers: { authorization: key }, data: {} })
  await page.goto('/s/recipient-set')
  await expect(page.getByRole('heading', { name: 'Link paused' })).toBeVisible()
  await page.goto('/s/does-not-exist')
  await expect(page.getByRole('heading', { name: 'Link unavailable' })).toBeVisible()
  await page.getByRole('link', { name: 'URL Shortener' }).click()
  await expect(page.locator('#creator')).toBeVisible()
})
