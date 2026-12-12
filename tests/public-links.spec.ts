import { expect,test } from '@playwright/test'

test('independent visitors, private management, uncounted inspection, and atomic final open', async ({request,browser})=>{
  const alias='launch-event'
  const created=await request.post('/api',{data:{alias,limit:1,destinations:[{url:'https://example.org/event',label:'Tickets'}]}})
  expect(created.status()).toBe(201)
  const {key}=await created.json()
  const visitor=await browser.newContext({baseURL:'http://127.0.0.1:5176',javaScriptEnabled:false})
  try {
    const page=await visitor.newPage()
    await page.goto('/preview/'+alias)
    await expect(page.getByText('https://example.org/event')).toBeVisible()
    expect(await page.content()).not.toContain(key)
    expect((await request.get('/api/'+alias+'/manage')).status()).toBe(403)
    const clicks=await Promise.all([1,2].map(()=>request.post('/go/'+alias+'/0?v=1&via=qr',{maxRedirects:0})))
    expect(clicks.map(r=>r.status()).sort()).toEqual([303,410])
    const stats=await request.get('/api/'+alias+'/manage',{headers:{Authorization:key}})
    expect(await stats.json()).toMatchObject({item:{opens:1},qr:1,daily:[{opens:1}]})
    await page.goto('/s/'+alias)
    await expect(page.getByRole('heading',{name:'Limit reached'})).toBeVisible()
  } finally { await visitor.close() }
})

test('owner updates stable address, pauses, receives abuse reports and retires alias',async({request})=>{
  const alias='saved-poster'
  const payload={alias,destinations:[{url:'https://example.org/offer',label:'Offer'}]}
  const create=await request.post('/api',{data:payload})
  const {key}=await create.json(), headers={Authorization:key}
  const owner='/api/'+alias
  expect((await request.get('/s/'+alias,{maxRedirects:0})).headers().location).toBe(payload.destinations[0].url)
  expect((await request.post(owner+'/edit',{headers,data:{destinations:[{url:'file:///bad'}]}})).status()).toBe(400)
  expect((await request.post(owner+'/edit',{headers,data:{destinations:[{url:'https://example.org/new'}]}})).ok()).toBeTruthy()
  expect((await request.get('/s/'+alias,{maxRedirects:0})).headers().location).toBe('https://example.org/new')
  expect((await request.post(owner+'/report',{data:{reason:'Review requested'}})).ok()).toBeTruthy()
  await request.post(owner+'/pause',{headers,data:{}})
  expect((await request.get('/s/'+alias)).status()).toBe(410)
  await request.post(owner+'/resume',{headers,data:{}})
  expect((await request.get('/s/'+alias,{maxRedirects:0})).status()).toBe(303)
  await request.post(owner+'/delete',{headers,data:{}})
  expect((await request.get('/s/'+alias)).status()).toBe(404)
  expect((await request.post('/api',{data:payload})).status()).toBe(409)
})

test('saved key restores management after refresh and channel links keep the same alias',async({page,request})=>{
  const create=await request.post('/api',{data:{alias:'menu',destinations:[{url:'https://example.org/menu'}]}})
  const {key}=await create.json()
  await request.get('/s/menu?via=email',{maxRedirects:0})
  await page.goto('/#manage')
  await page.getByLabel('Short address or alias').fill('menu')
  await page.getByLabel('Private edit key').fill(key)
  await page.getByRole('button',{name:'Manage a link'}).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByText('Sharing channels',{exact:true}).click()
  await expect(page.getByRole('dialog').getByRole('listitem').filter({hasText:'Email'})).toContainText('1')
  await page.getByRole('button',{name:'Edit',exact:true}).click()
  await page.getByRole('button',{name:'Save changes'}).click()
  await expect(page.getByRole('button',{name:'Create short link'})).toBeVisible() // the edit form has been replaced
  await page.getByText('Track a sharing channel',{exact:true}).click()
  await page.locator('#channel').selectOption('whatsapp')
  await expect(page.getByLabel('Public address')).toHaveValue(/\/menu\?via=whatsapp$/)
})

test('collection item expiry and whole-link fallback',async({request})=>{
  const result=await request.post('/api',{data:{alias:'event-offer',expiry:Date.now()+1800,
    fallback:'https://example.org/waitlist',destinations:[
      {label:'Ended offer',url:'https://example.org/old',expiry:Date.now()-1000},
      {label:'Open offer',url:'https://example.org/new'}]}})
  expect(result.status()).toBe(201)
  const preview=await (await request.get('/preview/event-offer')).text()
  expect(preview).toContain('Open offer')
  expect(preview).not.toContain('Ended offer')
  await expect.poll(async()=>(await request.get('/s/event-offer',{maxRedirects:0})).headers().location).toBe('https://example.org/waitlist')
})


test('health and invalid backend requests', async ({request}) => {
  expect(await (await request.get('/health')).json()).toEqual({ok:true,schema:3})
  expect((await request.get('/api/%ZZ/availability')).status()).toBe(400)
  expect((await request.get('/s/not-found/extra')).status()).toBe(404)
  expect((await request.post('/api',{data:{destinations:[null]}})).status()).toBe(400)
  expect((await request.post('/api',{headers:{Origin:'https://example.org'},data:{destinations:[{url:'https://example.org/'}]}})).status()).toBe(403)
})
