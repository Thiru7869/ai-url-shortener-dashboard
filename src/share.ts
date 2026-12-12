// The "Share as" control: choose what the short link shows when it is shared (an image, number, text, emoji or a card).
import { cleanContent, type MediaKind } from '../server/media.mjs'
import { base64Of, prepareImage, renderCard, type PreparedImage } from './media'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const val = (id: string) => $<HTMLInputElement>(id).value
const PICKS = ['🎁', '🔥', '⭐', '🚀', '🎉', '👉', '✅', '💙']

export type MediaPayload = { kind: MediaKind; label: string; description: string; image?: string }
// What to do with the link's media when the form is submitted.
export type Outcome =
  | { action: 'none' }
  | { action: 'keep' }
  | { action: 'remove' }
  | { action: 'set'; payload: MediaPayload; qr?: boolean }
export type ExistingMedia = { kind: MediaKind; label: string; description: string; version: number } | null | undefined

export const shareHtml = `<div class="share">
  <label for="shareAs">Share as</label>
  <select id="shareAs"><option value="">Standard link</option><option value="image">Image</option><option value="number">Number</option><option value="text">Text</option><option value="emoji">Emoji</option><option value="more">More…</option></select>
  <div id="shareBox" class="share-box" hidden>
    <div data-share="image" hidden><label for="shareFile">Upload one image</label><input id="shareFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif"><p id="shareFileNote" class="hint" role="status">PNG, JPG, WebP or GIF. It is resized and compressed in your browser, and camera metadata is removed.</p></div>
    <div data-share="number" hidden><label for="shareNumber">Number</label><input id="shareNumber" inputmode="decimal" maxlength="20" autocomplete="off" placeholder="For example 50 or 1,200"></div>
    <div data-share="text" hidden><label for="shareText">Text</label><input id="shareText" maxlength="80" autocomplete="off" placeholder="For example Tap for the offer"></div>
    <div data-share="emoji" hidden><label for="shareEmoji">Emoji</label><input id="shareEmoji" maxlength="32" autocomplete="off" placeholder="🎁"><div class="emoji-picks" role="group" aria-label="Quick picks">${PICKS.map(e => `<button type="button" class="pick" aria-label="Use ${e}">${e}</button>`).join('')}</div></div>
    <div data-share="more" hidden><label for="shareMore">Card type</label><select id="shareMore"><option value="card">Title and description card</option><option value="qr">QR code card</option></select><p class="hint" data-more="qr" hidden>The preview image is a QR code of your short link, so people can also scan it from another screen.</p></div>
    <div data-needs="title" hidden><label for="shareTitle">Title <small id="shareTitleHint">Optional</small></label><input id="shareTitle" maxlength="80" autocomplete="off"></div>
    <div data-needs="desc" hidden><label for="shareDesc">Description <small>Optional</small></label><input id="shareDesc" maxlength="200" autocomplete="off"></div>
    <p class="hint">The destination stays hidden. People see this content, and opening it takes them to your link.</p>
  </div>
</div>`

