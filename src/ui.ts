import { brand } from './config'
import { plannedToolGroups, tools } from './tools'

export const escape = (value: string | number) => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const paths: Record<string,string> = {
  link: '<path d="m10 14 4-4m-6 2-2 2a3.5 3.5 0 0 0 5 5l3-3m2-4 2-2a3.5 3.5 0 0 0-5-5l-3 3"/>',
  grid: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  shuffle: '<path d="M3 6h2c5 0 8 12 13 12h3m-4-4 4 4-4 4M3 18h2c2 0 4-2 5-4m4-6c1-1 2-2 4-2h3m-4-4 4 4-4 4"/>',
  sliders: '<path d="M3 7h7m4 0h7M3 17h12m4 0h2"/><circle cx="12" cy="7" r="2"/><circle cx="17" cy="17" r="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6l3 2"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  folder: '<path d="M3 7V5h6l2 2h10v12H3z"/>',
  cross: '<path d="m6 6 12 12M18 6 6 18"/>',
  external: '<path d="M6 18 18 6M6 6h12v12"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z"/><path d="m9 12 2 2 4-4"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  chart: '<path d="M4 20V10m6 10V4m6 16v-7m4 7H3"/>',
  bolt: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8m-3 3 3 3"/>',
  check: '<path d="m5 12 4 4 10-10"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3m4-3v7h-4m-3 0v-3"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  warn: '<path d="M12 4 3 20h18z"/><path d="M12 10v4m0 3v.01"/>'
}
export const icon = (name: string) => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths[name]+'</svg>'
export function layout(body: string) {
  return `<header><div class="bar"><a class="logo" href="#/" aria-label="${brand.name} home"><i class="mark" aria-hidden="true"><b></b><b></b></i>${brand.name}</a><nav aria-label="Main"><a href="#/">Create</a><a href="#links">Dashboard</a><a href="#tools">Tools</a><a href="#help">Help</a></nav><button id="theme" class="theme-toggle" type="button"><span class="theme-label"></span></button></div></header><main>${body}</main><footer><span>${brand.name}</span><div class="footer-nav"><a href="#help">Help</a><a href="#policy">Limits &amp; privacy</a><a href="#report">Report abuse</a></div></footer><dialog id="modal"><button aria-label="Close dialog" class="close" autofocus>${icon('cross')}</button><div id="dialogBody"></div></dialog><div id="toast" role="status"></div>`
}
export const card = `<aside class="preview" aria-label="Link preview and result">
  <div class="preview-sticky">
  <div id="draftPreview"><h2>Link preview</h2>
  <div id="samplePreview" class="sample-preview"><img id="sampleQr" alt="" width="96" height="96"><div><small>Example result</small><code>short.example/launch</code><p>Your short link and QR code appear here after you create them.</p></div></div>
  <div id="livePreview" hidden>
  <div class="route-preview"><div class="route-node"><span>Link name</span><strong id="previewAlias">your-link</strong></div>
  <div class="route-node"><span id="destinationCaption">Destination</span><div id="previewHost"></div><ul id="previewChecks" class="check-list" aria-live="polite"></ul></div></div>
  <dl class="conditions"><div><dt>Expires</dt><dd id="previewRules"></dd></div><div><dt>Open limit</dt><dd id="previewLimit"></dd></div></dl>
  <div id="mediaPreview" class="media-preview" hidden><h3>Shared preview</h3><div class="unfurl"><img id="unfurlImg" alt="Preview of the shared content" width="600" height="315"><div class="unfurl-text"><b id="unfurlTitle"></b><span id="unfurlDesc"></span><code id="unfurlUrl"></code></div></div><p class="hint">Chat apps show a card like this when the short link is pasted. The app decides the exact layout.</p></div>
  <p class="scope-note">Anyone with the short address can open an active link.</p>
  </div></div><div id="latest"></div></div></aside>`

export const toolsSection = `<section class="home-section" aria-labelledby="tools">
<h2 id="tools">Tools</h2>
<section class="tool-section" aria-labelledby="availableTools"><h3 id="availableTools">Available now</h3>
  <ul class="tool-grid live-tools">${tools.map(tool => `<li class="tool-card"><a href="${tool.href}"${tool.external ? ' rel="noopener"' : ''}><span class="tool-icon">${icon(tool.icon)}</span><span><b>${escape(tool.name)}</b><small>${escape(tool.description)}</small></span><span class="tool-link-arrow">${icon(tool.external ? 'external' : 'arrow')}</span></a></li>`).join('')}</ul>
</section>
<details class="tool-roadmap"><summary id="plannedTools">Planned package tools ${icon('chevron')}</summary><section class="tool-section" aria-labelledby="plannedTools">
  ${plannedToolGroups.map((group, groupIndex) => `<h3>${escape(group.name)}</h3><ul class="tool-grid">${group.tools.map((tool, toolIndex) => {
    const id = `tool-preview-${groupIndex}-${toolIndex}`
    return `<li class="tool-card tool-card-planned">
      <h4><button type="button" class="tool-preview-toggle" aria-expanded="false" aria-controls="${id}">
        <span class="tool-icon">${icon(tool.icon)}</span><span>${escape(tool.name)}</span><span class="tool-preview-chevron">${icon('chevron')}</span>
      </button></h4>
      <div id="${id}" class="tool-preview" inert><div class="tool-preview-content">
        <div><p class="tool-preview-question">When would I use it?</p><p>${escape(tool.description)}</p>
        <button type="button" class="tool-preview-action" disabled>Coming soon</button></div>
      </div></div>
    </li>`
  }).join('')}</ul>`).join('')}
</section></details></section>`

