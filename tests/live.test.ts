import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {serve} from '../server.mjs'
import {parseBackup} from '../src/library.ts'
// @ts-expect-error The container runs this module as plain JavaScript.
import {rewriteLive} from '../docker/live.mjs'

const base=new URL('https://stream.example.org/channel/live.m3u8')
test('直播清单规范化时长，仅保留本站短期分片路径',()=>{
 const text='#EXTM3U\r\n#EXT-X-MEDIA-SEQUENCE:42\r\n#EXTINF:10\r\none.ts?k=secret\r\n#EXTINF:5.2,Title\r\n/channel/two.ts'
 const out=rewriteLive(text,base)
 assert.equal(rewriteLive(text,base),out)
 assert.match(out,/#EXTINF:10,\n\/api\/live\/ts\/[a-f0-9-]+\.ts\n/)
 assert.ok(!/secret|stream\.example|Title|two\.ts/.test(out))
 assert.equal(out.match(/\/api\/live\/ts\//g).length,2)
})
test('直播拒绝跨域、越界路径、外部密钥、嵌套清单和无效分片',()=>{
 for(const bad of ['//127.0.0.1/file.ts','https://evil.example.org/file.ts','../file.ts','%2f..%2ffile.ts','other.m3u8','data:,a.ts','#EXT-X-KEY:METHOD=AES-128,URI="http://localhost/"\nreal.ts','#EXT-X-MAP:URI="/other"\nreal.ts','']){
  assert.throws(()=>rewriteLive('#EXTM3U\n#EXTINF:6,\n'+bad,base))
 }
})
test('直播沿用登录保护，频道目录隐藏上游地址，拒绝伪造的路径',async t=>{
 const s=serve(undefined,'test-live').listen(0,'127.0.0.1')
 await once(s,'listening')
 t.after(()=>{s.closeAllConnections();s.close()})
 const addr=s.address()
 assert.ok(addr&&typeof addr==='object')
 const api='http://127.0.0.1:'+addr.port+'/api/live'
 const headers={authorization:'Basic '+Buffer.from('luma:test-live').toString('base64')}
 assert.equal((await fetch(api)).status,401)
 const channels=await (await fetch(api,{headers})).json()
 assert.ok(channels.length>0)
 assert.equal(new Set(channels.map((c:{id:string})=>c.id)).size,channels.length)
 assert.doesNotMatch(JSON.stringify(channels),/https?:/)
 for(const c of channels){
  assert.ok(Number.isInteger(c.lines)&&c.lines>0)
  assert.match(c.id,/^tv\d+$/)
 }
 assert.equal((await fetch(api+'/ts/missing.ts',{headers})).status,404)
 assert.equal((await fetch(api+'/url?url=http://127.0.0.1',{headers})).status,404)
 assert.equal((await fetch(api+'/'+channels[0].id+'/0.m3u8',{headers,method:'HEAD'})).status,200)
 assert.equal((await fetch(api,{headers,method:'POST'})).status,405)
 assert.deepEqual(parseBackup('{"liveStars":["tv1"]}'),{liveStars:['tv1']})
 assert.throws(()=>parseBackup('{"liveStars":[1]}'))
})
