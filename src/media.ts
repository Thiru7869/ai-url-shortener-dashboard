// Browser-side preparation of shareable media: resizing uploaded images and drawing text, number, emoji, card and QR images.
// Everything is drawn locally with canvas; the server re-validates whatever is uploaded.
import { buildSvg, svgToPng } from './qr'

export const CARD_W = 1200, CARD_H = 630
export const TARGET_BYTES = 300 * 1024 // chat apps load preview images best under about 300 KB
const MAX_INPUT_BYTES = 15 * 1024 * 1024
const SANS = 'system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif'
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'

export const base64Of = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1)
const bytesOf = (dataUrl: string) => Math.floor(base64Of(dataUrl).length * 3 / 4)

export type PreparedImage = { dataUrl: string; mime: string; bytes: number; width: number; height: number }

// Resizes to at most 1200 px and re-encodes, which also removes camera metadata (location, device). GIFs keep their first frame.
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) throw new Error('Use a PNG, JPG, WebP or GIF image.')
  if (file.size > MAX_INPUT_BYTES) throw new Error('Choose an image under 15 MB.')
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { throw new Error('That file could not be read as an image.') }
  try {
    let scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height))
    for (let round = 0; round < 4; round++, scale *= 0.75) {
      const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale)
      if (width < 16 || height < 16) throw new Error('That image is too small to use (at least 16 × 16 pixels).')
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(bitmap, 0, 0, width, height)
      if (file.type !== 'image/jpeg') {
        const png = canvas.toDataURL('image/png')
        if (bytesOf(png) <= TARGET_BYTES) return { dataUrl: png, mime: 'image/png', bytes: bytesOf(png), width, height }
      }
      const flat = document.createElement('canvas')
      flat.width = width; flat.height = height
      const flatCtx = flat.getContext('2d')!
      flatCtx.fillStyle = '#ffffff'; flatCtx.fillRect(0, 0, width, height); flatCtx.drawImage(canvas, 0, 0)
      for (const quality of [0.9, 0.8, 0.7, 0.6, 0.5]) {
        const jpeg = flat.toDataURL('image/jpeg', quality)
        if (bytesOf(jpeg) <= TARGET_BYTES) return { dataUrl: jpeg, mime: 'image/jpeg', bytes: bytesOf(jpeg), width, height }
      }
    }
  } finally { bitmap.close() }
  throw new Error('Could not shrink this image enough. Try a simpler or smaller picture.')
}

function lines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/).filter(Boolean), out: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? line + ' ' + word : word
    if (line && ctx.measureText(next).width > maxWidth) { out.push(line); line = word } else line = next
  }
  if (line) out.push(line)
  return out
}
// Largest font size (in steps) at which the wrapped text fits both width and a line budget.
function fit(ctx: CanvasRenderingContext2D, text: string, weight: string, family: string, max: number, min: number, width: number, maxLines: number) {
  for (let size = max; size >= min; size -= 6) {
    ctx.font = `${weight} ${size}px ${family}`
    const wrapped = lines(ctx, text, width)
    if (wrapped.length <= maxLines && wrapped.every(l => ctx.measureText(l).width <= width)) return { size, wrapped }
  }
  ctx.font = `${weight} ${min}px ${family}`
  return { size: min, wrapped: lines(ctx, text, width).slice(0, maxLines) }
}

export type CardSpec = { kind: 'number' | 'text' | 'emoji' | 'card' | 'qr'; label: string; description?: string; qrTarget?: string }

// Draws a 1200 × 630 card and returns it as a PNG data URL, the size link-preview cards expect.
export async function renderCard(spec: CardSpec): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_W; canvas.height = CARD_H
  const g = canvas.getContext('2d')!
  g.textAlign = 'center'; g.textBaseline = 'middle'
  if (spec.kind === 'qr') {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, CARD_W, CARD_H)
    const svg = await buildSvg(spec.qrTarget || location.origin, { fg: '#111827', bg: '#ffffff', ec: 'M', dots: 'square', margin: 2 })
    const image = new Image()
    image.src = await svgToPng(svg, 600)
    await image.decode()
    const size = spec.label ? 500 : 560, top = spec.label ? 24 : 35
    g.imageSmoothingEnabled = false
    g.drawImage(image, (CARD_W - size) / 2, top, size, size)
    if (spec.label) {
      g.fillStyle = '#111827'
      const { wrapped } = fit(g, spec.label, '700', SANS, 44, 24, 1000, 1)
      g.fillText(wrapped[0] ?? '', CARD_W / 2, 580)
    }
    return canvas.toDataURL('image/png')
  }
  const gradient = g.createLinearGradient(0, 0, CARD_W, CARD_H)
  gradient.addColorStop(0, '#2f6bff'); gradient.addColorStop(1, '#17389a')
  g.fillStyle = gradient; g.fillRect(0, 0, CARD_W, CARD_H)
  g.fillStyle = '#ffffff'
  if (spec.kind === 'emoji') {
    let size = 400
    g.font = `${size}px ${EMOJI}`
    while (size > 80 && g.measureText(spec.label).width > 1000) { size -= 20; g.font = `${size}px ${EMOJI}` }
    g.fillText(spec.label, CARD_W / 2, CARD_H / 2 + 20)
  } else if (spec.kind === 'number') {
    const { wrapped } = fit(g, spec.label, '800', SANS, 360, 90, 1040, 1)
    g.fillText(wrapped[0] ?? '', CARD_W / 2, CARD_H / 2 + 10)
  } else if (spec.kind === 'text') {
    const { size, wrapped } = fit(g, spec.label, '800', SANS, 150, 54, 1000, 4)
    const step = size * 1.18, top = CARD_H / 2 - ((wrapped.length - 1) * step) / 2
    wrapped.forEach((line, i) => g.fillText(line, CARD_W / 2, top + i * step))
  } else {
    const title = fit(g, spec.label, '800', SANS, 110, 52, 1000, 3)
    const desc = spec.description ? fit(g, spec.description, '500', SANS, 44, 28, 1000, 3) : { size: 0, wrapped: [] as string[] }
    const titleStep = title.size * 1.15, descStep = desc.size * 1.3
    const total = title.wrapped.length * titleStep + (desc.wrapped.length ? 36 + desc.wrapped.length * descStep : 0)
    let y = (CARD_H - total) / 2 + titleStep / 2
    g.font = `800 ${title.size}px ${SANS}`
    for (const line of title.wrapped) { g.fillText(line, CARD_W / 2, y); y += titleStep }
    if (desc.wrapped.length) {
      y += 36 - titleStep / 2 + descStep / 2
      g.font = `500 ${desc.size}px ${SANS}`; g.fillStyle = 'rgba(255,255,255,.88)'
      for (const line of desc.wrapped) { g.fillText(line, CARD_W / 2, y); y += descStep }
    }
  }
  return canvas.toDataURL('image/png')
}
