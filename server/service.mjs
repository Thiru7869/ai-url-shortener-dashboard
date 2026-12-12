import { checkImage, cleanContent } from './media.mjs'
const headers = {'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}
const json = (value, status=200, extra) => Response.json(value,{status,headers:{...headers,...extra}})
const redirect = target => new Response(null,{status:303,headers:{...headers,Location:target}})
const fail = (message,status=400) => { throw Object.assign(new Error(message),{status}) }
const hash = async text => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))), n=>n.toString(16).padStart(2,'0')).join('')
const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const knownSources = ['qr','whatsapp','email','social']
const hourMs = 3_600_000
const reserved = /^(api|assets|admin|preview|report|manage|s|go|health|media)$/i
// Link-preview fetchers. They get a preview page (for links with shareable media) instead of the redirect, and are not counted as opens.
const crawler = /WhatsApp|TelegramBot|facebookexternalhit|Facebot|Twitterbot|Slackbot|LinkedInBot|Discordbot|SkypeUriPreview|Pinterest|Embedly|redditbot|vkShare|Viber|Mastodon|Signal|Googlebot|bingbot|Applebot/i
const CONS = 'bcdfghjklmnprstvz', VOW = 'aeiou'
// A pronounceable one-word alias such as "kamoru". Longer words are used when shorter ones keep colliding.
function readableAlias(length) {
 const random = crypto.getRandomValues(new Uint8Array(length))
 return Array.from(random, (n, i) => i % 2 ? VOW[n % VOW.length] : CONS[n % CONS.length]).join('')
}
function validateAlias(value) {
 const alias = typeof value === 'string' ? value.trim().normalize('NFC') : ''
 if (!alias || alias.length>80 || !/^[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d_-]+$/u.test(alias) || reserved.test(alias)) fail('Choose another alias using letters, numbers, emoji, hyphens or underscores.')
 return alias
}
function destination(raw, origin) {
 if (typeof raw !== 'string' || !/^https?:\/\//i.test(raw.trim())) fail('Enter a full web address.')
 let url
 try { url = new URL(raw) } catch { fail('Enter a full web address.') }
 const host=url.hostname.toLowerCase().replace(/\.$/,'')
 if (url.href.length>4096 || url.username || url.password || host.length>253 || !/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/.test(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host) || /\.(local|internal|localhost|test|invalid)$/.test(host) || host===new URL(origin).hostname.replace(/\.$/,'') ) fail('Choose a permitted public website address.')
 return url.href
}
function hostSuffixes(target) {
 const labels = new URL(target).hostname.toLowerCase().replace(/\.$/,'').split('.')
 return labels.map((_, index) => labels.slice(index).join('.'))
}
function state(row) {
 if (!row || row.removed) return 'Link unavailable'
 if (row.blocked) return 'Link blocked'
 if (row.paused) return 'Link paused'
 if (row.expiry && row.expiry<=Date.now()) return 'Link expired'
 if (row.cap && row.opens>=row.cap) return 'Limit reached'
 return 'Active'
}
const recipientMessages = {
 'Link unavailable': 'Check the address or ask the sender for a new link.',
 'Link blocked': 'This link has been disabled. Use the report link below if you need to tell us about it.',
 'Link paused': 'The creator has temporarily paused this link. Check with the sender for an update.',
 'Link expired': 'The time set by the creator has passed. Ask the sender for a current link.',
 'Limit reached': 'This link has used all its allowed opens. Ask the sender for another link.'
}
function record(row) {
 return {alias:row.alias,created:row.created,destinations:JSON.parse(row.destinations),expiry:row.expiry,limit:row.cap,opens:row.opens,paused:!!row.paused,fallback:row.fallback,media:row.media_kind?{kind:row.media_kind,label:row.media_label||'',description:row.media_desc||'',version:row.media_v||0}:null}
}
function html(title, body, status=200, extra) {
 return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · URL Shortener</title><style>:root{color-scheme:light dark;--page:#fff;--text:#000;--muted:#555;--line:#c4c4c4}@media(prefers-color-scheme:dark){:root{--page:#000;--text:#fff;--muted:#b3b3b3;--line:#444}}*{box-sizing:border-box}body{max-width:40rem;margin:0 auto;padding:0 20px 40px;font:16px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:var(--text);background:var(--page)}header{border-bottom:1px solid var(--line);padding:18px 0}header a{font-weight:700;text-decoration:none}h1{font-size:clamp(26px,5vw,36px);line-height:1.2;letter-spacing:-.02em;margin:40px 0 12px;overflow-wrap:anywhere}p,button{overflow-wrap:anywhere}a{color:inherit}form{margin:0 0 8px}button{display:block;width:100%;padding:12px 16px;text-align:left;border:1px solid var(--line);border-radius:3px;background:none;color:inherit;font:inherit;cursor:pointer}button:hover{border-color:var(--text)}:focus-visible{outline:2px solid var(--text);outline-offset:3px}small{display:block;color:var(--muted)}footer{margin-top:32px;color:var(--muted);font-size:14px}</style><header><a href="/">URL Shortener</a></header><main><h1>${esc(title)}</h1>${body}</main></html>`,{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http:; base-uri 'none'; frame-ancestors 'none'",...extra}})
}
export async function handle(request,db,ip='local',quotaSecret='') {
 const requestId=crypto.randomUUID().slice(0,8)
 const url=new URL(request.url), parts=url.pathname.split('/').filter(Boolean)
 let [root,encoded,action]=parts
 // A single path segment is a short link: /Docs behaves like /s/Docs.
 const bare=parts.length===1 && !reserved.test(root) && ['GET','HEAD'].includes(request.method)
 if(bare){ encoded=root; root='s' }
 const inspectJson=root==='preview' && request.method==='GET' && url.searchParams.get('format')==='json'
 const stmt=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql)
 async function quota(tag,max) {
  const hour=Math.floor(Date.now()/hourMs), bucket=await hash(quotaSecret+':'+tag+':'+hour+':'+ip)
  if(Math.random()<0.05) await stmt('DELETE FROM quotas WHERE hour < ?',hour-1).run()
  const used=await stmt('INSERT INTO quotas VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET used=used+1 WHERE used<? RETURNING used',bucket,hour,max).first()
  if(!used) fail('Hourly limit reached. Try again next hour.',429)
 }
 async function body(limit=65536) {
  if(!request.headers.get('content-type')?.startsWith('application/json')) fail('Expected JSON.',415)
  const reader=request.body?.getReader(); if(!reader) fail('Missing request body.')
  let total=0,text='';const decoder=new TextDecoder()
  while(true){const {value,done}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();fail('Request too large.',413)}text+=decoder.decode(value,{stream:true})}
  try { const parsed=JSON.parse(text+decoder.decode());if(!parsed || typeof parsed!=='object' || Array.isArray(parsed))throw Error();return parsed } catch {fail('Invalid request.')}
 }
 try {
  if (root==='health' && parts.length===1 && ['GET','HEAD'].includes(request.method)) {
   await stmt('SELECT alias FROM links LIMIT 1').first()
   const version=await Promise.resolve().then(()=>stmt('SELECT MAX(version) AS version FROM schema_migrations').first()).catch(()=>null)
   return json({ok:true,schema:version?.version??null})
  }
  if (parts.length>3 || (['s','preview'].includes(root) && parts.length!==(bare?1:2)) || (root==='go' && parts.length!==3) || (root==='media' && parts.length!==2)) fail('Unknown route.',404)
  const origin=request.headers.get('Origin')
  const site=request.headers.get('Sec-Fetch-Site')
  const sameOriginForm=root==='go' && origin==='null' && site==='same-origin'
  if (request.method==='POST' && (site==='cross-site' || (origin && origin!==url.origin && !sameOriginForm))) fail('Open the short link here before continuing.',403)
  let alias=null
  if (encoded) {
   let decoded
   try { decoded=decodeURIComponent(encoded) } catch { fail('Invalid alias encoding.') }
   try { alias=validateAlias(decoded) } catch(error) { if(bare) fail('Link unavailable.',404); throw error }
  }
  const get=()=>stmt('SELECT * FROM links WHERE alias=?',alias).first()
  async function deniedTargets(targets) {
   const hosts = [...new Set(targets.flatMap(hostSuffixes))]
   const blocked = await stmt('SELECT host FROM denied_hosts WHERE host IN (SELECT value FROM json_each(?))',JSON.stringify(hosts)).all()
   return new Set(blocked.results.map(row=>row.host))
  }
  if(root==='api' && request.method==='GET' && alias && action==='availability') { await quota('availability',120); return json({available:!(await get())}) }
  if(root==='api' && request.method==='POST' && (!alias || action==='edit')) {
   const input=await body()
   const wanted=alias || (input.alias ? validateAlias(input.alias) : null)
   const name=wanted
   const current=alias?await get():null
   if(alias && (!current || current.removed || current.owner!==await hash(request.headers.get('Authorization') || '')))fail('Incorrect alias or edit key.',403)
   if(!alias) await quota('create',30)
   if(!Array.isArray(input.destinations)||!input.destinations.length||input.destinations.length>20)fail('Add between 1 and 20 destinations.')
   const destinations=input.destinations.map(d=>{
    if (!d || typeof d!=='object' || Array.isArray(d) || (d.label!==undefined && typeof d.label!=='string')) fail('Enter a valid destination and label.')
    const target=destination(d.url,url.origin)
    const end=d.expiry??null
    if(end!==null&&!Number.isSafeInteger(end))fail('Invalid product expiry.')
    return {url:target,label:d.label?.trim().slice(0,80)||new URL(target).hostname,expiry:end}
   })
   const expiry=input.expiry??null,cap=input.limit??null,fallback=input.fallback?destination(input.fallback,url.origin):null
   const targets = destinations.map(item=>item.url)
   if (fallback) targets.push(fallback)
   if ((await deniedTargets(targets)).size) fail('A destination is blocked by this service.')
   if(expiry!==null && (!Number.isSafeInteger(expiry)||expiry<=Date.now() && expiry!==current?.expiry))fail('Choose a future expiry.')
   if(cap!==null && (!Number.isSafeInteger(cap)||cap<1||cap>1e9))fail('Choose a positive open limit.')
   if(current){
    const updated=await stmt('UPDATE links SET destinations=?,expiry=?,cap=?,fallback=?,revision=revision+1 WHERE alias=? AND removed=0 AND revision=? RETURNING *',JSON.stringify(destinations),expiry,cap,fallback,name,current.revision).first()
    if(!updated) fail('This link changed while you were editing it. Open Manage and try again.',409)
    return json({item:record(updated)})
   }
   const key=crypto.randomUUID()+crypto.randomUUID(), created=Date.now(), owner=await hash(key)
   const insert=candidate=>stmt('INSERT INTO links(alias,owner,created,destinations,expiry,cap,fallback) VALUES(?,?,?,?,?,?,?) ON CONFLICT(alias) DO NOTHING RETURNING *',candidate,owner,created,JSON.stringify(destinations),expiry,cap,fallback).first()
   let row=null
   if(wanted){
    row=await insert(wanted)
    if(!row)fail('That alias is taken. Try another name.',409)
   } else {
    // No alias given: generate a readable word, moving to longer words if the short ones are taken.
    for(let attempt=0;attempt<8 && !row;attempt++) row=await insert(readableAlias(attempt<4?6:attempt<6?8:10))
    if(!row)fail('Could not generate a free address. Please try again.',503)
   }
   return json({key,item:record(row)},201)
  }
  if(!alias) fail('Link unavailable.',404)
  const row=await get()
  if(root==='api') {
   if(action==='report' && request.method==='POST'){
    await quota('report',10)
    if(!row || row.removed)fail('Link unavailable.',404)
    const input=await body();const reason=String(input.reason||'').trim().slice(0,500)
    if(!reason)fail('Please give a reason.')
    const now=Date.now()
    const repeat=await stmt('SELECT 1 FROM reports WHERE alias=? AND reason=? AND created>?',alias,reason,now-86_400_000).first()
    if(!repeat) await stmt('INSERT INTO reports(alias,reason,created) VALUES(?,?,?)',alias,reason,now).run()
    return json({ok:true})
   }
   if(!row||row.removed||row.owner!==await hash(request.headers.get('Authorization')||''))fail('Incorrect alias or edit key.',403)
   if(request.method==='GET' && action==='manage'){
    const daily=(await stmt('SELECT day,opens FROM daily WHERE alias=? ORDER BY day DESC LIMIT 366',alias).all()).results
    return json({item:record(row),qr:row.qr,counts:JSON.parse(row.counts),daily})
   }
   if(request.method==='POST' && ['pause','resume','delete'].includes(action)){
    if(action==='delete'){
     await stmt("UPDATE links SET removed=1,owner='',destinations='[]',fallback=NULL,counts='{}' WHERE alias=?",alias).run()
     if(row.media_kind){ await stmt('DELETE FROM link_media WHERE alias=?',alias).run(); await stmt('UPDATE links SET media_kind=NULL,media_label=NULL,media_desc=NULL WHERE alias=?',alias).run() }
    }
    else await stmt('UPDATE links SET paused=? WHERE alias=?',Number(action==='pause'),alias).run()
    return json({ok:true})
   }
   if(request.method==='POST' && action==='rotate-key'){
    const key=crypto.randomUUID()+crypto.randomUUID()
    const rotated=await stmt('UPDATE links SET owner=? WHERE alias=? AND removed=0 AND owner=? RETURNING alias',await hash(key),alias,row.owner).first()
    if(!rotated)fail('This link changed. Open it again and retry.',409)
    return json({key})
   }
   if(request.method==='POST' && action==='media'){
    await quota('media',30)
    const input=await body(700_000)
    if(input.remove===true){
     await stmt('DELETE FROM link_media WHERE alias=?',alias).run()
     await stmt('UPDATE links SET media_kind=NULL,media_label=NULL,media_desc=NULL,media_v=media_v+1 WHERE alias=?',alias).run()
     return json({media:null})
    }
    const content=cleanContent(input)
    if(input.image===undefined && !(row.media_kind==='image' && content.kind==='image')) fail('Add an image to attach.')
    if(input.image!==undefined){
     const image=checkImage(input.image)
     await stmt('INSERT INTO link_media(alias,mime,width,height,bytes,data) VALUES(?,?,?,?,?,?) ON CONFLICT(alias) DO UPDATE SET mime=excluded.mime,width=excluded.width,height=excluded.height,bytes=excluded.bytes,data=excluded.data',alias,image.mime,image.width,image.height,image.bytes,image.data).run()
    }
    const updated=await stmt('UPDATE links SET media_kind=?,media_label=?,media_desc=?,media_v=media_v+1 WHERE alias=? AND removed=0 RETURNING *',content.kind,content.label,content.description,alias).first()
    return json({media:record(updated).media})
   }
   fail('Unknown action.',404)
  }
  if(root==='media'){
   if(!['GET','HEAD'].includes(request.method))fail('Method unavailable.',405)
   if(!row||row.removed||row.blocked||!row.media_kind)fail('Link unavailable.',404)
   const image=await stmt('SELECT mime,data FROM link_media WHERE alias=?',alias).first()
   if(!image)fail('Link unavailable.',404)
   const bytes=Uint8Array.from(atob(image.data),c=>c.charCodeAt(0))
   return new Response(request.method==='HEAD'?null:bytes,{headers:{...headers,'Content-Type':image.mime,'Content-Length':String(bytes.length),'Content-Disposition':'inline','Cache-Control':'public, max-age=300, s-maxage=60','Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'cross-origin','X-Robots-Tag':'noindex'}})
  }
  if(!['s','preview','go'].includes(root)) fail('Unknown route.',404)
  if(root==='go'?request.method!=='POST':!['GET','HEAD'].includes(request.method))fail('Method unavailable.',405)
  const path=encodeURIComponent(alias), current=state(row)
  const report='<footer><a href="/#report/'+path+'">Report this link</a></footer>'
  if(current!=='Active') {
   if(current==='Link expired' && row.fallback && root==='s' && !(await deniedTargets([row.fallback])).size)return redirect(row.fallback)
   if(inspectJson) return json({error:current},current==='Link unavailable'?404:410)
   return html(current,'<p>'+recipientMessages[current]+'</p>'+report,current==='Link unavailable'?404:410)
  }
  if(root==='s' && request.method==='GET' && row.media_kind && crawler.test(request.headers.get('User-Agent')||'')){
   // Link-preview fetchers get a card built from the attached media. The destination is not included and no open is counted.
   const image=await stmt('SELECT mime,width,height FROM link_media WHERE alias=?',alias).first()
   if(image){
    const title=row.media_label||'Open this link', description=row.media_desc||'Tap to open the link.'
    const image_url=url.origin+'/media/'+path+'?v='+(row.media_v||0), page=url.origin+'/'+path
    const tag=(name,value)=>'<meta property="'+name+'" content="'+esc(value)+'">'
    return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+esc(title)+'</title><meta name="robots" content="noindex">'+tag('og:type','website')+tag('og:site_name','URL Shortener')+tag('og:title',title)+tag('og:description',description)+tag('og:url',page)+tag('og:image',image_url)+tag('og:image:type',image.mime)+tag('og:image:width',image.width)+tag('og:image:height',image.height)+tag('og:image:alt',title)+'<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="'+esc(title)+'"><meta name="twitter:description" content="'+esc(description)+'"><meta name="twitter:image" content="'+esc(image_url)+'"></head><body><p>'+esc(title)+'</p></body></html>',{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Vary':'User-Agent','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'none'"}})
   }
  }
  const items=JSON.parse(row.destinations)
  const currentItems=items.map((d,i)=>({...d,i})).filter(d=>!d.expiry||d.expiry>Date.now())
  // One plain visit to a single-destination link skips the denied-host lookup: the atomic UPDATE below enforces it.
  const fast=root==='s' && request.method==='GET' && items.length===1 && row.cap===null && currentItems.length===1
  const denied=fast?new Set():await deniedTargets(currentItems.map(item=>item.url))
  const live=currentItems.filter(item=>!hostSuffixes(item.url).some(host=>denied.has(host)))
  if(currentItems.length && !live.length) return inspectJson ? json({error:'Destination blocked'},410) : html('Destination blocked','<p>This destination is unavailable.</p>'+report,410)
  if(inspectJson) return json({destinations:live.map(({label,url})=>({label,url}))})
  const requestedSource=url.searchParams.get('via')
  const source=knownSources.includes(requestedSource)?requestedSource:'direct'
  const via=source==='qr'
  const simple=root==='s' && items.length===1 && row.cap===null && live.length===1

  if(simple || root==='go'){
   const choice=simple?live[0]:live.find(d=>String(d.i)===action)
   if(!choice || (!simple && Number(url.searchParams.get('v'))!==row.revision))return html('Link changed','<p><a href="/s/'+path+'">View current destinations</a></p>',409)
   if(request.method==='HEAD')return redirect(choice.url)
   const sourcePath='$._'+source
   const countPath='$."'+await hash(choice.url)+'"'
   const now=Date.now()
   const updated=await stmt(`UPDATE links SET opens=opens+1,qr=qr+?,
    counts=json_set(counts,?,COALESCE(json_extract(counts,?),0)+1,?,COALESCE(json_extract(counts,?),0)+1)
    WHERE alias=? AND revision=? AND removed=0 AND blocked=0 AND paused=0
      AND (expiry IS NULL OR expiry>?) AND (? IS NULL OR ?>?)
      AND (cap IS NULL OR opens<cap)
      AND NOT EXISTS (SELECT 1 FROM denied_hosts WHERE host IN (SELECT value FROM json_each(?)))
    RETURNING opens`,Number(via),countPath,countPath,sourcePath,sourcePath,alias,row.revision,now,choice.expiry,choice.expiry,now,JSON.stringify(hostSuffixes(choice.url))).first()
   if(!updated){
    const reason=state(await get())
    if(reason==='Active' && fast && (await deniedTargets([choice.url])).size) return html('Destination blocked','<p>This destination is unavailable.</p>'+report,410)
    return html(reason==='Active'?'Link changed':reason,'<p>'+(recipientMessages[reason] || 'The destination changed. Return to the short link to see its current settings.')+'</p>'+report,410)
   }
   const sent=redirect(choice.url)
   if(row.media_kind)sent.headers.set('Vary','User-Agent')
   return sent
  }
  const choices=live.map(d=>`<form method="post" action="/go/${path}/${d.i}?v=${row.revision}${source==='direct'?'':'&amp;via='+source}"><button><b>${esc(d.label)}</b><small>${esc(root==='preview'?d.url:new URL(d.url).hostname)}</small></button></form>`).join('')
  return html('/'+alias,'<p>'+(live.length?'Choose a destination to continue.':'All destinations have expired.')+'</p>'+choices+report)
 } catch(error){
  const status=error.status || 500
  // Log what failed, never what was requested: no alias, key, destination or body.
  if (status>=500) console.error('[service]',JSON.stringify({id:requestId,method:request.method,route:root||'',status,error:String(error.name||'Error'),message:String(error.message||'').slice(0,200)}))
  const failure=status>=500?{requestId}:null
  const text=error.status?error.message:'Unable to complete this request.'
  if (root==='api' || root==='health' || inspectJson) return json({error:text,...failure},status,failure&&{'X-Request-Id':requestId})
  return html('Link unavailable','<p>'+esc(error.status?error.message:'The service could not open this link. Please try again.')+'</p>'+(failure?'<p><small>Reference '+requestId+'</small></p>':''),status,failure&&{'X-Request-Id':requestId})
 }
}