export function bindToolPreviews(root: HTMLElement) {
  const desktop = matchMedia('(min-width: 720px)')
  let active: HTMLElement | null = null
  let pinned = false
  let hoverTimer: number | undefined

  function setExpanded(card: HTMLElement, expanded: boolean) {
    const toggle = card.querySelector<HTMLButtonElement>('.tool-preview-toggle')!
    const preview = card.querySelector<HTMLElement>('.tool-preview')!
    if (expanded && desktop.matches) {
      const { top, bottom } = card.getBoundingClientRect()
      const spaceBelow = innerHeight - bottom
      card.classList.toggle('preview-above', spaceBelow < preview.scrollHeight && top > spaceBelow)
    }
    toggle.setAttribute('aria-expanded', String(expanded))
    preview.inert = !expanded
    card.classList.toggle('expanded', expanded)
  }

  function show(card: HTMLElement | null, keepOpen = false) {
    if (active && active !== card) setExpanded(active, false)
    if (card && active !== card) setExpanded(card, true)
    active = card
    pinned = keepOpen
  }

  root.querySelectorAll<HTMLElement>('.tool-card-planned').forEach(card => {
    const toggle = card.querySelector<HTMLButtonElement>('.tool-preview-toggle')!
    card.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse' || !desktop.matches || pinned) return
      hoverTimer = window.setTimeout(() => {
        if (card.isConnected) show(card)
      }, 100)
    })
    card.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'mouse') return
      clearTimeout(hoverTimer)
      if (active === card && !pinned) show(null)
    })
    toggle.addEventListener('click', () => {
      clearTimeout(hoverTimer)
      if (active === card && pinned) show(null)
      else show(card, true)
    })
  })

  const closeOutside = (event: Event) => {
    if (active && event.target instanceof Node && !active.contains(event.target)) show(null)
  }
  root.addEventListener('click', closeOutside)
  root.addEventListener('focusin', closeOutside)
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      clearTimeout(hoverTimer)
      show(null)
    }
  })
}

const helpQuestions = [
  ['Do I need an account?', 'No. Paste a destination and create your short link. Use Link options if you want a custom alias or expiry.'],
  ['Can I change the destination later?', 'Yes. Keep the private edit key or remember the link in your <a href="#links">dashboard</a>. The short address and printed QR code stay the same.'],
  ['What if I lose my edit key?', 'The server stores only a hash of the key. Download the key file as a backup or keep it in this browser.'],
  ['How do expiry and open limits work?', 'Expiry uses your local time zone. For an open-limited link, an open counts when someone picks a destination. Repeat opens count.'],
  ['How do I change the chat preview?', 'Under Link options, use Share as to choose an image, number, text, or emoji. Chat previews require a public HTTPS address. In email or documents, use Copy as hyperlink to make the content clickable.'],
  ['Who can open a short link?', 'Anyone with the address can open an active link. If you see an abusive link, you can <a href="#report">report it here</a>.']
]

export const help = `<section class="home-section policy help" aria-labelledby="help">
  <h2 id="help">Help</h2>
  <div class="faq">${helpQuestions.map(([question, answer]) => `<details><summary>${question}${icon('chevron')}</summary><p>${answer}</p></details>`).join('')}</div>
</section>`

export function bindHelpHover(root: HTMLElement) {
  root.querySelectorAll<HTMLDetailsElement>('.faq details').forEach(question => {
    const summary = question.querySelector('summary')!
    let hovering = false, transient = false

    question.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse') return
      hovering = true
      if (!question.open) { transient = true; question.open = true }
    })
    function closeTransient() {
      if (!hovering && transient && !question.contains(document.activeElement)) {
        transient = false
        question.open = false
      }
    }
    question.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'mouse') return
      hovering = false
      closeTransient()
    })
    question.addEventListener('focusout', () => queueMicrotask(closeTransient))
    summary.addEventListener('click', event => {
      if (!transient) return
      event.preventDefault()
      transient = false
    })
    question.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !question.open) return
      transient = false
      question.open = false
      summary.focus()
    })
  })
}