export function bindShare(opts: { edit?: { alias: string; media: ExistingMedia }; onChange: () => void; shortUrl: () => string }) {
  const existing = opts.edit?.media ?? null
  let image: PreparedImage | null = null, touched = false, token = 0, timer: ReturnType<typeof setTimeout>
  const kind = () => val('shareAs') as '' | 'image' | 'number' | 'text' | 'emoji' | 'more'
  const sub = () => val('shareMore') as 'card' | 'qr'

  function layout() {
    const k = kind()
    $('shareBox').hidden = !k
    document.querySelectorAll<HTMLElement>('[data-share]').forEach(box => { box.hidden = box.dataset.share !== k })
    const titled = k === 'image' || (k === 'more')
    $('shareBox').querySelector<HTMLElement>('[data-needs=title]')!.hidden = !titled
    $('shareBox').querySelector<HTMLElement>('[data-needs=desc]')!.hidden = !k
    $('shareTitleHint').textContent = k === 'more' && sub() === 'card' ? 'Required' : 'Optional'
    document.querySelectorAll<HTMLElement>('[data-more]').forEach(note => { note.hidden = note.dataset.more !== sub() || k !== 'more' })
  }
  // The card image for the current inputs, or null when nothing can be drawn yet.
  async function draw(forUpload: boolean): Promise<{ label: string; description: string; kind: MediaKind; dataUrl: string | null }> {
    const k = kind(), description = val('shareDesc')
    if (k === 'image') return { kind: 'image', label: val('shareTitle'), description, dataUrl: image?.dataUrl ?? (existing?.kind === 'image' && opts.edit ? `/media/${encodeURIComponent(opts.edit.alias)}?v=${existing.version}` : null) }
    if (k === 'number' || k === 'text' || k === 'emoji') {
      const label = k === 'number' ? val('shareNumber') : k === 'text' ? val('shareText') : val('shareEmoji')
      if (!label.trim()) return { kind: k, label, description, dataUrl: null }
      cleanContent({ kind: k, label, description })
      return { kind: k, label: label.trim(), description, dataUrl: await renderCard({ kind: k, label: label.trim(), description }) }
    }
    if (sub() === 'qr') return { kind: 'qr', label: val('shareTitle'), description, dataUrl: await renderCard({ kind: 'qr', label: val('shareTitle').trim(), qrTarget: forUpload ? opts.shortUrl() : location.origin + '/your-link' }) }
    const title = val('shareTitle').trim()
    return { kind: 'card', label: title, description, dataUrl: title ? await renderCard({ kind: 'card', label: title, description }) : null }
  }
  async function refresh() {
    layout()
    const mine = ++token
    const box = $('mediaPreview')
    if (!kind()) { box.hidden = true; return }
    try {
      const made = await draw(false)
      if (mine !== token) return
      box.hidden = !made.dataUrl
      if (!made.dataUrl) return
      ;($('unfurlImg') as HTMLImageElement).src = made.dataUrl
      $('unfurlTitle').textContent = made.label || 'Open this link'
      $('unfurlDesc').textContent = made.description || 'Tap to open the link.'
      $('unfurlUrl').textContent = opts.shortUrl().replace(/^https?:\/\//, '')
    } catch { if (mine === token) box.hidden = true }
  }
  const changed = () => { touched = true; clearTimeout(timer); timer = setTimeout(() => { void refresh(); opts.onChange() }, 200) }

  $('shareAs').addEventListener('change', () => { touched = true; layout(); void refresh() })
  $('shareBox').addEventListener('input', event => { if (!(event.target as HTMLElement).matches('#shareFile')) changed() })
  $('shareMore').addEventListener('change', () => { touched = true; void refresh() })
  document.querySelectorAll<HTMLButtonElement>('.pick').forEach(button => button.onclick = () => { $<HTMLInputElement>('shareEmoji').value = button.textContent!; changed() })
  $('shareFile').addEventListener('change', async () => {
    const input = $<HTMLInputElement>('shareFile'), note = $('shareFileNote')
    const files = input.files
    if (!files?.length) return
    touched = true
    if (files.length > 1) { note.textContent = 'Choose exactly one image.'; input.value = ''; return }
    note.textContent = 'Preparing the image…'
    try {
      image = await prepareImage(files[0]!)
      note.textContent = `Ready: ${image.width} × ${image.height}, ${Math.max(1, Math.round(image.bytes / 1024))} KB. Remove it by choosing Standard link.`
    } catch (error) { image = null; input.value = ''; note.textContent = error instanceof Error ? error.message : 'Could not use that image.' }
    void refresh()
  })

  // Pre-fill from the link's current media when editing.
  if (existing) {
    const map: Record<string, string> = { image: 'image', number: 'number', text: 'text', emoji: 'emoji', card: 'more', qr: 'more' }
    $<HTMLSelectElement>('shareAs').value = map[existing.kind]!
    if (existing.kind === 'number') $<HTMLInputElement>('shareNumber').value = existing.label
    if (existing.kind === 'text') $<HTMLInputElement>('shareText').value = existing.label
    if (existing.kind === 'emoji') $<HTMLInputElement>('shareEmoji').value = existing.label
    if (existing.kind === 'card' || existing.kind === 'qr' || existing.kind === 'image') $<HTMLInputElement>('shareTitle').value = existing.label
    if (existing.kind === 'card' || existing.kind === 'qr') $<HTMLSelectElement>('shareMore').value = existing.kind
    $<HTMLInputElement>('shareDesc').value = existing.description
  }
  void refresh()

  return {
    refresh,
    // Validates and builds what to send. Throws a readable Error before anything is created.
    async collect(): Promise<Outcome> {
      const k = kind()
      if (!k) return existing && touched ? { action: 'remove' } : { action: 'none' }
      if (existing && !touched) return { action: 'keep' }
      const made = await draw(true)
      cleanContent({ kind: made.kind, label: made.label, description: made.description })
      if (made.kind === 'image') {
        if (image) return { action: 'set', payload: { kind: 'image', label: made.label, description: made.description, image: base64Of(image.dataUrl) } }
        if (existing?.kind === 'image') return { action: 'set', payload: { kind: 'image', label: made.label, description: made.description } }
        throw new Error('Choose an image to upload, or set Share as to Standard link.')
      }
      if (made.kind === 'qr') return { action: 'set', qr: true, payload: { kind: 'qr', label: made.label, description: made.description } }
      if (!made.dataUrl) throw new Error('Fill in the shared content, or set Share as to Standard link.')
      return { action: 'set', payload: { kind: made.kind, label: made.label, description: made.description, image: base64Of(made.dataUrl) } }
    },
    // The QR card needs the final short address, so it is drawn after the link exists.
    async qrImage(shortUrl: string, title: string) { return base64Of(await renderCard({ kind: 'qr', label: title.trim(), qrTarget: shortUrl })) }
  }
}

