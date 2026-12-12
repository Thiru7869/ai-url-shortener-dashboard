// Cells that spreadsheets would evaluate as formulas are prefixed with an apostrophe.
const guard = (value: string) => /^[=+\-@\t\r]/.test(value) ? "'" + value : value

export function toCsv(rows: (string | number | null | undefined)[][]) {
  return rows.map(row => row.map(cell => {
    const text = guard(String(cell ?? ''))
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text
  }).join(',')).join('\r\n') + '\r\n'
}

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '')
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && cell === '') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(value => value.trim())) rows.push(row)
      row = []
    } else cell += c
  }
  row.push(cell)
  if (row.some(value => value.trim())) rows.push(row)
  return rows.map(r => r.map(value => value.trim()))
}

export type ImportRow = { url: string; alias: string; label: string }
// Accepts an optional header row; columns are url, alias, label (any order when a header is present).
export function importRows(input: string): ImportRow[] {
  const rows = parseCsv(input)
  const header = rows[0]?.map(h => h.toLowerCase())
  const named = !!header && header.includes('url')
  const index = (name: string, fallback: number) => named ? header!.indexOf(name) : fallback
  const [u, a, l] = [index('url', 0), index('alias', 1), index('label', 2)]
  return (named ? rows.slice(1) : rows).map(r => ({ url: r[u] ?? '', alias: (a >= 0 ? r[a] : '') ?? '', label: (l >= 0 ? r[l] : '') ?? '' }))
}
