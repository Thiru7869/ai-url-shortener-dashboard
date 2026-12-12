import './styles.css'
import { brand } from './config'
import { bindHelpHover, bindToolPreviews, card, help, toolsSection, escape as esc, icon, layout } from './ui'
import { buckets, mergeDaily, sumSince, type Day, type Period } from './analytics'
import { importRows, toCsv } from './csv'
import { exportVault, forget, forgetAll, parseVaultFile, remember, rememberEnabled, saved, setRememberEnabled } from './data/vault'
import { linkUrl, normalizeUrl, randomAlias, readableAlias, records, save, status, type LinkRecord } from './data/links'
import { bindShare, shareHtml, type Outcome } from './share'
import { buildSvg, renderQr } from './qr'
import { bindQrStudio, qrStudioHtml } from './qrstudio'
import { landing, sampleLink } from './landing'
import { initial, inspect, tone } from './preview'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const field = (id: string) => $<HTMLInputElement>(id)
const app = $('app')
document.title = brand.name
let toolMode: "url" | "qr" = "url"
let mediaFailure: { message: string; retry: () => Promise<void> } | null = null
let latest: LinkRecord | undefined
let privateKey = ''
async function api<T>(path: string, payload?: unknown, key?: string): Promise<T> {
  const headers: Record<string,string> = {}
  if (payload !== undefined) headers['Content-Type'] = 'application/json'
  if (key) headers.Authorization = key
  const result = await fetch('/api'+path,{method:payload === undefined ? 'GET' : 'POST', headers, body:payload === undefined ? undefined : JSON.stringify(payload)})
    .catch(() => { throw new Error('Could not reach the service. Check your connection and try again.') })
  const data = await result.json().catch(() => null)
  if (!result.ok || !data) throw new Error(data?.error || 'The service is temporarily unavailable. Please try again.')
  return data
}
function message(err: unknown) { return err instanceof Error ? err.message : 'Please try again.' }
function aliasPath(alias: string) { return '/' + encodeURIComponent(alias) }
function localTime(time?: number|null) {
  if (!time) return ''
  const date=new Date(time)
  return new Date(time-date.getTimezoneOffset()*60000).toISOString().slice(0,16)
}

function confirmAction(title: string, message: string, confirmLabel: string): Promise<boolean> {
  return new Promise(resolve => {
    const box = document.createElement('dialog')
    box.className = 'confirm'
    box.setAttribute('role', 'alertdialog')
    box.setAttribute('aria-labelledby', 'confirmTitle')
    box.setAttribute('aria-describedby', 'confirmText')
    box.innerHTML = `<form method="dialog"><h2 id="confirmTitle">${esc(title)}</h2><p id="confirmText">${esc(message)}</p><div class="actions"><button value="cancel" autofocus>Cancel</button><button value="ok" class="danger">${esc(confirmLabel)}</button></div></form>`
    box.onclose = () => { const ok = box.returnValue === 'ok'; box.remove(); resolve(ok) }
    document.body.append(box)
    box.showModal()
  })
}

