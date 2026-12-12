import { createServer } from 'vite'

export default async function setup() {
  process.env.LINK_TEST_DB = 'memory'
  const server = await createServer({server:{host:'127.0.0.1',port:5176,strictPort:true}})
  await server.listen()
  return () => server.close()
}
