// Validation for shareable content attached to a link (an image, number, text, emoji or a generated card).
// Everything here is pure so it can be tested without a database. Errors carry status 400.
export const MAX_IMAGE_BYTES = 400 * 1024
export const MAX_SIDE = 4096
export const kinds = ['image', 'number', 'text', 'emoji', 'qr', 'card']

const bad = message => Object.assign(new Error(message), { status: 400 })
const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/

function clean(value, max, label, required = false) {
  if (value === undefined || value === null || value === '') { if (required) throw bad(label + ' is required.'); return '' }
  if (typeof value !== 'string') throw bad(label + ' must be text.')
  const text = value.normalize('NFC').trim()
  if (required && !text) throw bad(label + ' is required.')
  if (CONTROL.test(text)) throw bad(label + ' contains characters that are not allowed.')
  if ([...text].length > max) throw bad(label + ' is too long (up to ' + max + ' characters).')
  return text
}

const emojiPart = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}]|[\u200d\ufe0f\u20e3]|[#*0-9]\ufe0f?\u20e3)+$/u
function emoji(value) {
  const text = clean(value, 32, 'Emoji', true)
  const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(s => s.segment)
  if (parts.length > 8 || parts.some(p => !emojiPart.test(p))) throw bad('Use between 1 and 8 emoji.')
  return text
}
function number(value) {
  const text = clean(value, 20, 'Number', true)
  if (!/^[+-]?\d[\d\s.,]*$/.test(text)) throw bad('Use digits only, with optional + - . , or spaces (up to 20 characters).')
  return text
}

// Returns { kind, label, description } or throws. The label is what the preview card shows as its title.
export function cleanContent(input) {
  const kind = input?.kind
  if (!kinds.includes(kind)) throw bad('Choose image, number, text, emoji or a card.')
  const description = clean(input.description, 200, 'Description')
  let label
  if (kind === 'number') label = number(input.label)
  else if (kind === 'emoji') label = emoji(input.label)
  else if (kind === 'text') label = clean(input.label, 80, 'Text', true)
  else if (kind === 'card') label = clean(input.label, 80, 'Title', true)
  else label = clean(input.label, 80, 'Caption')
  return { kind, label, description }
}

const ascii = (u, from, to) => String.fromCharCode(...u.subarray(from, to))
// Identifies PNG, JPEG, GIF and WebP from their leading bytes (never from a declared type) and reads the size.
export function sniffImage(u) {
  const be32 = o => ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0
  if (u.length >= 24 && ascii(u, 1, 4) === 'PNG' && u[0] === 0x89 && u[4] === 0x0d && u[5] === 0x0a && u[6] === 0x1a && u[7] === 0x0a && ascii(u, 12, 16) === 'IHDR')
    return { mime: 'image/png', width: be32(16), height: be32(20) }
  if (u.length >= 10 && ascii(u, 0, 3) === 'GIF' && ['87a', '89a'].includes(ascii(u, 3, 6)))
    return { mime: 'image/gif', width: u[6] | (u[7] << 8), height: u[8] | (u[9] << 8) }
  if (u.length > 4 && u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) {
    let o = 2
    while (o + 9 < u.length) {
      if (u[o] !== 0xff) { o++; continue }
      const marker = u[o + 1]
      if (marker === 0xff) { o++; continue }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { o += 2; continue }
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { mime: 'image/jpeg', height: (u[o + 5] << 8) | u[o + 6], width: (u[o + 7] << 8) | u[o + 8] }
      o += 2 + ((u[o + 2] << 8) | u[o + 3])
    }
    return null
  }
  if (u.length >= 30 && ascii(u, 0, 4) === 'RIFF' && ascii(u, 8, 12) === 'WEBP') {
    const chunk = ascii(u, 12, 16)
    if (chunk === 'VP8 ' && u[23] === 0x9d && u[24] === 0x01 && u[25] === 0x2a) return { mime: 'image/webp', width: (u[26] | (u[27] << 8)) & 0x3fff, height: (u[28] | (u[29] << 8)) & 0x3fff }
    if (chunk === 'VP8L' && u[20] === 0x2f) return { mime: 'image/webp', width: 1 + (((u[22] & 0x3f) << 8) | u[21]), height: 1 + (((u[24] & 0x0f) << 10) | (u[23] << 2) | ((u[22] & 0xc0) >> 6)) }
    if (chunk === 'VP8X') return { mime: 'image/webp', width: 1 + (u[24] | (u[25] << 8) | (u[26] << 16)), height: 1 + (u[27] | (u[28] << 8) | (u[29] << 16)) }
  }
  return null
}

// Decodes and checks an uploaded image (base64 without a data: prefix). SVG and every other format are refused.
export function checkImage(b64) {
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) throw bad('The image data is not valid.')
  if (b64.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) throw Object.assign(new Error('The image is too large (up to ' + MAX_IMAGE_BYTES / 1024 + ' KB after resizing).'), { status: 413 })
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  if (bytes.length > MAX_IMAGE_BYTES) throw Object.assign(new Error('The image is too large (up to ' + MAX_IMAGE_BYTES / 1024 + ' KB after resizing).'), { status: 413 })
  const found = sniffImage(bytes)
  if (!found) throw bad('Use a PNG, JPEG, WebP or GIF image.')
  if (!(found.width >= 16 && found.height >= 16 && found.width <= MAX_SIDE && found.height <= MAX_SIDE)) throw bad('The image must be between 16 and ' + MAX_SIDE + ' pixels on each side.')
  return { ...found, bytes: bytes.length, data: b64 }
}
