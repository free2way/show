import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {api} from './server.mjs'
const localApi:typeof api=(req,res,next)=>{
  if(!['::1','127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress||'')){
    res.writeHead(403).end()
    return Promise.resolve()
  }
  return api(req,res,next)
}
export default defineConfig({
  plugins:[react(),{name:'luma-library',configureServer(server){
    server.middlewares.use(localApi)
  }, configurePreviewServer(server){server.middlewares.use(localApi)}}],
  build:{chunkSizeWarningLimit:650},
  server:{fs:{deny:['.env','.env.*','*.{crt,pem,key,p12}','**/.git/**','**/private/**','**/docker/data/**','**/sources.json','**/sources.candidates.json','**/docker/live-channels.mjs','**/media/**']}}
})
