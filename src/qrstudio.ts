// The QR tab: a small studio for web links, text, Wi-Fi and contact codes with colour, dot, logo and size options.
import { normalizeUrl } from './data/links'
import { buildSvg, defaultStyle, kinds, presets, scanWarning, svgToPng, textPayload, vcardPayload, wifiPayload, type QrKind, type QrStyle } from './qr'
import { escape as esc, icon } from './ui'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const val = (id: string) => $<HTMLInputElement>(id).value
const dataUrl = (svg: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)

export const qrStudioHtml = `<form id="qrTool" novalidate>
  <section class="panel qr-content" aria-labelledby="qrContentTitle">
  <h2 id="qrContentTitle">Content</h2>
  <label for="qrKind">Content type</label>
  <select id="qrKind" data-content>${kinds.map(k => `<option value="${k.id}">${k.label}</option>`).join('')}</select>
  <div class="qr-fields" data-kind="link"><label for="qrDestination">QR destination URL</label><input type="url" id="qrDestination" data-content placeholder="https://example.com"><p class="hint">The code opens this address directly. To track opens, create a short link first.</p></div>
  <div class="qr-fields" data-kind="text" hidden><label for="qrText">Text</label><textarea id="qrText" data-content maxlength="900" rows="4" placeholder="Any message, up to 900 characters"></textarea></div>
  <div class="qr-fields" data-kind="wifi" hidden><label for="wifiName">Network name</label><input id="wifiName" data-content maxlength="64" autocomplete="off">
    <label for="wifiPass">Password</label><input id="wifiPass" data-content maxlength="64" autocomplete="off">
    <label for="wifiSec">Security</label><select id="wifiSec" data-content><option value="WPA">WPA / WPA2 / WPA3</option><option value="WEP">WEP</option><option value="nopass">No password</option></select>
    <label class="check"><input type="checkbox" id="wifiHidden" data-content> Hidden network</label></div>
  <div class="qr-fields qr-contact-fields" data-kind="contact" hidden>
    <p class="hint">Only the name is required. People who scan the code can save the details you include.</p>
    <div><label for="cardName">Full name</label><input id="cardName" data-content maxlength="80" autocomplete="off" required></div>
    <div><label for="cardOrg">Organisation</label><input id="cardOrg" data-content maxlength="80" autocomplete="off"></div>
    <div><label for="cardPhone">Phone</label><input id="cardPhone" data-content type="tel" maxlength="30" autocomplete="off"></div>
    <div><label for="cardEmail">Email</label><input id="cardEmail" data-content type="email" maxlength="120" placeholder="name@example.com" autocomplete="off"></div>
    <div class="wide"><label for="cardUrl">Website</label><input id="cardUrl" data-content type="url" maxlength="300" placeholder="https://example.com" autocomplete="off"></div>
  </div>
  <button class="primary" type="submit">Generate QR code</button>
  <p id="qrError" class="error" role="alert"></p>
  </section>
  <aside class="qr-aside" aria-labelledby="qrPreviewTitle"><div class="preview-sticky"><div class="qr-preview-heading"><h2 id="qrPreviewTitle">QR preview</h2><span id="qrPreviewStatus" role="status"></span></div>
    <div id="standaloneQr"></div>
    <div id="qrExport" class="qr-export" hidden>
      <div class="qr-download-row"><label class="qr-size">PNG size<select id="qrSize" data-style><option value="512">512 px</option><option value="1024" selected>1024 px</option><option value="2048">2048 px</option></select></label><a id="qrDownloadPng" class="qr-download" download>Download PNG</a></div>
      <div class="actions"><a id="qrDownloadSvg" download>Download SVG</a><button type="button" id="qrCopy">Copy image</button><button type="button" id="qrPrint">Print</button></div>
      <p id="qrScanNote"></p>
    </div>
  </div></aside>
  <section class="panel qr-appearance" aria-label="QR appearance">
    <div class="swatches" role="group" aria-label="Colour presets">${presets.map(p => `<button type="button" class="swatch" data-fg="${p.fg}" data-bg="${p.bg}" aria-label="${p.name} colours"><span></span>${p.name}</button>`).join('')}</div>
    <details class="qr-style"><summary>Customize ${icon('chevron')}</summary><div class="qr-grid">
      <label>Code colour<input type="color" id="qrFg" data-style value="${defaultStyle.fg}"></label>
      <label>Background<input type="color" id="qrBg" data-style value="${defaultStyle.bg}"></label>
      <label>Dot style<select id="qrDots" data-style><option value="square">Square</option><option value="rounded">Rounded</option></select></label>
      <label>Error correction<select id="qrEc" data-style><option value="L">Low (7%)</option><option value="M" selected>Medium (15%)</option><option value="Q">Quartile (25%)</option><option value="H">High (30%)</option></select></label>
      <label>Quiet zone<input type="range" id="qrMargin" data-style min="1" max="8" value="4"></label>
    </div>
    <div class="logo-row"><label class="file-button">Add centre logo<input type="file" id="qrLogo" accept="image/png,image/jpeg,image/webp,image/svg+xml"></label><button type="button" id="qrLogoClear" hidden>Remove logo</button><small id="qrLogoNote">PNG, JPG, WebP or SVG up to 150 KB. High error correction is used automatically.</small></div>
    </details>
    <p id="qrWarn" class="warn" role="status"></p>
  </section>
</form>`