let toastTimer: ReturnType<typeof setTimeout>
function toast(message: string) {
  $('toast').textContent = message
  $('toast').classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2800)
}
function showTheme() {
  const dark = document.documentElement.dataset.theme === 'dark'
  document.querySelector('#theme .theme-label')?.replaceChildren(dark ? 'Light mode' : 'Dark mode')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#ffffff')
}
// Follow the operating system's colour scheme until the visitor picks one with the toggle.
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', event => {
  let chosen: string | null = null
  try { chosen = localStorage.getItem('link-desk.theme') } catch { /* Treat as no choice. */ }
  if (chosen) return
  document.documentElement.dataset.theme = event.matches ? 'dark' : 'light'
  showTheme()
})
let navHref = '#/'
function setCurrentNav() {
  app.querySelectorAll<HTMLAnchorElement>('header nav a').forEach(link => {
    if (link.getAttribute('href') === navHref) link.setAttribute('aria-current', navHref === '#links' || navHref === '#/' ? 'page' : 'location')
    else link.removeAttribute('aria-current')
  })
}
function mount(body: string) {
  app.innerHTML = layout(body)
  setCurrentNav()
  app.querySelectorAll<HTMLAnchorElement>('header a[href="#/"]').forEach(link => {
    link.onclick = event => {
      if (location.hash !== '#/' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      route()
    }
  })
  $('theme').onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('link-desk.theme', next) } catch { /* Keep the preference for this visit. */ }
    showTheme()
  }
  showTheme()
  document.querySelector<HTMLButtonElement>('.close')!.onclick = () => $<HTMLDialogElement>('modal').close()
}
function dialog(content: string, wide = false) {
  $('dialogBody').innerHTML = content
  const modal = $<HTMLDialogElement>('modal')
  modal.classList.toggle('wide', wide)
  modal.setAttribute('aria-label', $('dialogBody').querySelector('h2')?.textContent || 'Link details')
  modal.showModal()
}
function destinationRow(url = '', label = '', expiry?: number|null) {
  const row = document.createElement('div')
  row.className = 'destination'
  row.innerHTML = `<div class="input-icon"><input aria-label="Destination URL" type="url" required placeholder="Paste any link" value="${esc(url)}">${icon('link')}<button type="button" class="remove" aria-label="Remove destination">${icon('cross')}</button></div><input class="item-label" aria-label="Product label" maxlength="80" placeholder="Product or link name" value="${esc(label)}"><div class="product-options"><label>Item expiry <input type="datetime-local" class="item-expiry" value="${localTime(expiry)}"></label><button class="move" type="button">Move up</button></div>`
  row.querySelector('button')!.onclick = () => { row.remove(); updatePreview() }
  row.querySelector<HTMLButtonElement>('.move')!.onclick = () => {
    if(row.previousElementSibling) row.parentElement!.insertBefore(row,row.previousElementSibling)
    updatePreview()
  }
  $('destinations').append(row)
}
function safeUrl(value: string) { try { return normalizeUrl(value) } catch { return '' } }
function updatePreview() {
  const rows = [...document.querySelectorAll<HTMLElement>('.destination')]
  rows.forEach((row,i) => { row.querySelector('input')!.id = i === 0 ? 'firstUrl' : 'url'+i })
  $('destinations').classList.toggle('collection', rows.length > 1)
  const hasDraft = rows.some(row => row.querySelector('input')!.value.trim()) || !!field('alias').value.trim()
  $('samplePreview').hidden = hasDraft
  $('livePreview').hidden = !hasDraft
  $('previewAlias').textContent = field('alias').value.trim() || 'your-link'
  const hosts = rows.map(row => {
    try { return new URL(normalizeUrl(row.querySelector('input')!.value)).hostname }
    catch { return 'Awaiting URL' }
  })
  $('destinationCaption').textContent = rows.length === 1 ? 'Destination' : 'Destinations'
  const previewHost = $('previewHost')
  const currentHosts = Array.from(previewHost.children, node => node.textContent)
  if (hosts.length !== currentHosts.length || hosts.some((host,i) => host !== currentHosts[i])) {
    previewHost.replaceChildren(...hosts.map(host => {
      const line = document.createElement('div')
      line.textContent = host
      return line
    }))
  }
  const seen = new Set<string>(), notes: string[] = []
  for (const row of rows) {
    const info = inspect(safeUrl(row.querySelector('input')!.value), location.host)
    if (!info) continue
    for (const check of info.checks) if (check.level === 'warn' && !seen.has(check.text)) { seen.add(check.text); notes.push(`<li class="warn">${icon('warn')}<span>${esc(check.text)}</span></li>`) }
  }
  const valid = rows.some(row => inspect(safeUrl(row.querySelector('input')!.value)))
  $('previewChecks').innerHTML = !valid ? '' : notes.length ? notes.join('') : `<li class="ok">${icon('check')}<span>Looks fine: encrypted, named website</span></li>`
  const expiry = field('expiry').value
  $('previewRules').textContent = expiry ? new Date(expiry).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}) : 'Never'
  $('previewLimit').textContent = field('limit').value || 'Unlimited'
}
function bindLanding() {
  const samples = app.querySelectorAll<HTMLImageElement>('#sampleQr, #demoQr')
  void buildSvg(sampleLink, { fg: '#143565', bg: '#ffffff', ec: 'M', dots: 'square', margin: 4 })
    .then(svg => samples.forEach(image => { image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) }))
    .catch(() => samples.forEach(image => image.remove()))
  const go = document.getElementById('toEditor')
  if (go) go.onclick = event => {
    event.preventDefault()
    if (location.hash !== '#/') history.pushState(null, '', '#/')
    route()
    field('firstUrl').focus({ preventScroll: true })
  }
}
function selectTool(mode: 'url' | 'qr') {
  toolMode = mode
  const title = $('workspaceTitle')
  const editing = title.hasAttribute('data-editing')
  title.textContent = mode === 'qr' ? 'Create a QR code' : editing ? 'Edit your link' : 'Create short links and QR codes'
  $('workspaceSubtitle').textContent = mode === 'qr' ? 'Make a QR code for a link, Wi-Fi network, text, or a contact card.' : editing ? 'Changes apply to the same short address.' : 'Paste a URL, then copy your short link or download its QR code. No account needed.'
  $('urlToolPanel').hidden = mode !== 'url'
  $('qrToolPanel').hidden = mode !== 'qr'
  $('urlToolButton').setAttribute('aria-pressed', String(mode === 'url'))
  $('qrToolButton').setAttribute('aria-pressed', String(mode === 'qr'))
}
function createPage(edit?: LinkRecord) {
  mount(`<section class="intro product-intro">
    <h1 id="workspaceTitle" ${edit ? 'data-editing' : ''}>${edit ? 'Edit your link' : 'Create short links and QR codes'}</h1>
    <p id="workspaceSubtitle">${edit ? 'Changes apply to the same short address.' : 'Paste a URL, then copy your short link or download its QR code. No account needed.'}</p>
    ${edit ? '' : `<a class="tools-jump" href="#tools">Explore tools ${icon('arrow')}</a>`}
  </section>
  <div class="tool-switch" role="group" aria-label="Link tool">
    <button id="urlToolButton" type="button" aria-pressed="${toolMode === 'url'}" aria-controls="urlToolPanel">Short link</button>
    <button id="qrToolButton" type="button" aria-pressed="${toolMode === 'qr'}" aria-controls="qrToolPanel">QR Studio</button>
  </div>
  <div id="urlToolPanel" ${toolMode === 'qr' ? 'hidden' : ''}><div class="workspace link-workspace">
    <form id="creator" class="panel"><div class="form-inner">
      <div class="label-row"><label for="firstUrl">Destination URL</label></div>
      <div id="destinations"></div>
      <p id="error" class="error" role="alert"></p><span id="createStatus" class="sr-only" role="status"></span>
      <details id="linkOptions" class="link-options" ${edit ? 'open' : ''}>
        <summary>${icon('sliders')} <b>Link options</b>${icon('chevron')}</summary>
        <div class="link-options-fields">
        <div class="label-row alias-label"><label for="alias">Custom alias</label><small>Optional</small></div>
        <div class="alias-box"><span>/</span><input id="alias" maxlength="80" placeholder="summer-sale" ${edit ? 'readonly' : ''}><button id="random" type="button" ${edit ? 'hidden' : ''}>${icon('shuffle')} Random</button></div>
        <p id="availability" class="availability" role="status"></p>
        <p class="hint">Letters, numbers, emoji, hyphens and underscores. Leave blank for a generated alias.</p>
        ${shareHtml}
        <div class="rules"><label>Maximum opens<input id="limit" type="number" min="1" max="1000000000" step="1" placeholder="Unlimited"></label></div>
        <details class="link-rule" ${edit?.expiry ? 'open' : ''}><summary>Expires at (local time) ${icon('chevron')}</summary><input aria-label="Expires at (local time)" id="expiry" type="datetime-local"></details>
        <details class="link-rule" ${edit?.fallback ? 'open' : ''}><summary>When expired, redirect to (optional) ${icon('chevron')}</summary><input aria-label="When expired, redirect to (optional)" id="fallback" type="url" placeholder="https://example.com/waitlist"></details>
        </div>
      </details>
      <button class="primary" type="submit">${edit ? 'Save changes' : 'Create short link'} ${icon('arrow')}</button>
    </div></form>${card}
  </div></div>
  <div id="qrToolPanel" class="workspace qr-workspace" ${toolMode === 'url' ? 'hidden' : ''}>${qrStudioHtml}</div>
  ${edit ? '' : landing}`)
  const main = app.querySelector('main')!
  main.insertAdjacentHTML('beforeend', `${toolsSection}<section id="utilitySlot" class="home-section" hidden></section><div class="support-layout">${help}${policySection}</div>`)
  bindToolPreviews(main)
  bindHelpHover(main)
  selectTool(toolMode)
  $('urlToolButton').onclick = () => selectTool('url')
  $('qrToolButton').onclick = () => selectTool('qr')
  const prefillQr = bindQrStudio()
  bindLanding()
  for (const d of edit?.destinations ?? [{url:'', label:''}]) destinationRow(d.url, d.label, d.expiry)
  document.querySelector('input[type=url]')!.id = 'firstUrl'
  field('alias').value = edit?.alias ?? ''
  field('fallback').value = edit?.fallback ?? ''
  let aliasTimer: ReturnType<typeof setTimeout>
  function checkAlias() {
    clearTimeout(aliasTimer)
    $('availability').textContent = ''
    const input=field('alias'), name=input.value.trim()
    if (!name || edit) return
    aliasTimer=setTimeout(async()=>{
      try {
        const result=await api<{available:boolean}>(aliasPath(name)+'/availability')
        if(input.isConnected && input.value.trim()===name) $('availability').textContent=result.available?'Available':'Taken. Try '+name+'-'+randomAlias().slice(0,3)
      } catch(err) {if(input.isConnected && input.value.trim()===name) $('availability').textContent=message(err)}
    },300)
  }
  field('alias').oninput = checkAlias
  if (edit?.expiry) {
    const d = new Date(edit.expiry)
    field('expiry').value = new Date(+d - d.getTimezoneOffset()*60000).toISOString().slice(0,16)
  }
  field('limit').value = String(edit?.limit ?? '')
  $('creator').addEventListener('invalid', event => {
    const control = event.target
    if (control instanceof HTMLElement) {
      for (let details = control.closest('details'); details; details = details.parentElement?.closest('details') ?? null) details.open = true
    }
  }, true)
  $('random').onclick = () => { field('alias').value = readableAlias(6); updatePreview(); checkAlias() }
  const error = $('error')
  const createStatus = $('createStatus')
  const share = bindShare({
    edit: edit ? { alias: edit.alias, media: edit.media } : undefined,
    shortUrl: () => location.origin + '/' + encodeURIComponent(field('alias').value.trim() || 'your-link'),
    onChange: () => { error.textContent = ''; updatePreview() }
  })
  // Attaches, replaces or removes the link's shared content. A failure keeps the link and offers a retry from the result panel.
  async function applyMedia(outcome: Outcome, alias: string, key: string) {
    mediaFailure = null
    if (outcome.action === 'none' || outcome.action === 'keep') return
    const path = aliasPath(alias) + '/media'
    const run = async () => {
      if (outcome.action === 'remove') { await api(path, { remove: true }, key); latest = { ...latest!, media: null }; return }
      const payload = { ...outcome.payload }
      if (outcome.qr) payload.image = await share.qrImage(linkUrl(alias) + '?via=qr', payload.label)
      const result = await api<{ media: LinkRecord['media'] }>(path, payload, key)
      latest = { ...latest!, media: result.media }
    }
    try { await run() } catch (err) { mediaFailure = { message: message(err), retry: run } }
  }
  $('creator').oninput = () => { error.textContent = ''; updatePreview() }
  $('creator').onsubmit = async event => {
    event.preventDefault()
    const submit = document.querySelector<HTMLButtonElement>("#creator .primary")!
    if (submit.disabled) return
    submit.disabled = true
    const previousLabel = submit.innerHTML
    submit.textContent = edit ? "Saving…" : "Creating…"
    createStatus.textContent = submit.textContent
    error.textContent = ""
    try {
      const typed = field('alias').value.trim().normalize('NFC'), alias = typed || edit?.alias || ''
      if (typed && !/^[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d_-]+$/u.test(alias)) throw new Error('Use letters, numbers, hyphens, underscores, or emoji for the alias.')
      const outcome = await share.collect()
      const destinations = [...document.querySelectorAll<HTMLElement>('.destination')].map(row => {
        const url = normalizeUrl(row.querySelector('input')!.value.trim())
        const end = row.querySelector<HTMLInputElement>('.item-expiry')!.value
        return {url, expiry:end?new Date(end).getTime():null, label: row.querySelector<HTMLInputElement>('.item-label')!.value.trim() || new URL(url).hostname}
      })
      const expiry = field('expiry').value ? new Date(field('expiry').value).getTime() : null
      if (expiry && expiry <= Date.now() && expiry !== edit?.expiry) throw new Error('Choose an expiry in the future.')
      const item: LinkRecord = {alias, destinations, created:edit?.created ?? Date.now(), opens:edit?.opens ?? 0, paused:edit?.paused ?? false, expiry, limit:Number(field('limit').value) || null}
      item.fallback = field('fallback').value.trim() || null
      const response = await api<{item:LinkRecord,key?:string}>(edit?aliasPath(alias)+'/edit':'',item,edit?privateKey:undefined)
      latest=response.item
      if(response.key) privateKey=response.key
      await applyMedia(outcome, response.item.alias, privateKey)
      createPage()
      $('publicAlias').focus({ preventScroll: true })
    } catch (err) {
      error.textContent = message(err)
      if (/alias is taken/i.test(error.textContent)) {
        $<HTMLDetailsElement>('linkOptions').open = true
        field('alias').focus()
        field('alias').select()
      }
    } finally {
      submit.disabled = false
      submit.innerHTML = previousLabel
      createStatus.textContent = ''
    }
  }
  updatePreview()
  if (latest) {
    resultPanel(latest, prefillQr)
  }
}

