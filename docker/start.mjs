import {readFileSync} from 'node:fs'
import {serve} from '../server.mjs'

const password=readFileSync('/run/luma/password','utf8').trim()
if(!password)throw Error('缺少流光 TV 访问口令')
const server=serve(undefined,password,{
  cert:readFileSync('/run/luma/server.crt'),
  key:readFileSync('/run/luma/server.key')
})
server.listen(3443,'0.0.0.0',()=>console.log('流光 TV HTTPS 已启动'))
process.once('SIGTERM',()=>{
  server.close()
  setTimeout(()=>server.closeAllConnections(),5000).unref()
})
