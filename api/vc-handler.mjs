import { createClient } from '@libsql/client/web'
import { createHandler } from '../server/vercel.mjs'
import { libsqlAdapter } from '../server/libsql-d1.mjs'

let adapter
export default createHandler(() => {
  if (!adapter) {
    const url = process.env.TURSO_DATABASE_URL
    if (!url) throw new Error('TURSO_DATABASE_URL is not set')
    adapter = libsqlAdapter(createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN }))
  }
  return adapter
})
