import {readFile} from 'node:fs/promises'
import {isIP} from 'node:net'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

export const localVodDir=fileURLToPath(new URL('./data/',import.meta.url))

// The original addresses anchor source IDs, API paths and the first migration.
export const reviewed=[
  {"key":"changzhangm3u8","name":"厂长资源","url":"https://api.changzhang.tv/api.php/provide/vod/from/changzhangm3u8","browseOnly":false},
  {"key":"rym3u8","name":"如意资源","url":"https://cj.rytvapi.com/api.php/provide/vod","browseOnly":false},
  {"key":"dym3u8","name":"第一资源","url":"https://caiji.diyizy.net/api.php/provide/vod","browseOnly":true},
  {"key":"wjwsym3u8","name":"无尽无水印","url":"https://api.wujinwszy.net/api.php/provide/vod","browseOnly":true},
  {"key":"wsym3u8","name":"无水印资源","url":"https://api.wsyzy.net/api.php/provide/vod","browseOnly":true},
  {"key":"xiguam3u8","name":"西瓜资源","url":"https://caiji.xgzyapi.com/api.php/provide/vod/from/xiguam3u8","browseOnly":true},
  {"key":"iqym3u8","name":"爱奇艺资源","url":"https://www.iqiyizy.com/api.php/provide/vod","browseOnly":false,"candidate":true}
]

// Only the host can change. Recheck the snapshot at the web process boundary.
export function endpoint(site,raw){
  if(typeof raw!=='string'||raw.length>512)return
  try{
    const u=new URL(raw),path=new URL(site.url).pathname
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||
       u.pathname.replace(/\/$/,'')!==path||u.href!==raw||isIP(u.hostname)||
       !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(u.hostname)||
       /\.(local|localhost|lan|internal|arpa|home|onion)$/.test(u.hostname))return
    return u.origin+path
  }catch{return}
}

export function published(state,now=Date.now()){
  if(!Number.isFinite(state?.updated)||state.updated>now+60000||now-state.updated>72*3600000||
     !Array.isArray(state.active))return []
  return reviewed.flatMap(site=>{
    if(!state.active.includes(site.key))return []
    if(!state.version)return [site] // legacy key-only snapshot
    if(state.version!==2)return []
    const route=state.routes?.[site.key]
    const url=endpoint(site,route?.url),backup=endpoint(site,route?.backup)
    if(!url)return []
    return [{...site,url,...(backup&&backup!==url?{backup}:{})}]
  })
}

export async function currentVod(){
  const dirs=process.env.LUMA_VOD_DIR?[process.env.LUMA_VOD_DIR]:['/run/tvbox',localVodDir]
  for(const dir of dirs){
    try{
      return published(JSON.parse(await readFile(join(dir,'status.json'),'utf8')))
    }catch(error){
      if(error.code!=='ENOENT')return []
    }
  }
  return []
}

export function subscription(sources){
  return {spider:'',sites:sources.map(s=>({
    key:s.key,name:s.name+(s.browseOnly?'(仅浏览)':''),type:1,api:s.url,
    searchable:s.browseOnly?0:1,quickSearch:s.browseOnly?0:1,filterable:0,changeable:1
  }))}
}

export function mergeSources(primary,extra){
  const ids=new Set(primary.map(s=>s.id)),names=new Set(primary.map(s=>s.name))
  const urls=new Set(primary.map(s=>s.url?.replace(/\/$/,'')).filter(Boolean))
  const result=[...primary]
  for(const s of extra){
    const address=s.url?.replace(/\/$/,'')
    if(ids.has(s.id)||names.has(s.name)||urls.has(address))continue
    if(address)urls.add(address)
    result.push(s)
    ids.add(s.id)
    names.add(s.name)
  }
  return result
}
