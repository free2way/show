import http from 'node:http'
import https from 'node:https'
import { lookup } from 'node:dns/promises'
import { isIPv4 } from 'node:net'
import { randomUUID } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { publicAnswer, resolveHost } from './source-fetch.mjs'
import { channels } from './live-channels.mjs'

const catalog=channels.map(({id,name,group,lines})=>({id,name,group,lines:lines.length}))
const playlists=new Map()
for(const {id,lines} of channels){
  lines.forEach((url,i)=>playlists.set('/api/live/'+id+'/'+i+'.m3u8',new URL(url)))
}

// The browser can request only a configured playlist or a recently advertised segment.
const tickets=new Map()
const paths=new Map()
function ticket(url){
  const path=paths.get(url.href)||'/api/live/ts/'+randomUUID()+'.ts'
  tickets.delete(path)
  tickets.set(path,{url,expires:Date.now()+120000})
  paths.set(url.href,path)
  if(tickets.size>4096){
    const oldest=tickets.keys().next().value
    paths.delete(tickets.get(oldest).url.href)
    tickets.delete(oldest)
  }
  return path
}

function segmentUrl(line,base){
  const url=new URL(line,base)
  const same=url.origin===base.origin&&url.pathname.startsWith(new URL('.',base).pathname)&&url.pathname.endsWith('.ts')
  if(!same||url.username||url.password||url.href.length>4096||/%2f|%5c/i.test(url.pathname))
    throw Error('Unexpected segment')
  return url
}

// These sources are plain MPEG-TS media playlists. Drop comments and reject any
// unsupported tags (including nested playlists, key, map and external URI tags).
export function rewriteLive(text,base){
  const lines=text.trim().split(/\r?\n/).map(line=>line.trim())
  if(lines.shift()!=='#EXTM3U')throw Error('Invalid playlist')
  let pending=false,count=0
  const output=['#EXTM3U']
  for(const line of lines){
    if(!line)continue
    if(line.startsWith('#')){
      if(/^#EXTINF:\d+(\.\d+)?(?:,|$)/.test(line)){
        if(pending)throw Error('Missing segment')
        pending=true
        output.push(line.split(',')[0]+',')
      }else if(/^#EXT-X-(?:(?:VERSION|TARGETDURATION|MEDIA-SEQUENCE|DISCONTINUITY-SEQUENCE):\d+|DISCONTINUITY|INDEPENDENT-SEGMENTS|ALLOW-CACHE:(?:YES|NO)|PROGRAM-DATE-TIME:[0-9T:.Z+-]+)$/.test(line)){
        output.push(line)
      }else if(line.startsWith('#EXT'))throw Error('Unsupported tag')
    }else{
      if(!pending||++count>64)throw Error('Invalid segment')
      pending=false
      output.push(segmentUrl(line,base))
    }
  }
  if(pending||!count)throw Error('Empty playlist')
  return output.map(entry=>typeof entry==='string'?entry:ticket(entry)).join('\n')+'\n'
}

async function upstream(url,signal){
  const host=url.hostname
  const address=isIPv4(host)?host:process.env.LUMA_CN_DNS==='1'
    ?await resolveHost(host):(await lookup(host,{family:4})).address
  if(!publicAnswer({Status:0,Answer:[{type:1,data:address}]}))throw Error('Unsafe address')
  signal.throwIfAborted()
  const client=url.protocol==='https:'?https:http
  // Pin the validated address. Do not follow redirects or forward credentials.
  return new Promise((resolve,reject)=>{
    client.get(url,{signal,family:4,lookup:(_host,_opts,cb)=>cb(null,address,4)},response=>{
      if(response.statusCode===200)return resolve(response)
      response.destroy()
      reject(Error('Live upstream unavailable'))
    }).on('error',reject)
  })
}

async function* transportStream(body){
  let size=0,first=Buffer.alloc(0)
  for await(const bytes of body){
    size+=bytes.length
    if(size>20*1024*1024)throw Error('Oversized segment')
    if(first){
      first=Buffer.concat([first,bytes])
      if(first.length<377)continue
      if(first[0]!==71||first[188]!==71||first[376]!==71)throw Error('Invalid transport stream')
      yield first
      first=null
    }else yield bytes
  }
  if(first)throw Error('Missing transport stream')
}

export async function live(req,res,path,json){
  if(path==='/api/live')return json(catalog)
  const base=playlists.get(path)
  const part=tickets.get(path)
  if(!base&&(!part||part.expires<Date.now()))return json({},404)
  const abort=new AbortController()
  res.once('close',()=>abort.abort())
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(base?5000:15000)])
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('Content-Type',base?'application/vnd.apple.mpegurl':'video/mp2t')
  if(req.method==='HEAD')return res.end()
  try{
    const body=await upstream(base||part.url,signal)
    if(!base)return await pipeline(transportStream(body),res,{signal})
    let text=''
    body.setEncoding('utf8')
    for await(const chunk of body){
      text+=chunk
      if(text.length>65536)throw Error('Oversized playlist')
    }
    res.end(rewriteLive(text,base))
  }catch{
    if(!res.destroyed&&!res.headersSent)return json({error:'直播线路暂不可用'},502)
    res.destroy()
  }
}