function resultPanel(item: LinkRecord, prefillQr: (value: string) => void) {
  let url=linkUrl(item.alias)
  $('draftPreview').hidden = true
  const when = (time: number) => new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const cards = item.destinations.map(destination => {
    const info = inspect(destination.url, location.host)
    const host = info?.host ?? new URL(destination.url).hostname
    return `<li class="dest-card"><span class="tile tone-${tone(host)}" aria-hidden="true">${esc(initial(host))}</span><div class="dest-body"><b>${esc(destination.label)}</b><span class="dest-url" title="${esc(destination.url)}">${esc(info?.display ?? host)}</span><ul class="chip-list">${(info?.checks ?? []).map(check => `<li class="${check.level}">${icon(check.level === 'ok' ? 'check' : 'warn')}<span>${esc(check.text)}</span></li>`).join('')}</ul></div></li>`
  }).join('')
  const media = item.media
  const mediaUrl = media ? location.origin + '/media/' + encodeURIComponent(item.alias) + '?v=' + media.version : ''
  const plainUrl = linkUrl(item.alias)
  const local = /^(localhost|127\.|\[::1\]|10\.|192\.168\.)/.test(location.hostname)
  const withImage = media && (media.kind === 'image' || media.kind === 'qr')
  const richHtml = media ? (withImage ? `<a href="${esc(plainUrl)}"><img src="${esc(mediaUrl)}" alt="${esc(media.label || 'Open this link')}" width="480"></a>` : `<a href="${esc(plainUrl)}">${esc(media.label)}</a>`) : ''
  const kit = media ? `<section class="share-kit" aria-labelledby="kitTitle"><h3 id="kitTitle">Share this link</h3><div class="unfurl"><img src="${esc(mediaUrl)}" alt="Image shown with the link" width="600" height="315"><div class="unfurl-text"><b>${esc(media.label || 'Open this link')}</b><span>${esc(media.description || 'Tap to open the link.')}</span><code>${esc(plainUrl.replace(/^https?:\/\//, ''))}</code></div></div><div class="actions"><button id="copyRich" type="button">Copy as hyperlink</button><button id="copyHtml" type="button">Copy HTML</button><a id="dlMedia" download="${esc(item.alias)}" href="${esc(mediaUrl)}">Download image</a></div>${local ? '<p class="hint note">This address is only reachable from this computer or network. Other people and chat apps can load the preview once the site is online over HTTPS.</p>' : ''}<details class="where"><summary>Where will this be clickable?</summary><ul><li><b>Chat and social apps</b> (WhatsApp, Telegram, Messenger, Slack, Discord, iMessage, X, Facebook, LinkedIn): paste the short link. The app shows a preview card with this content, and tapping the card opens the link. The short address stays visible, and the image is not a separate link.</li><li><b>Email and documents</b> (Gmail, Outlook, Docs, Word): choose Copy as hyperlink and paste. The image or text itself becomes clickable. Some mail apps hide remote images until the reader allows them.</li><li><b>Not possible:</b> a photo or file sent as an attachment cannot carry a hidden link in any of these apps.</li><li><b>Good to know:</b> apps cache previews, so changing the image later may not update old messages. Preview cards need a public HTTPS address.</li></ul></details></section>` : mediaFailure ? `<section class="share-kit" aria-labelledby="kitTitle"><h3 id="kitTitle">Shared content</h3><p class="error" role="alert">The link was created, but the shared content could not be attached: ${esc(mediaFailure.message)}</p><button type="button" id="retryMedia">Try again</button></section>` : ''
  const first = item.destinations[0]!, firstHost = new URL(first.url).hostname.replace(/^www\./, '')
  $('latest').innerHTML = `<section class="result-box" aria-labelledby="resultTitle"><p class="live-badge">${icon('check')} Live now</p><h2 id="resultTitle">Your short link is ready</h2><div class="copy-row"><a id="publicAlias" class="public-alias" href="${esc(url)}" target="_blank" rel="noopener">${esc(item.alias)}</a><button type="button" class="primary" id="copy">Copy linked name</button></div><p class="hint">Paste into email or documents to share the name as a clickable link.</p><section class="qr-section" aria-labelledby="qrTitle"><h3 id="qrTitle">QR code</h3><div id="qrArea" aria-live="polite"></div><button type="button" id="customQr" class="text-button">${icon('sliders')} Customise QR</button></section><div class="actions btn-group"><button id="share">Share</button><a href="/preview${aliasPath(item.alias)}" target="_blank" rel="noopener">Preview</a><button id="owner">Manage link</button></div><details id="addressDetails" class="result-details"><summary>Link details and full address</summary><label for="publicUrl">Public address</label><input id="publicUrl" readonly value="${esc(url)}"><dl class="facts"><div><dt>Alias</dt><dd class="mono">/${esc(item.alias)}</dd></div><div><dt>Created</dt><dd>${esc(when(item.created))}</dd></div><div><dt>Expires</dt><dd>${item.expiry ? esc(when(item.expiry)) : 'Never'}</dd></div><div><dt>Opens left</dt><dd>${item.limit ? Math.max(0, item.limit - item.opens) + ' of ' + item.limit : 'Unlimited'}</dd></div></dl><section class="result-destination"><h3>${item.destinations.length === 1 ? 'Destination' : 'Destinations'}</h3><ul class="dest-cards">${cards}</ul></section>${media || mediaFailure ? '' : `<section class="share-preview" aria-labelledby="sharedPreviewTitle"><h3 id="sharedPreviewTitle">Shared preview</h3><div class="share-card"><span class="tile tone-${tone(firstHost)}" aria-hidden="true">${esc(initial(firstHost))}</span><div><b>${esc(first.label)}</b><small>${esc(firstHost)}</small><code>${esc(item.alias)}</code></div></div></section>`}</details>${media || mediaFailure ? kit : ''}<details class="campaign"><summary>Track a sharing channel</summary><label>Channel <select id="channel"><option value="">Standard link</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="social">Social post</option></select></label><p>Copy the tagged address to see its opens in Manage.</p></details><label class="remember"><input type="checkbox" id="remember"> Remember this link on this device</label><p class="hint">Remembered links appear in the <a href="#links">dashboard</a>; the edit key is kept in this browser only.</p><details class="key-details"><summary>Save private edit key</summary><p>This key lets you manage the link without an account. Save it before refreshing and keep it private.</p><input aria-label="Private edit key" readonly value="${esc(privateKey)}"><button id="saveKey">Download edit key</button></details></section>`
  if (media) {
    const lighter = (text: string) => navigator.clipboard.writeText(text)
    $('copyRich').onclick = async () => {
      try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([richHtml], { type: 'text/html' }), 'text/plain': new Blob([plainUrl], { type: 'text/plain' }) })]); toast('Copied. Paste it into an email or document.') }
      catch { toast('Copy as hyperlink is not available here. Use Copy HTML.') }
    }
    $('copyHtml').onclick = async () => { try { await lighter(richHtml); toast('HTML copied') } catch { toast('Copy failed') } }
  } else if (mediaFailure) {
    $('retryMedia').onclick = async () => { try { await mediaFailure!.retry(); mediaFailure = null; createPage() } catch (err) { toast(message(err)) } }
  }
  $('customQr').onclick = () => { prefillQr(linkUrl(item.alias) + '?via=qr'); if (location.hash === '#qr') route(); else location.hash = '#qr' }
  const channel = $('channel') as HTMLSelectElement
  channel.onchange = () => {
    url = linkUrl(item.alias) + (channel.value ? '?via=' + channel.value : '')
    field('publicUrl').value = url
    $<HTMLAnchorElement>('publicAlias').href = url
    $('copy').textContent = 'Copy linked name'
  }
  const copy = async () => {
    const address = url
    try {
      const hyperlink = `<a href="${esc(address)}">${esc(item.alias)}</a>`
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([hyperlink], { type: 'text/html' }),
        'text/plain': new Blob([address], { type: 'text/plain' })
      })])
      $('copy').textContent = 'Copied'
      toast('Linked name copied')
    } catch {
      try { await navigator.clipboard.writeText(address); toast('Full address copied') }
      catch {
        $<HTMLDetailsElement>('addressDetails').open = true
        field('publicUrl').focus()
        field('publicUrl').select()
        toast('Copy the selected address')
      }
    }
  }
  $('copy').onclick=copy
  $('share').onclick=async()=>{if(!navigator.share){await copy();return}try{await navigator.share({title:item.alias,url})}catch(err){if(!(err instanceof Error && err.name==='AbortError'))await copy()}}
  $('saveKey').onclick=()=>{
    const blob=new Blob(['Manage at '+location.origin+'/#manage\nAlias: '+item.alias+'\nPrivate edit key: '+privateKey],{type:'text/plain'})
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='short-link-edit-key.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }
  const rememberBox = $<HTMLInputElement>('remember')
  rememberBox.checked = rememberEnabled()
  if (rememberBox.checked && privateKey) remember(item.alias, privateKey)
  rememberBox.onchange = () => {
    setRememberEnabled(rememberBox.checked)
    if (rememberBox.checked && privateKey) { remember(item.alias, privateKey); toast('Saved on this device. See Dashboard.') }
    else { forget(item.alias); toast('Removed from this device') }
  }
  const qrArea = $('qrArea')
  const qrTarget = linkUrl(item.alias) + '?via=qr'
  void renderQr(qrTarget, qrArea).catch(() => {
    qrArea.textContent = 'Could not generate the QR code. You can still share the short address.'
  })
  $('owner').onclick=()=>manage(item.alias,privateKey).catch(err=>toast(message(err)))
}

