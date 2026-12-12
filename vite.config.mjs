import {defineConfig} from 'vite'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {Readable} from 'node:stream'
import {handle} from './server/service.mjs'
import {fromSqlite} from './server/ops-db.mjs'
import {migrate} from './server/migrate.mjs'
import {autoBackup} from './server/auto-backup.mjs'
import {prune} from './server/retention.mjs'
async function attach(server) {
 mkdirSync('.data',{recursive:true})
 const db=new DatabaseSync(process.env.LINK_TEST_DB==='memory'?':memory:':'.data/links.sqlite')
 await migrate(fromSqlite(db))
 const adapter={prepare(sql){const s=db.prepare(sql);return {first:()=>s.get(),all:()=>({results:s.all()}),bind(...args){return {first:()=>s.get(...args),run:()=>s.run(...args),all:()=>({results:s.all(...args)})}}}}}
 server.middlewares.use(async(req,res,next)=>{
  // API and redirect routes, plus bare short links (/Docs). Anything with a dot (files) or a Vite internal name goes to Vite.
  const bare=/^\/[^/?.@]+(\?.*)?$/.test(req.url) && !req.url.startsWith('/__')
  if(!bare && !/^\/(api|s|preview|go|health|media)(\/|\?|$)/.test(req.url))return next()
  try{
   const init={method:req.method,headers:req.headers}
   if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half'}
   const request=new Request(new URL(req.url,'http://'+req.headers.host),init)
   const response=await handle(request,adapter,(process.env.LINK_TEST_DB==='memory'&&req.headers['x-test-ip'])||req.socket.remoteAddress)
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()))
  }catch{res.writeHead(500);res.end('Request failed')}
 })
 let timer
 if(process.env.LINK_TEST_DB!=='memory'&&process.env.LINK_AUTO_BACKUP!=='off'){
  const backup=()=>autoBackup(fromSqlite(db)).then(async r=>{if(!r.skipped)console.log('[backup] saved',r.file);const gone=await prune(fromSqlite(db));if(Object.values(gone).some(Boolean))console.log('[retention] removed',gone)},e=>console.error('[backup] failed, retention skipped:',e.message))
  backup();timer=setInterval(backup,3_600_000);timer.unref()
 }
 server.httpServer?.once('close',()=>{clearInterval(timer);db.close()})
}
export default defineConfig({plugins:[{name:'links-api',configureServer:attach,configurePreviewServer:attach}],server:{fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/.data/**']}}})