function bytesOf(png: string) {
  const bin = atob(png.split(',')[1]!)
  return Uint8Array.from(bin, ch => ch.charCodeAt(0))
}

export function bindQrStudio() {
  const form = $<HTMLFormElement>('qrTool'), out = $('standaloneQr')
  let logo = '', token = 0, timer: number | undefined
  const sample = buildSvg('https://example.com', defaultStyle).then(dataUrl).catch(() => '')
  const style = (): QrStyle => ({
    fg: val('qrFg'), bg: val('qrBg'), dots: val('qrDots') as QrStyle['dots'], ec: val('qrEc') as QrStyle['ec'],
    margin: Number(val('qrMargin')), logo: logo || undefined
  })
  const showWarn = () => {
    $('qrWarn').textContent = scanWarning(style())
    form.querySelectorAll<HTMLButtonElement>('.swatch').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.fg === val('qrFg') && button.dataset.bg === val('qrBg')))
    })
  }
  function invalidContactField(field: HTMLInputElement, message: string): never {
    field.setAttribute('aria-invalid', 'true')
    field.setAttribute('aria-describedby', 'qrError')
    throw new Error(message)
  }
  function payload(kind: QrKind) {
    if (kind === 'link') { try { return normalizeUrl(val('qrDestination').trim()) } catch { throw new Error('Enter a valid HTTP or HTTPS address to generate a QR code.') } }
    if (kind === 'text') return textPayload(val('qrText'))
    if (kind === 'wifi') return wifiPayload(val('wifiName'), val('wifiPass'), val('wifiSec') as 'WPA' | 'WEP' | 'nopass', $<HTMLInputElement>('wifiHidden').checked)
    const email = $<HTMLInputElement>('cardEmail')
    const website = $<HTMLInputElement>('cardUrl')
    if (email.validity.typeMismatch) invalidContactField(email, 'Enter a complete contact email address, or leave it blank.')
    let url = ''
    if (website.value.trim()) {
      try { url = normalizeUrl(website.value.trim()) }
      catch { invalidContactField(website, 'Enter a full contact website URL starting with https:// or http://, or leave it blank.') }
    }
    return vcardPayload({ name: val('cardName'), org: val('cardOrg'), phone: val('cardPhone'), email: email.value, url })
  }
  function showSample(hasError = false) {
    const mine = ++token
    $('qrExport').hidden = true
    $('qrPreviewStatus').textContent = hasError ? 'Check details' : 'Example'
    out.innerHTML = `<div class="qr-output qr-sample"><img alt="" width="192" height="192" hidden><p class="empty">${hasError ? 'Sample QR · check the form to generate your code.' : 'Sample QR · enter your content to see your code.'}</p></div>`
    void sample.then(url => {
      if (!url || mine !== token || !form.isConnected) return
      const image = out.querySelector('img')!
      image.src = url
      image.hidden = false
    })
  }
  async function draw(text: string, kind: QrKind, mine: number) {
    const s = style()
    const svg = await buildSvg(text, s)
    const png = await svgToPng(svg, Number(val('qrSize')))
    if (mine !== token || !form.isConnected) return
    const stem = kind === 'link' ? 'link' : 'qr-' + kind
    const warn = scanWarning(s)
    out.innerHTML = `<div class="qr-output qr-print"><img width="240" height="240" src="${png}" alt="QR code for ${esc(kinds.find(k => k.id === kind)!.label.toLowerCase())}">${kind === 'link' ? `<p class="qr-caption">${esc(text)}</p>` : ''}</div>`
    const downloadPng = $<HTMLAnchorElement>('qrDownloadPng'), downloadSvg = $<HTMLAnchorElement>('qrDownloadSvg')
    downloadPng.href = png; downloadPng.download = `${stem}.png`
    downloadSvg.href = dataUrl(svg); downloadSvg.download = `${stem}.svg`
    const note = $('qrScanNote')
    note.className = warn ? 'warn' : 'ok-note'
    note.textContent = warn || 'Good contrast. Test the code with a phone before printing.'
    $('qrExport').hidden = false
    $('qrPreviewStatus').textContent = 'Ready to download'
    const copy = $('qrCopy')
    copy.textContent = 'Copy image'
    copy.onclick = async () => {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytesOf(png)], { type: 'image/png' }) })]); copy.textContent = 'Copied' }
      catch { copy.textContent = 'Copy not available' }
    }
    $('qrPrint').onclick = () => window.print()
  }
  async function generate(explicit = false) {
    clearTimeout(timer)
    if (!form.isConnected) return
    const mine = ++token
    $('qrError').textContent = ''
    form.querySelectorAll('.qr-contact-fields [aria-invalid]').forEach(field => {
      field.removeAttribute('aria-invalid')
      field.removeAttribute('aria-describedby')
    })
    const kind = val('qrKind') as QrKind
    try {
      const text = payload(kind)
      await draw(text, kind, mine)
    } catch (err) {
      if (mine !== token || !form.isConnected) return
      const showError = explicit || (kind === 'contact' && !!val('cardName').trim())
      showSample(showError)
      if (showError) $('qrError').textContent = err instanceof Error ? err.message : 'Could not generate the QR code.'
    }
  }
  function queuePreview(contentChanged = false) {
    clearTimeout(timer)
    if (contentChanged) { showSample(); $('qrError').textContent = '' }
    else token++
    timer = window.setTimeout(() => void generate(), 230)
  }
  function showKind() {
    const kind = val('qrKind')
    form.querySelectorAll<HTMLElement>('.qr-fields').forEach(box => { box.hidden = box.dataset.kind !== kind })
  }
  form.addEventListener('input', event => {
    const el = event.target as HTMLElement
    if (el.closest('[data-content]')) { if (el.id === 'qrKind') showKind(); queuePreview(true) }
    else if (el.closest('[data-style]')) { showWarn(); queuePreview() }
  })
  form.querySelectorAll<HTMLButtonElement>('.swatch').forEach(button => {
    button.querySelector<HTMLElement>('span')!.style.background = `linear-gradient(135deg, ${button.dataset.fg} 50%, ${button.dataset.bg} 50%)`
    button.onclick = () => {
      $<HTMLInputElement>('qrFg').value = button.dataset.fg!; $<HTMLInputElement>('qrBg').value = button.dataset.bg!
      showWarn(); queuePreview()
    }
  })
  const setLogo = (value: string) => {
    logo = value
    $('qrLogoClear').hidden = !value
    $<HTMLSelectElement>('qrEc').disabled = !!value
    if (value) $<HTMLSelectElement>('qrEc').value = 'H'
    queuePreview()
  }
  $('qrLogo').onchange = () => {
    const input = $<HTMLInputElement>('qrLogo'), file = input.files?.[0]
    input.value = ''
    if (!file) return
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type) || file.size > 150 * 1024) { $('qrError').textContent = 'Choose a PNG, JPG, WebP or SVG logo under 150 KB.'; return }
    $('qrError').textContent = ''
    const reader = new FileReader()
    reader.onload = () => setLogo(String(reader.result))
    reader.readAsDataURL(file)
  }
  $('qrLogoClear').onclick = () => setLogo('')
  form.onsubmit = event => { event.preventDefault(); const button = form.querySelector<HTMLButtonElement>('.primary')!; button.disabled = true; void generate(true).finally(() => { button.disabled = false }) }
  showKind(); showWarn(); showSample()
  return (link: string) => {
    $<HTMLSelectElement>('qrKind').value = 'link'
    $<HTMLInputElement>('qrDestination').value = link
    showKind()
    showSample()
    void generate()
  }
}
