import {readFileSync} from 'node:fs'
import {get} from 'node:https'
import {once} from 'node:events'

const ca=readFileSync('/run/luma/server.crt')
const password=readFileSync('/run/luma/password','utf8').trim()
async function check(path){
  const request=get('https://127.0.0.1:3443'+path,{
    ca,auth:'luma:'+password,signal:AbortSignal.timeout(3500)
  })
  const [response]=await once(request,'response')
  if(response.statusCode!==200)throw Error('HTTP '+response.statusCode)
  let text=''
  for await(const chunk of response.setEncoding('utf8'))text+=chunk
  return text
}
if(!(await check('/')).includes('流光 TV')||!Array.isArray(JSON.parse(await check('/api/sources')))){
  throw Error('应用检查失败')
}
