import { handle } from './service.mjs'

// Builds the Vercel Function entry point. getDb() returns a D1-style adapter; it is called per request
// so a missing configuration fails that request instead of crashing at import time.
export function createHandler(getDb, env = process.env) {
  return {
    async fetch(request) {
      try {
        // Rebuild the public origin so same-origin checks compare against the address visitors use.
        const incoming = new URL(request.url)
        const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || incoming.host
        const proto = (request.headers.get('x-forwarded-proto') || 'https').split(',')[0].trim()
        const publicRequest = new Request(new URL(incoming.pathname + incoming.search, `${proto}://${host}`), request)
        const ip = request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
        return await handle(publicRequest, getDb(), ip, env.QUOTA_SECRET || '')
      } catch (error) {
        const requestId = crypto.randomUUID().slice(0, 8)
        console.error('[service]', JSON.stringify({ id: requestId, route: 'startup', status: 500, error: String(error.name || 'Error'), message: String(error.message || '').slice(0, 200) }))
        return Response.json({ error: 'Unable to complete this request.', requestId }, { status: 500, headers: { 'Cache-Control': 'no-store', 'X-Request-Id': requestId } })
      }
    }
  }
}
