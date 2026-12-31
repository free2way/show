import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { basename, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sourceFetch, subscriptionFetch } from './docker/source-fetch.mjs'
import { live } from './docker/live.mjs'
import { currentVod, mergeSources, subscription, reviewed } from './docker/tvbox.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const media = resolve(root,'media')
const types={'.mp4':'video/mp4','.webm':'video/webm','.m4v':'video/mp4','.mov':'video/quicktime','.m3u8':'application/vnd.apple.mpegurl','.ts':'video/mp2t','.m4s':'video/iso.segment','.vtt':'text/vtt','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.webp':'image/webp','.woff2':'font/woff2'}
const mediaTypes=new Set(['.mp4','.webm','.m4v','.mov','.m3u8','.ts','.m4s','.vtt','.jpg','.jpeg','.png','.webp'])
const part = s => encodeURIComponent(s)
const mediaUrl = p => '/media/' + p.split('/').map(part).join('/')
const SEARCH_CACHE_TTL = 5 * 60 * 1000
const SEARCH_CACHE_MAX = 200
const searchCache = new Map()
export function clearSearchCache() { searchCache.clear() }
async function files(dir=media) {
  const entries = await readdir(dir,{withFileTypes:true}).catch(()=>[])
  const found=[]
  for (const e of entries) {
    if(e.name.startsWith('.') || e.isSymbolicLink()) continue
    const file=join(dir,e.name)
    if(e.isDirectory()) found.push(...await files(file))
    else if(e.isFile() && mediaTypes.has(extname(file).toLowerCase())) found.push(relative(media,file).split(sep).join('/'))
  }
  return found.sort((a,b)=>a.localeCompare(b,'zh',{numeric:true}))
}
let indexPromise, indexTime=0
async function mediaIndex(refresh=false){
  if(!indexPromise||Date.now()-indexTime>(refresh?1000:30000)){
    indexTime=Date.now()
    indexPromise=files().then(paths=>({allowed:new Set(paths),items:library(paths)}))
      .catch(err=>{indexPromise=undefined;throw err})
  }
  return indexPromise
}
export function library(paths) {
  const groups=new Map(),posters=new Map(),tracks=new Map()
  for(const file of paths){
    const ext=extname(file).toLowerCase()
    const stem=file.slice(0,-ext.length)
    if(['.jpg','.jpeg','.png','.webp'].includes(ext))posters.set(stem.toLowerCase(),mediaUrl(file))
    if(ext!=='.vtt')continue
    const url=mediaUrl(file)
    for(let i=stem.length;i>stem.lastIndexOf('/');i=stem.lastIndexOf('.',i-1)){
      const key=stem.slice(0,i).toLowerCase()
      if(!tracks.has(key))tracks.set(key,[])
      tracks.get(key).push({url,label:stem.slice(i+1)||'默认字幕'})
      if(i===0)break
    }
  }
  for (const p of paths.filter(p=>/\.(mp4|webm|m4v|mov|m3u8)$/i.test(p))) {
    const segs = p.split('/')
    const name=basename(p,extname(p))
    const group=segs.length>1?segs[0]:name
    const title=group.replace(/\s*[(（]\d{4}[)）]$/,'')
    const series=segs.length>1
    const key=group.toLowerCase()
    const poster=posters.get(key)||posters.get(key+'/poster')||posters.get(key+'/cover')||''
    const subtitles=tracks.get(p.slice(0,-extname(p).length).toLowerCase())||[]
    const epLabel = !series ? '正片' : segs.length > 2 ? [...segs.slice(1, -1), name].join(' · ') : name
    if(!groups.has(group))groups.set(group,{id:'disk:'+group,kind:series?'剧集':'电影',title,year:group.match(/[(（](\d{4})[)）]$/)?.[1]||'',tags:['本地'],poster,lines:[{name:'本地媒体库',episodes:[]}]})
    const episode={label:epLabel,url:mediaUrl(p)}
    if(subtitles.length)episode.subtitles=subtitles
    groups.get(group).lines[0].episodes.push(episode)
  }
  return [...groups.values()]
}
function http(url) {
  if(typeof url!=='string'||url.length>8192||/[\u0000-\u001f\\]/.test(url))return false
  try {const u=new URL(url);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password} catch {return false}
}
const clean = (s='')=>String(s).replace(/<[^>]*>|&nbsp;/g,' ').trim().slice(0,1500)
// Normalize provider spellings without treating languages or broad groups like 日韩 as countries.
const regionAliases=new Map()
const labels=['zh-CN','zh-TW','en'].map(locale=>new Intl.DisplayNames(locale,{type:'region',fallback:'none'}))
for(const a of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'){
  for(const b of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'){
    const code=a+b
    const name=({CN:'中国大陆',HK:'中国香港',TW:'中国台湾',MO:'中国澳门'})[code]||labels[0].of(code)
    if(!name||['ZZ','EU','UN','QO','EZ','XA','XB'].includes(code))continue
    for(const label of [code,name,...labels.map(d=>d.of(code))]){
      if(label)regionAliases.set(label.toLowerCase(),name)
    }
  }
}
for(const [name,aliases] of Object.entries({
  中国大陆:['大陆','内地','中国内地','中国大陸','中國大陸','中国','大陆地区','国产','中国内地地区','中国（大陆）','mainland china','prc'],
  中国香港:['香港','香港地区','香港特别行政区','中国香港特别行政区','hong kong'],
  中国澳门:['澳门','澳門','澳门特别行政区','macao','macau'],
  中国台湾:['台湾','臺灣','台灣','台湾地区','中国台灣','台湾省'],
  美国:['美利坚合众国','美國','usa','u.s.a.'],英国:['uk','英国本土'],韩国:['大韩民国','韩國','korea'],俄罗斯:['俄国'],澳大利亚:['澳洲']
})){
  for(const alias of aliases)regionAliases.set(alias,name)
}
const typeRegions={大陆综艺:'中国大陆',内地综艺:'中国大陆',国产综艺:'中国大陆',国产剧:'中国大陆',内地剧:'中国大陆',大陆剧:'中国大陆',国产动漫:'中国大陆',港剧:'中国香港',香港剧:'中国香港',台剧:'中国台湾',台湾剧:'中国台湾',韩剧:'韩国',韩国剧:'韩国',日本剧:'日本',日剧:'日本',日本动漫:'日本',美国剧:'美国',泰剧:'泰国',泰国剧:'泰国'}
function regionsOf(area,type){
  const result=new Set()
  for(const raw of clean(area).normalize('NFKC').toLowerCase().split(/[,，、/／|;；&+]+/)){
    const part=raw.trim().replace(/[(（](大陆|内地|香港|台湾|澳门)[)）]/g,'$1')
    const direct=regionAliases.get(part)
    if(direct)result.add(direct)
    else for(const word of part.split(/\s+/)){
      const value=regionAliases.get(word)
      if(value)result.add(value)
    }
  }
  if(!result.size&&Object.hasOwn(typeRegions,type))result.add(typeRegions[type])
  return [...result]
}
export function convert(row,source) {
  const type=clean(row.type_name),kind=classify(type)
  const names=String(row.vod_play_from||'').split('$$$')
  const lines=String(row.vod_play_url||'').split('$$$').map((line,i)=>({
    source:source.name,name:[source.name,clean(names[i])].filter(Boolean).join(' · '),
    episodes:line.split('#').map((ep,j)=>{
      const idx=ep.indexOf('$')
      return {label:(idx<0?'':clean(ep.slice(0,idx)))||'第 '+(j+1)+(kind==='综艺'?' 期':' 集'),url:ep.slice(idx+1).trim()}
    }).filter(x=>http(x.url)&&!/\.(?:x?html?|php|aspx?)$/i.test(new URL(x.url).pathname))
  })).filter(l=>l.episodes.length)
  const playable=lines.filter(l=>l.episodes.some(e=>/\.(m3u8|mp4|webm|mov|m4v)(?:[?#]|$)/i.test(e.url)))
  for(const line of lines){
    const [entry]=line.episodes
    if(line.episodes.length===1&&entry.label===clean(row.vod_name)&&kind==='电影')entry.label='正片'
  }
  const series=/连续剧|剧集|电视剧|剧$/.test(type)||lines.some(l=>l.episodes.length>1&&l.episodes.some(e=>/^(?:第\s*\d+\s*[集话期]|(?:s\d+)?ep?\d+|\d{1,3})$/i.test(e.label.trim())))
  return {regions:regionsOf(row.vod_area,type),douban:/^[1-9]\d{3,}$/.test(row.vod_douban_id)?String(row.vod_douban_id):undefined,id:'cms:'+source.id+':'+row.vod_id,title:clean(row.vod_name),kind:kind||(/动漫|动画/.test(type)?'动漫':/纪录|记录片/.test(type)?'纪录片':series?'剧集':'电影'),tags:[type].filter(Boolean),year:clean(row.vod_year),poster:http(row.vod_pic)?row.vod_pic:'',summary:clean(row.vod_content),cast:clean(row.vod_actor).split(/[,，、]/).filter(Boolean),director:[clean(row.vod_director)].filter(Boolean),lines:playable.length?playable:lines}
}
export function parseSources(config){
  let list
  if(Array.isArray(config))list=config
  else if(Array.isArray(config?.sites))list=config.sites.filter(s=>s&&Number(s.type)===1&&Number(s.searchable??1)!==0).map(s=>({name:s.name,url:s.api}))
  // PandaTv exports API endpoints as "api", LibreTV uses "url".
  else if(Array.isArray(config?.sources))list=config.sources.map(s=>
    s?.url || !s?.api ? s : {name:s.name,url:s.api,enabled:s.enabled,isAdult:s.isAdult}
  )
  else if(config?.api_site&&typeof config.api_site==='object')list=Object.entries(config.api_site).map(([key,s])=>({name:s?.name||key,url:s?.api,isAdult:s?.isAdult}))

  if(!Array.isArray(list))throw Error('不是受支持的片源配置')
  const unique=new Map()
  for(const source of list){
    if(!source?.name||source.isAdult||source.enabled===false||!http(source.url))continue
    const url=new URL(source.url)
    for(const key of ['ac','wd','pg'])url.searchParams.delete(key)
    if(url.username||url.password||/\/at\/xml/.test(url.pathname))continue
    url.hash=''
    url.searchParams.sort()
    const key=url.href.replace(/\/$/,'')
    if(!unique.has(key))unique.set(key,{name:String(source.name),url:url.href,...(source.browseOnly===true?{browseOnly:true}:{}),id:createHash('sha256').update(key).digest('hex').slice(0,16)})
  }
  return [...unique.values()]
}
async function readSources(file){
  try{return parseSources(JSON.parse(await readFile(join(root,file),'utf8')))}
  catch(e){if(e.code==='ENOENT')return [];throw Error('请检查 '+file+' 格式')}
}
function candidatesEnabled(){
  return process.env.LUMA_CANDIDATES!=='0'&&(!process.env.LUMA_PASSWORD||process.env.LUMA_CANDIDATES==='1')
}
// Keep browser opt-ins, saved IDs and open tabs valid when a domain rotates.
export function subscriptionSources(imported){
  return imported.map(site=>{
    const seed=reviewed.find(s=>s.key===site.key)
    const [identity]=parseSources([seed])
    return {...identity,url:site.url,backup:site.backup,subscribed:true}
  })
}
export async function sources(){
  const imported=await currentVod()
  const primary=mergeSources(await readSources('sources.json'),subscriptionSources(imported.filter(s=>!s.candidate)))
  if(!candidatesEnabled())return primary
  const extras=mergeSources(await readSources('sources.candidates.json'),subscriptionSources(imported.filter(s=>s.candidate)))
  return mergeSources(primary,extras.map(s=>({...s,candidate:true})))
}
export async function pingSource(source){
  const start=performance.now()
  try{
    if(source.subscribed){
      const body=await cmsRequest(source,{ac:'list',pg:1})
      return {id:source.id,name:source.name,ok:true,ms:Math.round(performance.now()-start),total:Number(body.total)||body.list.length}
    }
    const url=new URL(source.url)
    url.searchParams.set('ac','list')
    url.searchParams.set('pg','1')
    const res=await sourceFetch(url,{signal:AbortSignal.timeout(5000),redirect:'error'})
    let ms=Math.round(performance.now()-start)
    if(!res.ok)return {id:source.id,name:source.name,ok:false,ms,error:'HTTP '+res.status}
    if(!res.body)return {id:source.id,name:source.name,ok:false,ms,error:'空响应'}
    const decoded=new TextDecoder()
    let text='',bytes=0
    for await(const chunk of res.body){
      bytes+=chunk.length
      if(bytes>1_500_000)break
      text+=decoded.decode(chunk,{stream:true})
    }
    const body=JSON.parse(text+decoded.decode())
    ms=Math.round(performance.now()-start)
    if(!Array.isArray(body.list))return {id:source.id,name:source.name,ok:false,ms,error:'格式不兼容'}
    return {id:source.id,name:source.name,ok:true,ms,total:Number(body.total)||body.list.length}
  }catch(e){
    const ms=Math.round(performance.now()-start)
    return {id:source.id,name:source.name,ok:false,ms,error:e.name==='TimeoutError'?'连接超时':'无法连接'}
  }
}
const active=new Map(),pending=new Map()
async function limited(source,job){
  const n=active.get(source.url)||0
  if(n>=4||pending.size>=24)throw Error('busy')
  active.set(source.url,n+1)
  try{return await job()}finally{
    const left=active.get(source.url)-1
    if(left)active.set(source.url,left)
    else active.delete(source.url)
  }
}
function shared(key,source,job){
  if(pending.has(key))return pending.get(key)
  const promise=limited(source,job).finally(()=>pending.delete(key))
  pending.set(key,promise)
  return promise
}
export async function search(source,q,opts={}){
  const cacheKey=JSON.stringify([source.id,source.name,source.url,q.toLowerCase()])
  if(!opts.fresh){
    const cached=searchCache.get(cacheKey)
    if(cached&&Date.now()-cached.at<SEARCH_CACHE_TTL)return cached.items
    if(cached)searchCache.delete(cacheKey)
  }
  return shared(cacheKey,source,()=>loadSearch(source,q,cacheKey))
}
async function loadSearch(source,q,cacheKey){
  const body=await cmsRequest(source,{ac:'detail',wd:q})
  const items=body.list.slice(0,80).filter(r=>r&&typeof r==='object').map(r=>convert(r,source)).filter(x=>x.title&&x.lines.length)
  if(searchCache.size>=SEARCH_CACHE_MAX)searchCache.delete(searchCache.keys().next().value)
  searchCache.set(cacheKey,{at:Date.now(),items})
  return items
}
async function cmsRequest(source,params){
  if(!source.subscribed)return readCms(source.url,params,false,7500)
  return withBackup(source,(url,ms)=>readCms(url,params,true,ms))
}

export async function withBackup(source,request){
  if(!source.backup||source.backup===source.url)return request(source.url,7500)
  try{return await request(source.url,5000)}
  catch{return request(source.backup,4500)}
}

async function readCms(address,params,subscribed,ms){
  const url=new URL(address)
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,v)
  const signal=AbortSignal.timeout(ms)
  const res=subscribed?await subscriptionFetch(url,signal):await sourceFetch(url,{signal,redirect:'error'})
  if(!res.ok)throw Error('接口返回 '+res.status)
  if(!res.body)throw Error('接口返回空响应')
  const decoded=new TextDecoder()
  let text='',bytes=0
  for await(const chunk of res.body){
    bytes+=chunk.length
    if(bytes>5_000_000)throw Error('响应过大')
    text+=decoded.decode(chunk,{stream:true})
  }
  const body=JSON.parse(text+decoded.decode())
  if(!Array.isArray(body.list))throw Error('接口格式不兼容')
  return body
}

const browseCache=new Map()
async function cachedPage(source,key,ttl,load){
  const id=JSON.stringify(['browse',source.id,source.url,key])
  const hit=browseCache.get(id)
  if(hit&&Date.now()-hit.at<ttl)return hit.data
  return shared(id,source,async()=>{
    try{
      const data=await load()
      if(browseCache.size>=120)browseCache.delete(browseCache.keys().next().value)
      browseCache.set(id,{data,at:Date.now()})
      return data
    }catch(e){
      if(hit&&Date.now()-hit.at<3600000)return hit.data
      throw e
    }
  })
}
const genres={
  '电影':/^(动作|喜剧|科幻|剧情|爱情|恐怖|战争|惊悚|犯罪|悬疑|冒险|奇幻|家庭|历史|灾难|古装|西部|音乐|武侠|运动|传记)片?$/,
  '剧集':/^(国产|内地|大陆|香港|港澳|港|韩|韩国|日|日本|海外|泰国|泰|欧美|美国|台湾|台|英国|新加坡)剧$/,
  '动漫':/^(国产|中国|日韩|日本|欧美|港台|海外|大陆|韩国)?动漫$|^(动漫电影|动画片|动画电影)$/,
  '综艺':/^(?:(?:大陆|内地|国产|中国|港台|香港|台湾|日韩|日本|韩国|欧美|海外|其他|其它)?综艺(?:节目)?|真人秀|脱口秀)$/,
  '纪录片':/^纪[录实]片$|^记录片$/
}
function classify(name){
  return Object.keys(genres).find(k=>genres[k].test(name))
}
function forDisplay(row,source,kind){
  if(!row||!/^\d+$/.test(String(row.vod_id)))return
  const type=clean(row.type_name)
  const bucket=classify(type)
  if(!bucket||(kind!=='最新'&&bucket!==kind))return
  const film=convert(row,source)
  if(!film.title||/预告片|电影解说|影视解说|花絮|伦理|里番|成人|情色|写真|短剧|漫剧/.test(film.title))return
  film.kind=bucket
  film.updated=clean(row.vod_time).match(/^\d{4}-\d\d-\d\d(?: \d\d:\d\d:\d\d)?/)?.[0]||''
  const year=Number(film.year),now=new Date().getUTCFullYear()
  const running=bucket==='综艺'&&Number(film.updated.slice(0,4))===now
  if(year>now||kind==='最新'&&!running&&(!Number.isInteger(year)||year<now-1))return
  film.lines=film.lines.map(l=>({...l,episodes:l.episodes.filter(e=>/^https:\/\//i.test(e.url)&&/\.(?:m3u8|mp4|webm|m4v)$/i.test(new URL(e.url).pathname))})).filter(l=>l.episodes.length)
  if(!film.lines.length)return
  if(!film.poster.startsWith('https://'))film.poster=''
  return film
}
export async function browse(source,kind='最新',page=1,offset=0,genre=''){
  if(!['最新',...Object.keys(genres)].includes(kind)||!Number.isInteger(page)||page<1||page>5000||!Number.isInteger(offset)||offset<0||offset>1000||genre.length>24)throw Error('分类参数错误')
  let pg=page,typeId,options=[],rotation=1,choices=[]
  if(kind!=='最新'){
    const classes=await cachedPage(source,'classes',21600000,async()=>{
      const {class:types}=await cmsRequest(source,{ac:'list',pg:1})
      if(!Array.isArray(types))throw Error('未提供分类目录')
      return types.filter(t=>t&&/^[1-9]\d*$/.test(t.type_id)&&classify(clean(t.type_name)))
    })
    const all=classes.filter(t=>classify(clean(t.type_name))===kind)
    const typed=kind==='综艺'&&all.some(t=>clean(t.type_name)!=='综艺')?all.filter(t=>clean(t.type_name)!=='综艺'):all
    if(kind==='综艺'){
      // Providers use different IDs and ordering. Align categories before distributing the first page.
      const order=['大陆综艺','日韩综艺','港台综艺','欧美综艺']
      const rank=t=>{const i=order.indexOf(clean(t.type_name));return i<0?order.length:i}
      typed.sort((a,b)=>rank(a)-rank(b))
    }
    options=typed.map(t=>clean(t.type_name))
    choices=genre?typed.filter(t=>clean(t.type_name)===genre):typed
    if(!choices.length)return {items:[],more:false,options}
    rotation=choices.length
    typeId=choices[(page-1+offset)%rotation].type_id
    pg=Math.floor((page-1)/rotation)+1
  }
  const data=await cachedPage(source,[kind,typeId,pg],300000,async()=>{
    const body=await cmsRequest(source,{ac:'detail',pg,...(typeId?{t:typeId}:{})})
    const items=body.list.slice(0,40).map(row=>forDisplay(row,source,kind)).filter(Boolean)
    const pages=Number(body.pagecount)||Math.ceil(Number(body.total)/Math.max(1,Number(body.limit)||body.list.length))
    return {items,more:pages?pg<pages:body.list.length>0}
  })
  let more=data.more
  if(rotation>1&&!more){
    // Each subcategory has its own last page. Stop after all have been visited.
    more=choices.some((choice,i)=>{
      const pageInRound=(i-offset%rotation+rotation)%rotation
      if(pageInRound>(page-1)%rotation)return true
      const id=JSON.stringify(['browse',source.id,source.url,[kind,choice.type_id,pg]])
      return browseCache.get(id)?.data.more!==false
    })
  }
  return {...data,options,more:page<5000&&more}
}
async function sendFile(req,res,path,cacheControl) {
  const info=await stat(path).catch(()=>null)
  if(!info?.isFile()){res.writeHead(404).end();return}
  const size=info.size
  res.setHeader('Content-Type',types[extname(path).toLowerCase()]||'application/octet-stream')
  res.setHeader('Accept-Ranges','bytes')
  if(cacheControl)res.setHeader('Cache-Control',cacheControl)
  let start=0,end=size-1
  if(req.headers.range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
    if(m?.[1]){start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}
    else if(m?.[2])start=Math.max(0,size-Number(m[2]))
    else start=size
    if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+size}).end();return}
    res.setHeader('Content-Range',`bytes ${start}-${end}/${size}`)
    res.statusCode=206
  }
  res.setHeader('Content-Length',end-start+1)
  if(req.method==='HEAD'||!size){res.end();return}
  const stream=createReadStream(path,{start,end})
  stream.on('error',()=>res.destroy())
  res.on('close',()=>stream.destroy())
  stream.pipe(res)
}
const quotas=new Map()
function allowRequest(ip){
  const now=Date.now()
  if(quotas.size>=4096){
    for(const [k,v] of quotas)if(v.until<=now)quotas.delete(k)
    if(quotas.size>=4096&&!quotas.has(ip))return false
  }
  let quota=quotas.get(ip)
  if(!quota||quota.until<=now){
    quota={until:now+60000,count:0}
    quotas.set(ip,quota)
  }
  return ++quota.count<=120
}
const probe=source=>shared('ping:'+source.url,source,()=>pingSource(source))
export async function api(req,res,next){
  const json=(obj,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(obj))}
  try {
    const {pathname,searchParams}=new URL(req.url,'http://localhost')
    const isMedia=pathname.startsWith('/media/')
    const isApi=pathname.startsWith('/api/')
    if(!isMedia&&!isApi)return next()
    if(req.method!=='GET'&&req.method!=='HEAD')return json({error:'不支持的请求方法'},405)
    if(pathname==='/api/tvbox/tv.json')return json(subscription((await currentVod()).filter(s=>!s.candidate||candidatesEnabled())))
    if(pathname==='/api/live'||pathname.startsWith('/api/live/'))return await live(req,res,pathname,json)
    if(isMedia){
      let path
      try{path=decodeURIComponent(pathname.slice(7))}catch{return json({error:'无效路径'},400)}
      if(!(await mediaIndex()).allowed.has(path))return json({},404)
      const file=join(media,path)
      if(await realpath(file).catch(()=>null)!==file)return json({},404)
      return await sendFile(req,res,file,'private, no-store')
    }
    if(pathname==='/api/library')return json((await mediaIndex(searchParams.get('refresh')==='1')).items)
    if((pathname==='/api/search'||pathname==='/api/ping'||pathname==='/api/browse')&&!allowRequest(req.socket.remoteAddress))return json({error:'操作过于频繁，请稍后重试'},429)
    const list=await sources()
    if(pathname==='/api/sources')return json(list.map(({id,name,candidate,browseOnly})=>({id,name,candidate,browseOnly})))
    if(pathname==='/api/ping'){
      const id=searchParams.get('id')
      if(id){
        const target=list.find(x=>x.id===id)
        if(!target)return json({error:'片源不存在'},404)
        return json(await probe(target))
      }
      const results=[],primary=list.filter(s=>!s.candidate)
      if(primary.length>24)return json({error:'请指定单个片源测速'},400)
      for(let i=0;i<primary.length;i+=4)results.push(...await Promise.all(primary.slice(i,i+4).map(probe)))
      return json(results)
    }
    const source=list.find(x=>x.id===searchParams.get('id'))
    if(pathname==='/api/browse'&&source){
      const kind=searchParams.get('kind')||'最新'
      const page=Number(searchParams.get('pg')||1),offset=Number(searchParams.get('offset')||0)
      try{return json(await browse(source,kind,page,offset,searchParams.get('genre')||''))}
      catch(e){if(e.message==='分类参数错误')return json({error:e.message},400);throw e}
    }
    const q=searchParams.get('q')?.trim().slice(0,80)
    if(pathname!=='/api/search'||!source||source.browseOnly||!q)return json({},400)
    return json(await search(source,q,{fresh:searchParams.get('fresh')==='1'}))
  }catch(e){if(e.message==='busy')return json({error:'片源繁忙，请稍后重试'},503)
    json({error:e.name==='TimeoutError'?'请求超时':e.message.startsWith('请检查')?e.message:'片源暂不可用'},502)}
}
export function serve(distDir=resolve(root,'dist'),password=process.env.LUMA_PASSWORD,tls){
  const expected=password?Buffer.from('Basic '+Buffer.from('luma:'+password).toString('base64')):null
  const handle=(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Frame-Options','DENY')
    if(expected){
      const auth=Buffer.from(req.headers.authorization||'')
      if(auth.length!==expected.length||!timingSafeEqual(auth,expected)){
        return res.writeHead(401,{'WWW-Authenticate':'Basic realm="Luma", charset="UTF-8"','Cache-Control':'no-store'}).end()
      }
    }else if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
      ||!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host||'')
      ||req.headers['x-forwarded-for']||req.headers.forwarded){
      return res.writeHead(403).end()
    }
    return api(req,res,async()=>{
      if(req.method!=='GET'&&req.method!=='HEAD')return res.writeHead(405).end()
      try{
        const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname)
        const file=resolve(distDir,'.'+pathname)
        if(file!==distDir&&!file.startsWith(distDir+sep))return res.writeHead(404).end()
        if(file===distDir)return await sendFile(req,res,join(distDir,'index.html'),'no-cache')
        const info=await stat(file).catch(()=>null)
        if(info?.isFile()){
          const cache=pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':pathname.startsWith('/art/')?'public, max-age=86400':'no-cache'
          return await sendFile(req,res,file,cache)
        }
        if(!extname(pathname))return await sendFile(req,res,join(distDir,'index.html'),'no-cache')
        res.writeHead(404).end()
      }catch{res.writeHead(400).end()}
    })
  }
  return tls?createHttpsServer(tls,handle):createServer(handle)
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT||3000)
  const host=process.env.HOST||'127.0.0.1'
  if(!['127.0.0.1','localhost','::1'].includes(host)&&!process.env.LUMA_PASSWORD?.trim())throw Error('对外监听请先设置 LUMA_PASSWORD，并通过 HTTPS 反向代理访问')
  serve().listen(port,host,()=>console.log('流光 TV '+host+' 端口 '+port))
}