async function manage(alias:string,key:string) {
  const path=aliasPath(alias)
  const data=await api<{item:LinkRecord,qr:number,daily:{day:string,opens:number}[],counts:Record<string,number>}>(path+'/manage',undefined,key)
  const item=data.item
  const metrics=await Promise.all(item.destinations.map(async d=>{
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(d.url))
    const id=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
    return `<li>${esc(d.label)} <b>${data.counts[id]||0}</b></li>`
  }))
  privateKey=key;latest=item
  dialog(`<h2>Manage /${esc(alias)}</h2><p class="meta">${status(item)} · Created ${new Date(item.created).toLocaleDateString()}</p><div class="actions main-actions"><button id="copyLink" type="button">Copy link</button><button id="edit" type="button">Edit</button><button id="pause" type="button">${item.paused?'Resume':'Pause'}</button></div><div class="metrics"><span><b>${item.opens}</b> Total opens</span><span><b>${data.qr}</b> QR-tagged opens</span></div><section class="analytics" aria-labelledby="activityTitle"><h3 id="activityTitle">Activity (UTC)</h3>${summaryHtml(data.daily)}<div class="period" role="group" aria-label="Activity period"><button type="button" data-period="day" aria-pressed="true">Daily</button><button type="button" data-period="week" aria-pressed="false">Weekly</button><button type="button" data-period="month" aria-pressed="false">Monthly</button></div><div id="activityList" aria-live="polite"></div></section><details><summary>Destination activity</summary><ul class="metric-list">${metrics.join('')}</ul></details><details><summary>Sharing channels</summary><ul class="metric-list">${[["direct","Standard link"],["email","Email"],["whatsapp","WhatsApp"],["social","Social post"],["qr","QR-tagged address"]].map(([id,name])=>'<li>'+name+' <b>'+(data.counts['_'+id]||0)+'</b></li>').join('')}</ul></details><details><summary>Edit key</summary><p>Replace the key if it may have been shared or lost. The old key stops working immediately.</p><button id="rotate" type="button">Replace edit key</button><div id="rotated" aria-live="polite"></div></details><div class="danger-zone"><button id="delete" type="button" class="danger">Retire link</button></div>`, true)
  $('copyLink').onclick=async()=>{try{await navigator.clipboard.writeText(linkUrl(alias));toast('Link copied')}catch{toast('Copy failed. Select the address on the create page.')}}
  const drawActivity=(period:Period)=>{$('activityList').innerHTML=activityHtml(data.daily,period)}
  drawActivity('day')
  document.querySelectorAll<HTMLButtonElement>('.period button').forEach(button=>button.onclick=()=>{
    document.querySelectorAll<HTMLButtonElement>('.period button').forEach(other=>other.setAttribute('aria-pressed',String(other===button)))
    drawActivity(button.dataset.period as Period)
  })
  $('rotate').onclick=async()=>{
    if(!(await confirmAction('Replace the edit key?','The current key stops working. Save the new key before you close this window.','Replace key')))return
    try{
      const result=await api<{key:string}>(path+'/rotate-key',{},key)
      if(saved().some(entry=>entry.alias===alias))remember(alias,result.key)
      if(privateKey===key)privateKey=result.key
      key=result.key
      $('rotated').innerHTML=`<label>New edit key<input id="newKey" readonly value="${esc(result.key)}"></label><button id="saveNewKey" type="button">Download key</button>`
      $('saveNewKey').onclick=()=>download('short-link-edit-key.txt','Manage at '+location.origin+'/#links\nAlias: '+alias+'\nPrivate edit key: '+result.key+'\n','text/plain')
      field('newKey').select()
      toast('Edit key replaced')
    }catch(err){toast(message(err))}
  }
  $('edit').onclick=()=>{
    history.replaceState(null, '', '#/')
    navHref = '#/'
    toolMode = 'url'
    createPage(item)
    arrive(brand.name)
  }
  async function change(action:string){
    try{
      await api(path+'/'+action,{},key)
      if(action==='delete'){forget(alias);if(document.getElementById('linksTable')){$<HTMLDialogElement>('modal').close();toast('Link retired');return}latest=undefined;privateKey='';createPage();toast('Link retired');return}
      $<HTMLDialogElement>('modal').close()
      await manage(alias,key)
    }catch(err){toast(message(err))}
  }
  $('pause').onclick=()=>change(item.paused?'resume':'pause')
  $('delete').onclick=async()=>{if(await confirmAction('Retire /'+alias+'?','The short address stops working and stays reserved, so no one can reuse it. This cannot be undone.','Retire link'))void change('delete')}
}


