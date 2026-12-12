// QR rendering: builds the code as SVG from the module matrix so colour, dot shape and a centre logo are all ours to control.
import { normalizeUrl } from './data/links'

export type QrStyle = { fg: string; bg: string; ec: 'L' | 'M' | 'Q' | 'H'; dots: 'square' | 'rounded'; margin: number; logo?: string }
export const defaultStyle: QrStyle = { fg: '#111827', bg: '#ffffff', ec: 'M', dots: 'square', margin: 4 }
export const presets: { name: string; fg: string; bg: string }[] = [
  { name: 'Classic', fg: '#111827', bg: '#ffffff' },
  { name: 'Ocean', fg: '#14468f', bg: '#eef5ff' },
  { name: 'Forest', fg: '#14532d', bg: '#f0fdf4' },
  { name: 'Plum', fg: '#581c87', bg: '#faf5ff' },
  { name: 'Night', fg: '#f8fafc', bg: '#0f172a' }
]

const HEX = /^#[0-9a-f]{6}$/i
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
export function contrast(a: string, b: string) {
  if (!HEX.test(a) || !HEX.test(b)) return 1
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
// Returns a plain-language warning when the colours would make the code hard to scan, otherwise ''.
export function scanWarning(style: Pick<QrStyle, 'fg' | 'bg'>) {
  if (contrast(style.fg, style.bg) < 3) return 'Low contrast: many phones will not scan this. Pick a darker code on a lighter background.'
  if (luminance(style.fg) > luminance(style.bg)) return 'Light code on a dark background: some scanners cannot read inverted codes. Test it before printing.'
  return ''
}

const wifiEscape = (value: string) => value.replace(/([\\;,:"])/g, '\\$1')
export function wifiPayload(ssid: string, password: string, security: 'WPA' | 'WEP' | 'nopass', hidden = false) {
  if (!ssid.trim()) throw new Error('Enter the network name.')
  if (security !== 'nopass' && !password) throw new Error('Enter the Wi-Fi password, or choose “No password”.')
  return `WIFI:T:${security};S:${wifiEscape(ssid)};${security === 'nopass' ? '' : 'P:' + wifiEscape(password) + ';'}${hidden ? 'H:true;' : ''};`
}
const vEscape = (value: string) => value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
export function vcardPayload(card: { name: string; phone?: string; email?: string; org?: string; url?: string }) {
  if (!card.name.trim()) throw new Error('Enter a name for the contact.')
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + vEscape(card.name.trim())]
  if (card.org?.trim()) lines.push('ORG:' + vEscape(card.org.trim()))
  if (card.phone?.trim()) lines.push('TEL:' + vEscape(card.phone.trim()))
  if (card.email?.trim()) lines.push('EMAIL:' + vEscape(card.email.trim()))
  if (card.url?.trim()) lines.push('URL:' + normalizeUrl(card.url.trim()))
  lines.push('END:VCARD')
  return lines.join('\n')
}
export function textPayload(text: string) {
  const value = text.trim()
  if (!value) throw new Error('Enter some text.')
  if (value.length > 900) throw new Error('Keep the text under 900 characters so the code stays scannable.')
  return value
}

type Matrix = { size: number; get: (row: number, col: number) => number }
export function svgFromMatrix(matrix: Matrix, style: QrStyle) {
  const n = matrix.size, m = Math.max(0, Math.min(8, style.margin)), total = n + 2 * m
  const logoSpan = style.logo ? Math.floor(n * 0.22) | 1 : 0 // odd, so it centres on a module
  const lo = Math.floor((n - logoSpan) / 2), hi = lo + logoSpan
  const inFinder = (r: number, c: number) => (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8)
  const parts: string[] = []
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!matrix.get(r, c)) continue
    if (logoSpan && r >= lo - 1 && r <= hi && c >= lo - 1 && c <= hi) continue
    const x = c + m, y = r + m
    parts.push(style.dots === 'rounded' && !inFinder(r, c)
      ? `<rect x="${x + 0.06}" y="${y + 0.06}" width="0.88" height="0.88" rx="0.44"/>`
      : `<rect x="${x}" y="${y}" width="1.02" height="1.02"/>`)
  }
  let logo = ''
  if (style.logo) {
    const box = logoSpan + 1, at = lo + m - 0.5
    logo = `<rect x="${at}" y="${at}" width="${box}" height="${box}" rx="1.5" fill="${style.bg}"/><image href="${style.logo}" x="${at + 0.6}" y="${at + 0.6}" width="${box - 1.2}" height="${box - 1.2}" preserveAspectRatio="xMidYMid meet"/>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="${style.bg}"/><g fill="${style.fg}">${parts.join('')}</g>${logo}</svg>`
}

export async function buildSvg(text: string, style: QrStyle) {
  const { create } = await import('qrcode')
  const qr = create(text, { errorCorrectionLevel: style.logo ? 'H' : style.ec })
  return svgFromMatrix(qr.modules, style)
}
const svgUrl = (svg: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
export async function svgToPng(svg: string, size: number) {
  const img = new Image()
  img.src = svgUrl(svg)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(img, 0, 0, size, size)
  return canvas.toDataURL('image/png')
}

export type QrKind = 'link' | 'text' | 'wifi' | 'contact'
export const kinds: { id: QrKind; label: string }[] = [
  { id: 'link', label: 'Web link' }, { id: 'text', label: 'Text' }, { id: 'wifi', label: 'Wi-Fi' }, { id: 'contact', label: 'Contact' }
]

// Plain code used beside a created link: the same engine with default colours, as an image with download links.
export async function renderQr(target: string, area: HTMLElement) {
  const svg = await buildSvg(target, defaultStyle)
  const png = await svgToPng(svg, 768)
  area.innerHTML = `<div class="qr-output"><img width="160" height="160" src="${png}" alt="QR code for the destination"><div class="actions"><a download="link.png" href="${png}">Download PNG</a><a download="link.svg" href="${svgUrl(svg)}">Download SVG</a></div></div>`
}
