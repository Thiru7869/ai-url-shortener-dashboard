import {handle} from './server/service.mjs'
export default {fetch(request,env){
 if(/^\/(api|s|preview|go|health)(\/|$)/.test(new URL(request.url).pathname))return handle(request,env.DB,request.headers.get('CF-Connecting-IP')||'unknown',env.QUOTA_SECRET)
 return env.ASSETS.fetch(request)
}}
