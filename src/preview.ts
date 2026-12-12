// Local, network-free checks on a destination address. Nothing here fetches the destination.
export type Check = { level: 'ok' | 'warn'; text: string }
export type Inspection = { host: string; display: string; checks: Check[] }

const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at'])

export function shorten(text: string, max = 56) {
  if (text.length <= max) return text
  const head = Math.ceil((max - 1) * 0.65), tail = max - 1 - head
  return text.slice(0, head) + '…' + text.slice(text.length - tail)
}

export function inspect(raw: string, selfHost = ''): Inspection | null {
  let url: URL
  try { url = new URL(raw) } catch { return null }
  if (!['http:', 'https:'].includes(url.protocol)) return null
  const host = url.hostname.replace(/^www\./, '')
  const checks: Check[] = []
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname) || url.hostname.includes(':')
  if (url.protocol === 'https:') checks.push({ level: 'ok', text: 'Encrypted connection (HTTPS)' })
  else checks.push({ level: 'warn', text: 'Not encrypted (HTTP). Visitors may see a browser warning.' })
  if (isIp) checks.push({ level: 'warn', text: 'Points to an IP address rather than a named site.' })
  else if (url.hostname.split('.').some(label => label.startsWith('xn--'))) checks.push({ level: 'warn', text: 'The domain uses international characters. Check it is not a look-alike.' })
  if (SHORTENERS.has(host)) checks.push({ level: 'warn', text: 'Already a short link, so visitors pass through two redirects.' })
  if (selfHost && url.host === selfHost) checks.push({ level: 'warn', text: 'Points back to this service.' })
  if (url.port) checks.push({ level: 'warn', text: 'Uses a non-standard port (' + url.port + ').' })
  if (raw.length > 300) checks.push({ level: 'warn', text: 'Very long address (' + raw.length + ' characters).' })
  if (checks.every(check => check.level === 'ok') && !isIp) checks.push({ level: 'ok', text: 'Named website' })
  return { host, display: shorten(url.host.replace(/^www\./, '') + (url.pathname === '/' ? '' : url.pathname) + url.search + url.hash), checks }
}

// A stable 0–5 colour index per host, used to tint the site tile.
export function tone(host: string) {
  let h = 0
  for (const ch of host) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h % 6
}
export const initial = (host: string) => (host.replace(/^www\./, '')[0] || '?').toUpperCase()