function summaryHtml(daily: Day[]) {
  return `<div class="metrics"><span><b>${sumSince(daily,1)}</b> Today</span><span><b>${sumSince(daily,7)}</b> Last 7 days</span><span><b>${sumSince(daily,30)}</b> Last 30 days</span></div>`
}
function activityHtml(daily: Day[], period: Period) {
  const rows = buckets(daily, period)
  if (!rows.length) return '<p>No opens yet.</p>'
  const max = Math.max(...rows.map(row => row.opens), 1)
  return `<table class="activity"><caption class="sr-only">Opens per ${period}</caption><thead><tr><th scope="col">${period === 'day' ? 'Day' : period === 'week' ? 'Week' : 'Month'}</th><th scope="col">Opens</th></tr></thead><tbody>${rows.map(row => `<tr><th scope="row">${esc(row.label)}</th><td><meter min="0" max="${max}" value="${row.opens}" aria-label="${esc(row.label)}: ${row.opens} opens"></meter> ${row.opens}</td></tr>`).join('')}</tbody></table>`
}
function download(name: string, text: string, type = 'text/csv') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }))
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

type Row = { alias: string; key: string; data?: { item: LinkRecord; qr: number; daily: Day[] }; error?: string }
async function dashboard() {
  mount(`<section class="intro"><h1>Dashboard</h1><p>Links saved in this browser, with their edit keys.</p></section>
<section class="dash" aria-label="Link dashboard">
<div id="totals" class="metrics" aria-live="polite"></div>
<div class="period" role="group" aria-label="Activity period"><button type="button" data-period="day" aria-pressed="true">Daily</button><button type="button" data-period="week" aria-pressed="false">Weekly</button><button type="button" data-period="month" aria-pressed="false">Monthly</button></div>
<div id="totalsActivity" aria-live="polite"></div>
<div class="actions bulk" role="group" aria-label="Bulk actions"><button id="bulkPause" type="button">Pause selected</button><button id="bulkResume" type="button">Resume selected</button><button id="bulkRetire" type="button">Retire selected</button><button id="bulkForget" type="button">Forget selected</button><button id="exportCsv" type="button">Export CSV</button></div>
<p id="bulkStatus" role="status"></p>
<div class="table-wrap"><table id="linksTable"><caption class="sr-only">Remembered short links</caption><thead><tr><th scope="col"><input type="checkbox" id="selectAll" aria-label="Select all links"></th><th scope="col">Link</th><th scope="col">Status</th><th scope="col">Opens</th><th scope="col" class="secondary">Last 7 days</th><th scope="col" class="secondary">Created</th><th scope="col" class="secondary">Expires</th><th scope="col"><span class="sr-only">Manage</span></th></tr></thead><tbody id="rows"></tbody></table></div>
<p id="emptyDash" hidden>No saved links. <a href="#/">Create a link</a> or add an existing one below.</p>
</section>
<section class="panel dash-forms"><h2>Add an existing link</h2>
<form id="addExisting" class="utility"><label>Alias<input id="addAlias" required></label><label>Private edit key<input id="addKey" type="password" autocomplete="off" required></label><button class="primary" type="submit">Add to Dashboard</button><p id="addStatus" role="status"></p></form>
<h2>Create links from CSV</h2>
<form id="bulkCreate" class="utility"><p class="hint">Columns: url, alias (optional), label (optional). A header row is optional. Up to 30 links per hour per network address.</p><label>CSV file<input id="csvFile" type="file" accept=".csv,text/csv"></label><label>Or paste rows<textarea id="csvText" rows="5" placeholder="url,alias,label"></textarea></label><button class="primary" type="submit">Create links</button><p id="bulkResult" role="status"></p><div class="table-wrap" id="bulkTable"></div></form>
<h2>Device links</h2>
<p class="hint">Move saved links to another browser. The file contains edit keys, so keep it private.</p>
<div class="actions"><button id="exportVault" type="button">Export links</button><label class="file-button">Import links<input id="importVault" type="file" accept=".json,application/json"></label></div>
<p id="vaultStatus" role="status"></p>
<h2>Forget everything</h2><p class="hint">Removes all remembered edit keys from this browser. The links themselves are not changed.</p><button id="forgetAll" type="button">Forget all links</button></section>`)
  let rows: Row[] = []
  let period: Period = 'day'
  const modal = $<HTMLDialogElement>('modal')
  const selected = () => [...document.querySelectorAll<HTMLInputElement>('.pick:checked')].map(box => rows.find(row => row.alias === box.value)!).filter(Boolean)
  function totals() {
    const live = rows.filter(row => row.data)
    const daily = mergeDaily(live.map(row => row.data!.daily))
    $('totals').innerHTML = `<span><b>${live.length}</b> Links</span><span><b>${live.reduce((n, row) => n + row.data!.item.opens, 0)}</b> Total opens</span><span><b>${sumSince(daily, 7)}</b> Last 7 days</span><span><b>${sumSince(daily, 30)}</b> Last 30 days</span>`
    $('totalsActivity').innerHTML = activityHtml(daily, period)
  }
  function draw() {
    $('emptyDash').hidden = rows.length > 0
    const keep = new Set([...document.querySelectorAll<HTMLInputElement>('.pick:checked')].map(box => box.value))
    $('rows').innerHTML = rows.map(row => {
      const box = `<td><input type="checkbox" class="pick" value="${esc(row.alias)}"${keep.has(row.alias) ? ' checked' : ''} aria-label="Select /${esc(row.alias)}"></td>`
      if (!row.data) return `<tr>${box}<th scope="row">/${esc(row.alias)}</th><td colspan="5">${esc(row.error || 'Loading…')}</td><td><button type="button" class="forget-one" data-alias="${esc(row.alias)}">Forget</button></td></tr>`
      const { item, daily } = row.data
      return `<tr>${box}<th scope="row"><a href="/s${aliasPath(item.alias)}" target="_blank" rel="noopener">/${esc(item.alias)}</a><small>${esc(item.destinations.map(d => new URL(d.url).hostname).join(', '))}</small></th><td>${status(item)}</td><td>${item.opens}</td><td class="secondary">${sumSince(daily, 7)}</td><td class="secondary">${new Date(item.created).toLocaleDateString()}</td><td class="secondary">${item.expiry ? new Date(item.expiry).toLocaleDateString() : 'Never'}</td><td><button type="button" class="open-manage" data-alias="${esc(item.alias)}">Manage<span class="sr-only"> /${esc(item.alias)}</span></button></td></tr>`
    }).join('')
    $<HTMLInputElement>('selectAll').checked = rows.length > 0 && rows.every(row => keep.has(row.alias))
    totals()
  }
  async function load() {
    rows = saved().map(({ alias, key }) => ({ alias, key }))
    draw()
    let next = 0
    const worker = async () => {
      while (next < rows.length) {
        const row = rows[next++]
        try { row.data = await api(aliasPath(row.alias) + '/manage', undefined, row.key) }
        catch (err) { row.error = message(err) + ' Forget it or re-add it with the right key.' }
        if (!$('linksTable').isConnected) return
      }
    }
    await Promise.all([worker(), worker(), worker()])
    if ($('linksTable').isConnected) draw()
  }
  modal.onclose = () => { if ($('linksTable').isConnected) void load() }
  $('rows').onclick = event => {
    const target = (event.target as HTMLElement).closest('button')
    if (!target) return
    const alias = target.dataset.alias!
    if (target.classList.contains('forget-one')) { forget(alias); void load(); return }
    const row = rows.find(r => r.alias === alias)
    if (row) manage(alias, row.key).catch(err => toast(message(err)))
  }
  $<HTMLInputElement>('selectAll').onchange = event => document.querySelectorAll<HTMLInputElement>('.pick').forEach(box => { box.checked = (event.target as HTMLInputElement).checked })
  document.querySelectorAll<HTMLButtonElement>('.dash .period button').forEach(button => button.onclick = () => {
    period = button.dataset.period as Period
    document.querySelectorAll<HTMLButtonElement>('.dash .period button').forEach(other => other.setAttribute('aria-pressed', String(other === button)))
    totals()
  })
  async function bulk(action: 'pause' | 'resume' | 'delete') {
    const picks = selected().filter(row => row.data)
    if (!picks.length) { $('bulkStatus').textContent = 'Select at least one link first.'; return }
    if (action === 'delete' && !(await confirmAction(`Retire ${picks.length} link${picks.length === 1 ? '' : 's'}?`, 'Their short addresses stop working and stay reserved. This cannot be undone.', 'Retire'))) return
    const failures: string[] = []
    let done = 0
    for (const row of picks) {
      $('bulkStatus').textContent = `Working on ${done + failures.length + 1} of ${picks.length}…`
      try { await api(aliasPath(row.alias) + '/' + action, {}, row.key); done++; if (action === 'delete') forget(row.alias) }
      catch (err) { failures.push('/' + row.alias + ': ' + message(err)) }
    }
    document.querySelectorAll<HTMLInputElement>('.pick:checked').forEach(box => { box.checked = false })
    $<HTMLInputElement>('selectAll').checked = false
    $('bulkStatus').textContent = `${done} of ${picks.length} updated.` + (failures.length ? ' Failed: ' + failures.join('; ') : '')
    await load()
  }
  $('bulkPause').onclick = () => void bulk('pause')
  $('bulkResume').onclick = () => void bulk('resume')
  $('bulkRetire').onclick = () => void bulk('delete')
  $('bulkForget').onclick = () => {
    const picks = selected()
    if (!picks.length) { $('bulkStatus').textContent = 'Select at least one link first.'; return }
    picks.forEach(row => forget(row.alias)); $('bulkStatus').textContent = `${picks.length} forgotten on this device.`; void load()
  }
  $('exportVault').onclick = () => {
    if (!saved().length) { $('vaultStatus').textContent = 'No saved links to export.'; return }
    download('short-link-device-links.json', exportVault(), 'application/json')
    $('vaultStatus').textContent = 'Exported. Delete the file once you have imported it.'
  }
  $('importVault').onchange = async () => {
    const input = field('importVault'), file = input.files?.[0]
    if (!file) return
    try {
      const { entries, skipped } = parseVaultFile(await file.text())
      entries.forEach(entry => remember(entry.alias, entry.key))
      $('vaultStatus').textContent = `Imported ${entries.length} link${entries.length === 1 ? '' : 's'}.` + (skipped ? ` Skipped ${skipped} invalid entr${skipped === 1 ? 'y' : 'ies'}.` : '')
      await load()
    } catch (err) { $('vaultStatus').textContent = message(err) }
    input.value = ''
  }
  $('forgetAll').onclick = async () => { if (await confirmAction('Forget all links?', 'Every edit key saved in this browser is removed. The links themselves are not changed.', 'Forget all')) { forgetAll(); $('bulkStatus').textContent = 'All links forgotten on this device.'; void load() } }
  $('exportCsv').onclick = () => {
    const picks = selected(), chosen = (picks.length ? picks : rows).filter(row => row.data)
    if (!chosen.length) { $('bulkStatus').textContent = 'Nothing to export yet.'; return }
    const head = ['alias', 'short_url', 'status', 'destinations', 'opens', 'qr_opens', 'last_7_days', 'last_30_days', 'created', 'expires', 'open_limit']
    const lines = chosen.map(({ data }) => { const { item, qr, daily } = data!
      return [item.alias, linkUrl(item.alias), status(item), item.destinations.map(d => d.url).join(' | '), item.opens, qr, sumSince(daily, 7), sumSince(daily, 30), new Date(item.created).toISOString(), item.expiry ? new Date(item.expiry).toISOString() : '', item.limit ?? ''] })
    download('links.csv', toCsv([head, ...lines]))
    $('bulkStatus').textContent = `Exported ${chosen.length} link${chosen.length === 1 ? '' : 's'}. Edit keys are not included.`
  }
  $('addExisting').onsubmit = async event => {
    event.preventDefault()
    const alias = field('addAlias').value.trim().replace(/^\//, ''), key = field('addKey').value.trim()
    try {
      await api(aliasPath(alias) + '/manage', undefined, key)
      remember(alias, key); field('addKey').value = ''; field('addAlias').value = ''
      $('addStatus').textContent = 'Added.'; await load()
    } catch (err) { $('addStatus').textContent = message(err) }
  }
  $('csvFile').onchange = async () => { const file = field('csvFile').files?.[0]; if (file) $<HTMLTextAreaElement>('csvText').value = await file.text() }
  $('bulkCreate').onsubmit = async event => {
    event.preventDefault()
    const list = importRows($<HTMLTextAreaElement>('csvText').value)
    if (!list.length) { $('bulkResult').textContent = 'Add at least one row.'; return }
    if (list.length > 30) { $('bulkResult').textContent = `Too many rows (${list.length}). Create up to 30 per hour; split the file.`; return }
    const submit = document.querySelector<HTMLButtonElement>('#bulkCreate .primary')!
    submit.disabled = true
    const results: { row: number; alias: string; outcome: string; key?: string }[] = []
    let stopped = false
    for (const [i, row] of list.entries()) {
      if (stopped) { results.push({ row: i + 1, alias: row.alias, outcome: 'Not attempted (hourly limit reached)' }); continue }
      $('bulkResult').textContent = `Creating ${i + 1} of ${list.length}…`
      try {
        const url = normalizeUrl(row.url)
        const body: Record<string, unknown> = { destinations: [{ url, label: row.label || new URL(url).hostname }] }
        if (row.alias) body.alias = row.alias.normalize('NFC')
        const created = await api<{ item: LinkRecord; key: string }>('', body)
        if (rememberEnabled()) remember(created.item.alias, created.key)
        results.push({ row: i + 1, alias: created.item.alias, outcome: 'Created', key: created.key })
      } catch (err) {
        const text = message(err)
        if (/hourly limit/i.test(text)) stopped = true
        results.push({ row: i + 1, alias: row.alias, outcome: text })
      }
    }
    const ok = results.filter(r => r.key)
    $('bulkResult').textContent = `${ok.length} of ${list.length} created.` + (ok.length ? ' Download the keys file now; edit keys cannot be recovered later.' : '')
    $('bulkTable').innerHTML = `<table><caption class="sr-only">Bulk creation results</caption><thead><tr><th scope="col">Row</th><th scope="col">Alias</th><th scope="col">Result</th></tr></thead><tbody>${results.map(r => `<tr><td>${r.row}</td><td>${esc(r.alias ? '/' + r.alias : '')}</td><td>${esc(r.outcome)}</td></tr>`).join('')}</tbody></table>${ok.length ? '<button id="saveKeys" type="button">Download keys CSV</button>' : ''}`
    if (ok.length) $('saveKeys').onclick = () => download('short-link-edit-keys.csv', toCsv([['alias', 'short_url', 'edit_key'], ...ok.map(r => [r.alias, linkUrl(r.alias), r.key])]))
    submit.disabled = false
    await load()
  }
  await load()
}

function utility(mode: string, preset = '') {
  const titles:Record<string,string>={manage:'Manage a link',inspect:'Inspect a link',report:'Report a link'}
  const slot = $('utilitySlot')
  slot.innerHTML = `<h2 id="utilityTitle">${titles[mode]}</h2><p>${mode === 'manage' ? 'Enter the alias and edit key saved at creation.' : mode === 'inspect' ? 'See where a short link leads before opening it.' : 'Flag a harmful destination for review.'}</p><form id="utility" class="utility"><label>Short address or alias<input id="lookup" required value="${esc(preset)}"></label>${mode === 'manage' ? '<label>Private edit key<input id="key" type="password" required autocomplete="off"></label>' : ''}${mode === 'report' ? '<label>Reason<input id="reason" required maxlength="500"></label>' : ''}<button class="primary">${titles[mode]}</button><p role="status" id="feedback"></p></form><div id="utilityResult"></div>`
  slot.hidden = false
  const result = $('utilityResult'), feedback = $('feedback')
  const form = $<HTMLFormElement>('utility'), submit = form.querySelector('button')!
  form.onsubmit=async event=>{
    event.preventDefault()
    if (submit.disabled) return
    submit.disabled = true
    feedback.textContent = ''
    result.replaceChildren()
    try{
      const raw=field('lookup').value.trim()
      let alias=raw.replace(/^\//,'')
      if(/^https?:/i.test(raw)){
        const u=new URL(raw)
        const match = /^\/(?:(?:s|preview)\/)?([^/]+)$/.exec(u.pathname)
        if (u.origin !== location.origin || !match) throw Error('Enter a short address from this site.')
        alias = decodeURIComponent(match[1])
      }
      if (mode === 'inspect') {
        const response = await fetch('/preview' + aliasPath(alias) + '?format=json')
        const data = await response.json() as { error?: string; destinations?: { label: string; url: string }[] }
        if (!response.ok) throw Error(data.error || 'This link is unavailable.')
        const destinations = data.destinations ?? []
        feedback.textContent = destinations.length ? 'Destinations found.' : 'All destinations have expired.'
        if (destinations.length) {
          result.innerHTML = `<ul class="inspected-destinations">${destinations.map(destination => `<li><strong>${esc(destination.label)}</strong><span>${esc(destination.url)}</span></li>`).join('')}</ul><a href="/s${aliasPath(alias)}" target="_blank" rel="noopener">Open short link</a>`
        }
        return
      }
      if(mode==='manage'){await manage(alias,field('key').value.trim());return}
      await api(aliasPath(alias)+'/report',{reason:field('reason').value})
      feedback.textContent='Report received. Thank you.'
    }catch(err){feedback.textContent=message(err)}
    finally { submit.disabled = false }
  }
}
function openPage(alias: string) {
  const item = records().find(l => l.alias === alias)
  const available = item && status(item) === 'Active'
  const slot = $('utilitySlot')
  slot.innerHTML = `<h2 id="utilityTitle">/${esc(alias)}</h2><p>${available ? 'Choose a destination to continue.' : item ? 'This link is unavailable. '+status(item)+'.' : 'This link was not found in this browser.'}</p><div class="open-list"></div>`
  slot.hidden = false
  if (!available) return
  if (item.destinations.length === 1 && item.limit === null) {
    const target = normalizeUrl(item.destinations[0].url)
    item.opens++
    save(records().map(record => record.alias === item.alias ? item : record))
    location.replace(target)
    return
  }
  item.destinations.forEach((d,i) => {
    const btn = document.createElement('button')
    btn.className = 'record'
    btn.innerHTML = `<span><b>${esc(d.label)}</b><small>${esc(new URL(d.url).hostname)}</small></span>${icon('external')}`
    btn.onclick = () => {
      const all = records(), live = all.find(l => l.alias === alias)
      if (!live || status(live) !== 'Active' || live.destinations[i]?.url !== d.url) { route(); return }
      const url = normalizeUrl(d.url)
      live.opens++; save(all); location.assign(url)
    }
    document.querySelector('.open-list')!.append(btn)
  })
}
let firstRoute = true
function arrive(title: string, focus = 'h1') {
  document.title = title === brand.name ? title : title + ' · ' + brand.name
  if (!firstRoute) {
    window.scrollTo(0, 0)
    const target = document.querySelector<HTMLElement>(focus) ?? document.querySelector<HTMLElement>('h1')
    if (target) { if (!target.matches('input,button,a,select,textarea')) target.tabIndex = -1; target.focus({ preventScroll: true }) }
  }
  firstRoute = false
}
const policySection = `<section class="home-section policy help" aria-labelledby="policy">
  <h2 id="policy">Limits &amp; privacy</h2><p>Free, with no registration. Create up to 30 links per network address each hour, with up to 20 destinations per link. Reports are limited to 10 per hour, and alias availability checks to 120 per hour.</p>
  <h3>Link lifetime</h3><p>Links stay active until their expiry, open limit, or retirement. A retired alias stays reserved. Harmful destinations may be blocked.</p>
  <h3>Activity</h3><p>Owners can see total opens, daily counts, destination selections, and opens from QR-tagged addresses. Repeat opens count. Short-lived network-derived identifiers are used for rate limiting.</p>
  <h3>Private access</h3><p>Save the edit key before refreshing. Only its hash is stored on the server. This site keeps your theme preference on this device. Unless you untick &ldquo;Remember this link on this device&rdquo;, it also keeps the alias and edit key of links you create in this browser so the dashboard can manage them. You can forget a link or all links from the dashboard at any time. Anyone using this browser can manage those links.</p>
</section>`

function visitSection(target: HTMLElement) {
  if (!target.matches('input,button,a,select,textarea')) target.tabIndex = -1
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'start' })
}

