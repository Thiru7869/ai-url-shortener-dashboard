import { brand } from '../config'

export interface Destination { label: string; url: string; expiry?: number | null }
export interface LinkRecord {
  fallback?: string | null; alias: string; destinations: Destination[]; created: number
  expiry: number | null; limit: number | null; opens: number; paused: boolean
  media?: { kind: 'image' | 'number' | 'text' | 'emoji' | 'qr' | 'card'; label: string; description: string; version: number } | null
}
export function records(): LinkRecord[] {
  const raw = localStorage.getItem(brand.storageKey)
  return raw ? JSON.parse(raw) : []
}
export function save(list: LinkRecord[]) {
  localStorage.setItem(brand.storageKey, JSON.stringify(list))
}
export function normalizeUrl(value: string) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
    throw new Error('Enter a full http or https destination without credentials.')
  }
  return url.href
}
export function status(link: LinkRecord) {
  if (link.paused) return 'Paused'
  if (link.expiry && Date.now() >= link.expiry) return 'Expired'
  if (link.limit && link.opens >= link.limit) return 'Limit reached'
  return 'Active'
}
export function linkUrl(alias: string) {
  return location.origin + '/' + encodeURIComponent(alias)
}
export function randomAlias() {
  return crypto.randomUUID().slice(0, 8)
}
// A pronounceable one-word suggestion such as "kamoru".
export function readableAlias(length = 6) {
  const consonants = 'bcdfghjklmnprstvz', vowels = 'aeiou'
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), (n, i) => i % 2 ? vowels[n % vowels.length] : consonants[n % consonants.length]).join('')
}
