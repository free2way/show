import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error The container runs this standalone module as plain JavaScript.
import {publicAnswer,sourceFetch} from '../docker/source-fetch.mjs'

test('国内解析跳过 CNAME、回环、私网、虚拟地址和无效响应',()=>{
 const Answer=['127.0.0.2','10.0.0.1','172.16.0.1','192.168.100.1','198.18.1.48','169.254.169.254','0.0.0.0','255.255.255.255','invalid'].map(data=>({data,type:1}))
 assert.equal(publicAnswer({Status:0,Answer}),undefined)
 Answer.unshift({type:5,data:'cdn.example.org'})
 Answer.push({data:'1.1.1.1',type:1})
 assert.equal(publicAnswer({Status:0,Answer}).data,'1.1.1.1')
 assert.equal(publicAnswer({Status:3,Answer}),undefined)
})
test('不把内网目标发给外部解析器，公网源解析失败回退，保持原请求时限',async t=>{
 const old=process.env.LUMA_CN_DNS
 t.after(()=>{if(old===undefined)delete process.env.LUMA_CN_DNS;else process.env.LUMA_CN_DNS=old})
 process.env.LUMA_CN_DNS='1'
 const seen:string[]=[]
 const options={signal:AbortSignal.timeout(4000),redirect:'error'}
 t.mock.method(globalThis,'fetch',async (url:URL|string,opts:unknown)=>{
  seen.push(String(url))
  if(String(url).startsWith('https://1.12.12.12/'))throw Error('DNS offline')
  if(String(url).startsWith('https://223.5.5.5/'))return Response.json({Status:0,Answer:[{type:1,data:'127.0.0.2'}]})
  assert.equal(opts,options)
  return new Response('ok')
 })
 for(const host of ['media.lan','192.168.1.2','[::1]','localhost'])await sourceFetch(new URL('https://'+host+'/'),options)
 assert.equal(seen.length,4)
 await sourceFetch(new URL('https://example.org/?wd=test'),options)
 assert.equal(seen[4],'https://1.12.12.12/resolve?type=A&name=example.org')
 assert.equal(seen[5],'https://223.5.5.5/resolve?type=A&name=example.org')
 assert.equal(seen[6],'https://example.org/?wd=test')
})