function route() {
  const [mode, preset] = location.hash.slice(1).split('/')
  if (mode === 'links') { navHref = '#links'; void dashboard(); arrive('Dashboard'); return }

  const section = mode === 'about' ? 'help' : mode
  navHref = section === 'tools' || section === 'inspect' ? '#tools' : section === 'help' ? '#help' : '#/'
  if (!document.getElementById('tools')) createPage()
  else setCurrentNav()
  document.title = brand.name
  const slot = $('utilitySlot')
  slot.hidden = true
  slot.replaceChildren()

  if (location.hash.startsWith('#/s/')) {
    try { openPage(decodeURIComponent(location.hash.slice(4))) } catch { openPage('Invalid link') }
    visitSection($('utilityTitle'))
  } else if (['manage', 'inspect', 'report'].includes(mode)) {
    let alias = ''
    try { alias = decodeURIComponent(preset || '') } catch { /* Leave malformed input empty. */ }
    utility(mode, alias)
    visitSection($('utilityTitle'))
  } else if (['tools', 'help', 'policy'].includes(section)) {
    visitSection($(section))
  } else if (mode === 'qr') {
    selectTool('qr')
    const destination = $('qrDestination')
    visitSection(destination.closest('[hidden]') ? $('qrKind') : destination)
  } else {
    selectTool('url')
    arrive(brand.name)
  }
  firstRoute = false
}
window.addEventListener('hashchange', route)
route()

const backToTop = $<HTMLButtonElement>('backToTop')
function updateBackToTop() {
  backToTop.hidden = window.scrollY < 320
}
window.addEventListener('scroll', updateBackToTop, { passive: true })
backToTop.addEventListener('click', () => {
  const heading = app.querySelector('h1')
  if (heading) {
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  }
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
})
updateBackToTop()
