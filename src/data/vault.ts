// Links this browser has been asked to remember. Stores the private edit key in localStorage, so it is opt-out and clearable.
const listKey = 'link-desk.saved.v1', prefKey = 'link-desk.remember'
export type Saved = { alias: string; key: string; saved: number }

export function saved(): Saved[] {
  try { const raw = JSON.parse(localStorage.getItem(listKey) || '[]'); return Array.isArray(raw) ? raw.filter(x => x && typeof x.alias === 'string' && typeof x.key === 'string') : [] }
  catch { return [] }
}
function write(list: Saved[]) { try { localStorage.setItem(listKey, JSON.stringify(list)) } catch { /* Storage unavailable; links are simply not remembered. */ } }
export function remember(alias: string, key: string) {
  write([{ alias, key, saved: Date.now() }, ...saved().filter(item => item.alias !== alias)])
}
export function forget(alias: string) { write(saved().filter(item => item.alias !== alias)) }
export function forgetAll() { write([]) }
export function rememberEnabled() { try { return localStorage.getItem(prefKey) !== 'off' } catch { return true } }
export function setRememberEnabled(on: boolean) { try { localStorage.setItem(prefKey, on ? 'on' : 'off') } catch { /* Keep the choice for this visit only. */ } }

const fileFormat = 'url-shortener-device-links'
const aliasPattern = /^[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d_-]{1,80}$/u

export function exportVault() {
  return JSON.stringify({ format: fileFormat, version: 1, exported: new Date().toISOString(), links: saved().map(({ alias, key }) => ({ alias, key })) }, null, 1)
}
// Reads an exported file. Entries with an invalid alias or key shape are skipped and counted; the keys themselves are
// verified against the service when the dashboard loads them.
export function parseVaultFile(text: string): { entries: { alias: string; key: string }[]; skipped: number } {
  let data: any
  try { data = JSON.parse(text) } catch { throw new Error('This is not a valid links file.') }
  if (data?.format !== fileFormat || data.version !== 1 || !Array.isArray(data.links)) throw new Error('This is not a links file from this site.')
  const entries: { alias: string; key: string }[] = []
  let skipped = 0
  for (const item of data.links.slice(0, 1000)) {
    if (item && typeof item.alias === 'string' && typeof item.key === 'string' && aliasPattern.test(item.alias.normalize('NFC')) && item.key.length >= 16 && item.key.length <= 200) entries.push({ alias: item.alias.normalize('NFC'), key: item.key })
    else skipped++
  }
  return { entries, skipped }
}
