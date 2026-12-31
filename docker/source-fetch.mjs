import { get } from 'node:https'
import { lookup } from 'node:dns/promises'
import { isIP, isIPv4, BlockList } from 'node:net'
import { pipeline } from 'node:stream'
import { createGunzip } from 'node:zlib'

// Only configured CMS and live hosts use the optional domestic resolver.
const denied=new BlockList()
for(const [network,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
  ['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],
  ['203.0.113.0',24],['224.0.0.0',3]
])denied.addSubnet(network,bits)

export function publicAnswer(data){
  if(data?.Status!==0||!Array.isArray(data.Answer))return
  return data.Answer.find(a=>a?.type===1&&isIPv4(a.data)&&!denied.check(a.data))
}

const cache=new Map()
async function resolveIPv4(host){
  // Keep a single DNS budget even if the first resolver is unavailable.
  const budget=AbortSignal.timeout(1300)
  for(const ip of ['1.12.12.12','223.5.5.5']){
    try{
      const response=await fetch('https://'+ip+'/resolve?type=A&name='+encodeURIComponent(host),{
        redirect:'error',signal:AbortSignal.any([budget,AbortSignal.timeout(650)])
      })
      if(!response.ok){await response.body?.cancel();continue}
      const answer=publicAnswer(await response.json())
      if(answer)return answer
    }catch{budget.throwIfAborted()}
  }
  throw Error('No public IPv4 address')
}

export async function resolveHost(host){
  const hit=cache.get(host)
  if(hit&&hit.expires>Date.now())return hit.promise
  const entry={expires:Date.now()+5000}
  entry.promise=(async()=>{
    const answer=await resolveIPv4(host)
    entry.expires=Date.now()+1000*Math.max(1,Math.min(Number(answer.TTL)||1,300))
    return answer.data
  })()
  if(cache.size>=256)cache.delete(cache.keys().next().value)
  cache.set(host,entry)
  return entry.promise
}

function connect(url,address,signal){
  // Retain the original hostname for SNI, certificate checks and HTTP Host.
  return new Promise((resolve,reject)=>{
    const req=get(url,{
      signal,family:4,lookup:(_host,_options,done)=>done(null,address,4),
      headers:{'accept-encoding':'gzip','user-agent':'node','accept':'application/json'}
    },res=>{
      const status=res.statusCode
      if(status<200||status>=300){
        res.destroy()
        reject(Error('HTTP '+status))
        return
      }
      // Preserve streaming limits in cmsRequest on the decompressed byte count.
      const remoteAddress=res.socket.remoteAddress
      const body=res.headers['content-encoding']?.toLowerCase()==='gzip'
        ?pipeline(res,createGunzip(),()=>{}) :res
      resolve({ok:true,status,body,remoteAddress})
    })
    req.on('error',reject)
    req.on('socket',socket=>{
      if(!socket.connecting)return
      const timer=setTimeout(()=>req.destroy(Error('TLS timeout')),2000)
      const clear=()=>clearTimeout(timer)
      socket.once('secureConnect',clear)
      req.once('close',clear)
    })
  })
}

// Subscription hosts are not local configuration. Pin a checked IPv4 for each
// connection, including the system resolver fallback, and never follow redirects.
export async function subscriptionFetch(url,signal){
  const host=url.hostname
  if(url.protocol!=='https:'||url.port||url.username||url.password||isIP(host))throw Error('Invalid subscription host')
  signal.throwIfAborted()
  if(process.env.LUMA_CN_DNS==='1'){
    try{
      const address=await resolveHost(host)
      return await connect(url,address,signal)
    }catch(error){
      signal.throwIfAborted()
      if(error.message.startsWith('HTTP '))throw error
      cache.delete(host)
    }
  }
  // A slow system lookup must not consume the backup request's time budget.
  let abort
  const timeout=new Promise((_,reject)=>{
    abort=()=>reject(signal.reason)
    signal.addEventListener('abort',abort,{once:true})
  })
  const answers=await Promise.race([lookup(host,{family:4,all:true}),timeout])
    .finally(()=>signal.removeEventListener('abort',abort))
  signal.throwIfAborted()
  const address=answers.find(a=>isIPv4(a.address)&&!denied.check(a.address))?.address
  if(!address)throw Error('No public IPv4 address')
  return connect(url,address,signal)
}

export async function sourceFetch(url,options){
  const host=url.hostname
  if(process.env.LUMA_CN_DNS!=='1'||url.protocol!=='https:'||isIP(host)||
    !host.includes('.')||host.startsWith('[')||/\.(localhost|local|lan|internal|home\.arpa)\.?$/i.test(host))
    return fetch(url,options)
  try{
    const address=await resolveHost(host)
    options.signal.throwIfAborted()
    return await connect(url,address,options.signal)
  }catch{
    options.signal.throwIfAborted()
    cache.delete(host)
    return fetch(url,options)
  }
}
