import { expect, test } from '@playwright/test'

test('creation shows progress and preserves the URL after a failed request', async ({page}) => {
  await page.goto('/')
  await page.getByLabel('Destination URL',{exact:true}).fill('https://example.com/retry')
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api', async route => {
    await pending
    await route.fulfill({status:503, json:{error:'Service temporarily unavailable. Try again.'}})
  }, {times:1})
  await page.getByRole('button',{name:'Create short link'}).click()
  try {
    await expect(page.getByRole('button',{name:'Creating…'})).toBeDisabled()
  } finally { release() }
  await expect(page.getByRole('alert')).toContainText('Try again')
  await expect(page.getByLabel('Destination URL',{exact:true})).toHaveValue('https://example.com/retry')
  await page.getByRole('button',{name:'Create short link'}).click()
  await expect(page.locator('.preview').getByRole('heading',{name:'Your short link is ready'})).toBeVisible()
})

test('Help and Tools fit mobile and desktop in both themes', async ({page}) => {
  await page.goto('/')
  await page.locator('header').getByRole('link',{name:'Help',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Help',exact:true})).toBeFocused()
  for (const theme of ['light','dark']) {
    if (theme === 'dark') await page.getByRole('button',{name:'Dark mode'}).click()
    for (const width of [320,390,768,1440]) {
      await page.setViewportSize({width,height:900})
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      const bar = (await page.locator('.bar').boundingBox())!
      const main = (await page.locator('main').boundingBox())!
      expect(bar.x).toBeGreaterThanOrEqual(18)
      expect(Math.abs(width - bar.x - bar.width - bar.x)).toBeLessThan(1)
      expect(main.x).toBeCloseTo(bar.x)
    }
  }
  await page.locator('header').getByRole('link',{name:'Tools',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Tools',exact:true})).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('link',{name:/QR Studio/}).click()
  await expect(page.getByLabel('QR destination URL')).toBeFocused()
})

test('URL and QR switch inline and retain the URL draft', async ({page}) => {
  await page.setViewportSize({width:360,height:740})
  await page.goto('/')
  await page.getByLabel('Destination URL',{exact:true}).fill('https://example.org/draft')
  await page.getByRole('button',{name:'QR Studio',exact:true}).click()
  await expect(page.locator('#creator')).toBeHidden()
  await page.getByLabel('QR destination URL',{exact:true}).fill('https://example.org/qr')
  await page.getByRole('button',{name:'Generate QR code'}).click()
  await expect(page.getByRole('link',{name:'Download PNG'})).toHaveAttribute('download','link.png')
  await expect(page.getByRole('link',{name:'Download SVG'})).toHaveAttribute('download','link.svg')
  await page.getByRole('button',{name:'Short link',exact:true}).click()
  await expect(page.getByLabel('Destination URL',{exact:true})).toHaveValue('https://example.org/draft')
  await expect(page).toHaveURL(/\/$/)
})

test('the editor has no Add another button; an existing collection can still be edited and enforces a confirmed-open limit', async ({page, request}) => {
  await page.goto('/')
  await expect(page.getByRole('button',{name:'Add another'})).toHaveCount(0)
  await expect(page.getByRole('textbox',{name:'Destination URL'})).toHaveCount(1)
  // Collections made through the API keep working: edit one in the UI, then open it as a visitor.
  const created = await request.post('/api',{data:{alias:'party🎉',limit:1,destinations:[{url:'https://example.com/shop',label:'Shop'},{url:'https://example.com/map',label:'Map'}]}})
  expect(created.status()).toBe(201)
  const {key} = await created.json()
  await page.goto('/#manage')
  await page.getByLabel('Short address or alias').fill('party🎉')
  await page.getByLabel('Private edit key').fill(key)
  await page.getByRole('button',{name:'Manage a link'}).click()
  await page.getByRole('button',{name:'Edit',exact:true}).click()
  await expect(page.getByRole('textbox',{name:'Destination URL'})).toHaveCount(2)
  await expect(page.getByRole('button',{name:'Add another'})).toHaveCount(0)
  await page.getByRole('button',{name:'Save changes'}).click()
  await expect(page.locator('#publicAlias')).toBeVisible()
  await expect(page.locator('.preview').getByRole('img',{name:'QR code for the destination'})).toBeVisible()
  await expect(page.locator('.preview').getByRole('link',{name:'Download SVG'})).toHaveAttribute('download','link.svg')
  const href = await page.getByLabel('Public address').inputValue()
  expect(href).toMatch(/^http:\/\/127\.0\.0\.1:5176\/party/)
  expect(href).not.toContain('/s/')
  await page.goto(href + '?via=qr')
  await page.route('https://example.com/map', route => route.fulfill({body:'Destination'}))
  await page.getByRole('button',{name:/Map/}).click()
  await expect(page).toHaveURL('https://example.com/map')
  await page.goto(href)
  await expect(page.getByText(/Limit reached/)).toBeVisible()
})

test('mobile layout, themes, product cards and temporary results', async ({page}) => {
  await page.setViewportSize({width:360,height:740})
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'Create short links and QR codes',exact:true})).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
  await expect(page.locator('.directory')).toHaveCount(0)
  await page.getByRole('button',{name:'Dark mode'}).click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByLabel('Destination URL',{exact:true}).fill('https://example.com/')
  await page.getByText('Link options',{exact:true}).click()
  await page.getByRole('button',{name:'Random'}).click()
  const alias = await page.getByLabel('Custom alias').inputValue()
  await page.getByRole('button',{name:'Create short link'}).click()
  await expect(page.getByLabel('Public address')).toHaveValue(new RegExp(alias))
  await page.getByLabel('Destination URL',{exact:true}).fill('https://example.org/second')
  await page.getByText('Link options',{exact:true}).click()
  await page.getByLabel('Custom alias').fill('second')
  await page.getByRole('button',{name:'Create short link'}).click()
  await expect(page.getByLabel('Public address')).toHaveValue(/\/second$/)
  await expect(page.locator('#latest')).not.toContainText(alias)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
  await expect(page.locator('#latest')).toBeEmpty()
  await expect(page.getByText('My links')).toHaveCount(0)
  await page.getByLabel('Destination URL',{exact:true}).fill('https://example.org/')
  await page.getByText('Link options',{exact:true}).click()
  await page.getByLabel('Custom alias').fill(alias)
  await page.getByRole('button',{name:'Create short link'}).click()
  await expect(page.getByRole('alert')).toContainText('taken')
  await page.getByRole('button',{name:'Light mode'}).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
})

test('editor and live preview fit both themes across screen sizes', async ({page}) => {
  await page.goto('/')
  await page.getByLabel('Destination URL',{exact:true}).fill('https://example.com/catalog')
  await page.getByText('Link options',{exact:true}).click()
  await page.getByLabel('Custom alias').fill('summer-collection-'.repeat(4))
  await page.getByLabel('Maximum opens').fill('30')
  await expect(page.locator('#previewLimit')).toHaveText('30')
  await expect(page.locator('#previewHost')).toHaveText('example.com')
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect(page.locator('.preview')).toHaveCSS('animation-name','none')
  for (const theme of ['light','dark']) {
    if (theme === 'dark') await page.getByRole('button',{name:'Dark mode'}).click()
    for (const width of [320, 375, 390, 768, 1280, 1440, 1920]) {
      await page.setViewportSize({width,height:900})
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      const form = await page.locator('#creator').boundingBox()
      const preview = await page.locator('.preview').boundingBox()
      if (width <= 720) expect(preview!.y).toBeGreaterThan(form!.y)
      else expect(preview!.x).toBeGreaterThanOrEqual(form!.x + form!.width - 1)
    }
  }
})

test('available tools work from the keyboard in the main workspace', async ({page}) => {
  await page.goto('/#tools')
  const available = page.getByRole('region', { name: 'Available now' })
  await expect(available.getByRole('link')).toHaveCount(2)
  await available.getByRole('link',{name:/Link Inspector/}).press('Enter')
  await expect(page.getByRole('heading',{name:'Inspect a link'})).toBeFocused()
  await expect(page.locator('#creator')).toBeAttached()
})
