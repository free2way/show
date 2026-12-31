import test from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error Shared plain JS module used by both containers.
import {reviewed,mergeSources,published,subscription,endpoint} from '../docker/tvbox.mjs'
// @ts-expect-error The updater runs directly in Node.
import {mediaAllowed,nextState,probeSite} from '../docker/vod-refresh.mjs'
import {parseSources,subscriptionSources,withBackup} from '../server.mjs'

test('订阅使用已审核地址，保留仅浏览标记，忽略未知来源和过期快照',()=>{
 const state={updated:100,active:['unknown','dym3u8','rym3u8'],url:'http://localhost/'}
 const real=published(state,101)
 assert.equal(real.length,2)
 const entries=parseSources(real)
 assert.ok(entries.find(s=>s.name==='第一资源')?.browseOnly)
 const config=subscription(real)
 assert.equal(config.sites[1].searchable,0)
 assert.equal(config.sites[0].searchable,1)
 assert.doesNotMatch(JSON.stringify(config),/localhost/)
 assert.deepEqual(published(state,100+73*3600000),[])
 assert.deepEqual(published(null),[])
})
test('原有来源优先，名称和地址分别去重',()=>{
 const existing=parseSources([{name:'原有',url:reviewed[0].url}])
 const more=parseSources([reviewed[0],{name:'原有',url:'https://example.org/'},reviewed[1]])
 assert.deepEqual(mergeSources(existing,more),[existing[0],more[2]])
})
test('单次检测波动保留上次可用源，连续两次下架，全部失败不覆盖',()=>{
 const first=[{key:'dym3u8',ok:true},{key:'rym3u8',ok:true}]
 const lost=[first[0],{key:'rym3u8',ok:false}]
 const initial=nextState({},first)
 const second=nextState(initial,lost)
 assert.deepEqual(second.active,initial.active)
 assert.deepEqual(nextState(second,lost).active,['dym3u8'])
 assert.deepEqual(nextState(undefined,lost).active,['dym3u8'])
 assert.throws(()=>nextState(initial,[{key:'dym3u8',ok:false}]))
})
test('自动复测只访问对应的 HTTPS 播放域名',()=>{
 const site={key:'dym3u8'}
 assert.equal(mediaAllowed(site,new URL('https://diyizybf2.com/a.m3u8')),true)
 for(const url of ['http://diyizybf2.com/','https://diyizybf2.com.evil.org/','https://127.0.0.1','https://example.com@diyizybf2.com','https://diyizybf2.com:8080'])
  assert.equal(mediaAllowed(site,new URL(url)),false)
})

const original=reviewed.find((site:{key:string})=>site.key==='rym3u8')
const newAddress='https://next.example.org/api.php/provide/vod'
const replacement={key:original.key,type:1,searchable:1,api:newAddress}
const other={key:'dym3u8',ok:true}

test('地址轮换保持原片源 ID，订阅只对外发布已验证的主地址',async()=>{
 const legacy={updated:0,active:[original.key]}
 const [before]=published(legacy,1)
 const calls:string[]=[]
 const result=await probeSite(original,[replacement],before,async(s:{url:string})=>{calls.push(s.url);return true})
 assert.deepEqual(calls,[newAddress,original.url])
 const [after]=published(nextState(legacy,[result],1),2)
 assert.equal(after.url,newAddress)
 assert.equal(after.backup,original.url)
 assert.equal(subscriptionSources([after])[0].id,parseSources([before])[0].id)
 assert.equal(subscription([after]).sites[0].api,newAddress)
 assert.ok(!JSON.stringify(subscription([after])).includes(original.url))
 assert.equal(mergeSources(parseSources([{name:'手动配置',url:newAddress}]),subscriptionSources([after])).length,1)
})
test('新地址失败保留旧域名，主源故障转备用，恢复后优先上游，失效备用移除',async()=>{
 const probe=(good:string[])=>async(s:{url:string})=>good.includes(s.url)
 const old=await probeSite(original,[replacement],original,probe([original.url]))
 assert.equal(old.reason,'fallback')
 assert.equal(old.url,original.url)
 const good=await probeSite(original,[replacement],old,probe([newAddress,original.url]))
 const fail=await probeSite(original,[replacement],good,probe([original.url]))
 assert.equal(fail.url,original.url)
 assert.equal(fail.backup,undefined)
 const back=await probeSite(original,[replacement],fail,probe([newAddress,original.url]))
 assert.equal(back.backup,original.url)
 const only=await probeSite(original,[replacement],back,probe([newAddress]))
 assert.equal(only.backup,undefined)
 const a=nextState({},[back,other],10)
 const first=nextState(a,[{key:original.key,ok:false},other],20)
 assert.equal(first.routes[original.key].url,newAddress)
 assert.equal(first.routes[original.key].backup,original.url)
 const last=nextState(first,[{key:original.key,ok:false},other],30)
 assert.equal(last.routes[original.key],undefined)
 assert.deepEqual(published(last,40).map((s:{key:string})=>s.key),[other.key])
})
test('未知来源、权限更改与危险域名不会被接入，快照二次校验',async()=>{
 for(const api of ['http://other.org','https://127.0.0.1','https://[::1]','https://user@other.org','https://x.local','https://x.org:9000','https://x.internal']){
  assert.equal(endpoint(original,api+'/api.php/provide/vod'),undefined)
 }
 for(const api of [newAddress+'?token=bad',newAddress+'#x',newAddress+'/bad']){
  const result=await probeSite(original,[{...replacement,api}],original,async(site:{url:string})=>site.url===original.url)
  assert.equal(result.url,original.url)
  assert.equal(result.reason,'invalid-address')
  assert.deepEqual(published({version:2,updated:100,active:[original.key],routes:{[original.key]:{url:api}}},101),[])
 }
 for(const entries of [[replacement,replacement],[{...replacement,searchable:0}],[{...replacement,key:'unknown'}],[{...replacement,type:3}]]){
  const result=await probeSite(original,entries,original,async()=>true)
  assert.equal(result.ok,false)
 }
})
test('请求失败只切一次备用，空结果不会触发重复搜索',async()=>{
 const source={url:newAddress,backup:original.url}
 const calls:string[]=[]
 const result=await withBackup(source,async url=>{
  calls.push(url)
  if(url===newAddress)throw new Error('timeout')
  return 'ok'
 })
 assert.equal(result,'ok')
 assert.deepEqual(calls,[newAddress,original.url])
 calls.length=0
 await withBackup(source,async url=>{calls.push(url);return {list:[]}})
 assert.deepEqual(calls,[newAddress])
 await assert.rejects(withBackup(source,async()=>{throw Error('offline')}),/offline/)
})
