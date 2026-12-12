// Types for the validators the browser reuses from media.mjs.
export const MAX_IMAGE_BYTES: number
export type MediaKind = 'image' | 'number' | 'text' | 'emoji' | 'qr' | 'card'
export function cleanContent(input: { kind?: string; label?: unknown; description?: unknown }): { kind: MediaKind; label: string; description: string }
