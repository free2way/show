import {mkdir,readFile,writeFile,rename} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {subscriptionFetch} from './source-fetch.mjs'
import {reviewed,published,subscription,endpoint,localVodDir} from './tvbox.mjs'

const dataDir=process.env.LUMA_VOD_DIR||(process.argv.includes('--local')?localVodDir:'/data')

const feeds=[
  'https://the1323.github.io/tvbox/tv.json',
  'https://raw.githubusercontent.com/the1323/tvbox/main/tv.json'
]
const hosts={
  changzhangm3u8:/^svip\d+\.czzyplay\.com$/,
  rym3u8:/^(cdn\d*|svip)\.ryi?play\d+\.com$/,
  iqym3u8:/^play\.ly166\.com:65$/,
  dym3u8:/^diyizybf\d+\.com$/,
  wsym3u8:/^v\d+\.wsyzym3u8\.com$/,
  wjwsym3u8:/^v\d+\.(gghhij|wujinwsym3u8)\.com$/,
  xiguam3u8:/^svip(\.xgplay\d+|\d+\.dibgrt)\.com$/
}
export function mediaAllowed(site,url){
  return url.protocol==='https:'&&!url.username&&!url.password&&
    hosts[site.key]?.test(url.host)===true
}

async function limited(response,limit){
  if(!response.ok||!response.body){
    response.body?.destroy?.()
    await response.body?.cancel?.()
    throw Error('HTTP '+response.status)
  }
  const chunks=[]
  let length=0
  for await(const part of response.body){
    length+=part.length
    if(length>limit)throw Error('oversize')
    chunks.push(part)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function upstream(){
  for(const url of feeds){
    try{
      const res=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:'error'})
      const {sites}=JSON.parse(await limited(res,512000))
      if(Array.isArray(sites)&&sites.length&&sites.length<=500)return sites
    }catch{}
  }
  throw Error('subscription unavailable')
}

async function checkManifest(site,raw){
  const signal=AbortSignal.timeout(8500)
  let url=new URL(raw)
  for(let i=0;i<5;i++){
    if(!mediaAllowed(site,url))return false
    const res=await fetch(url,{signal,redirect:'manual'})
    if([301,302,303,307,308].includes(res.status)){
      await res.body?.cancel()
      const next=res.headers.get('location')
      if(!next)return false
      url=new URL(next,url)
      continue
    }
    const body=(await limited(res,2000000)).trim()
    if(!body.startsWith('#EXTM3U'))return false
    const part=body.split(/\r?\n/).find(line=>line.trim()&&!line.startsWith('#'))
    if(!part)return false
    if(body.includes('#EXT-X-STREAM-INF')){
      url=new URL(part,url)
      continue
    }
    return body.includes('#EXTINF:')&&new URL(part,url).protocol==='https:'
  }
  return false
}

async function check(site){
  const url=new URL(site.url)
  url.searchParams.set('ac','detail')
  if(site.browseOnly)url.searchParams.set('pg','1')
  else url.searchParams.set('wd','流浪地球')
  const res=await subscriptionFetch(url,AbortSignal.timeout(8500))
  const {list}=JSON.parse(await limited(res,5000000))
  if(!Array.isArray(list))return false
  const samples=new Set()
  for(const item of list){
    if(!site.browseOnly&&item?.vod_name?.trim()!=='流浪地球')continue
    if(!item?.vod_id||!item?.vod_name||/预告|成人|伦理|写真|解说/.test(item.type_name+item.vod_name))continue
    for(const line of String(item.vod_play_url||'').split('$$$')){
      const first=line.split('#',1)[0]
      const raw=first.slice(first.indexOf('$')+1).trim()
      if(!/^https:\/\/.+\.m3u8(?:[?#]|$)/i.test(raw)||samples.has(raw))continue
      samples.add(raw)
      try{if(await checkManifest(site,raw))return true}catch{}
      if(samples.size>=3)return false
    }
  }
  return false
}

// Never send real searches to an untested replacement. Retain at most one
// independently checked alternative, preferring the previous primary.
export async function probeSite(local,sites,previous,probe=check){
  const matches=sites.filter(s=>s?.key===local.key)
  const entry=matches.length===1?matches[0]:undefined
  if(entry?.type!==1||Number(entry.searchable)!==Number(!local.browseOnly))
    return {key:local.key,ok:false,reason:'not-listed'}
  const target=endpoint(local,entry.api)
  const addresses=[...new Set([target,previous?.url||local.url,previous?.backup].filter(Boolean))]
  const healthy=[]
  for(const url of addresses){
    try{if(await probe({...local,url}))healthy.push(url)}catch{}
    if(healthy.length===2)break
  }
  const [url,backup]=healthy
  return {key:local.key,ok:!!url,url,backup,
    reason:!url?'probe-failed':!target?'invalid-address':url===target?'ok':'fallback'}
}

export function nextState(old,results,now=Date.now()){
  const prior=new Map(published(old,now).map(site=>[site.key,site]))
  const misses={},active=[],routes={}
  for(const {key,ok,url,backup} of results){
    const site=reviewed.find(s=>s.key===key)
    if(!site)continue
    const primary=ok&&endpoint(site,url===undefined?site.url:url)
    const alternate=endpoint(site,backup)
    misses[key]=primary?0:(old?.misses?.[key]||0)+1
    if(primary){
      routes[key]={url:primary,...(alternate&&alternate!==primary?{backup:alternate}:{})}
    }else if(misses[key]===1&&prior.has(key)){
      const previous=prior.get(key)
      routes[key]={url:previous.url,backup:previous.backup}
    }else continue
    active.push(key)
  }
  if(!active.some(key=>misses[key]===0))throw Error('no healthy sources')
  return {version:2,updated:now,active,misses,routes,results}
}

async function atomic(name,data){
  const path=join(dataDir,name)
  await writeFile(path+'.tmp',JSON.stringify(data,null,2)+'\n')
  await rename(path+'.tmp',path)
}

async function run(){
  await mkdir(dataDir,{recursive:true})
  const sites=await upstream()
  let old
  try{old=JSON.parse(await readFile(join(dataDir,'status.json'),'utf8'))}catch{}
  const prior=published(old)
  const results=[]
  for(const local of reviewed){
    const start=Date.now()
    const result=await probeSite(local,sites,prior.find(s=>s.key===local.key))
    console.log(local.key,result.reason,result.backup?'with-backup':'')
    results.push({...result,ms:Date.now()-start})
  }
  const state=nextState(old,results)
  await atomic('tv.json',subscription(published(state)))
  await atomic('status.json',state)
  console.log(new Date().toISOString(),'published',state.active.length)
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  for(;;){
    let hours=6
    try{await run()}catch(error){console.error('refresh failed:',error.message);hours=1}
    if(process.argv.includes('--once')){if(hours===1)process.exitCode=1;break}
    await wait(hours*3600000)
  }
}
