// Run against trusted, authorized sources. Logs contain no media URLs or access tokens.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { parseSources, search } from '../server.mjs'
import { merge } from '../src/library.ts'

const [file,...titles]=process.argv.slice(2)
if(!file||!titles.length) throw Error('用法：npm run benchmark -- sources.json 片名 [片名...]')
const sources=parseSources(JSON.parse(await readFile(file,'utf8'))).filter(s=>!s.browseOnly)
if(!sources.length)throw Error('缺少可搜索的片源')
const catalog=JSON.parse(await readFile(new URL('../src/catalog.json',import.meta.url),'utf8'))
const films=titles.map(title=>{
  const film=catalog.find(f=>f.title===title)
  if(!film)throw Error('请使用内置片库中的片名：'+title)
  return {...film,lines:[]}
})
const hlsFile=fileURLToPath(new URL('../node_modules/hls.js/dist/hls.min.js',import.meta.url))
const rounds=Math.max(1,Math.min(5,parseInt(process.env.ROUNDS)||1))
const parallel=Math.max(1,Math.min(4,parseInt(process.env.PARALLEL)||2))
const server=createServer((req,res)=>{
  res.writeHead(200,{'content-type':'text/html; charset=UTF-8'})
  res.end('<video muted playsinline></video>')
})
async function probe(browser,source,film,round){
  const result={round,name:source.name,title:film.title}
  let page
  try{
    const t=performance.now()
    const movies=await search(source,film.title,{fresh:true})
    result.searchMs=Math.round(performance.now()-t)
    const matched=merge([film,...movies])[0]
    const url=matched.lines?.flatMap(line=>line.episodes.slice(0,1)).find(e=>/^https:\/\/[^/]+\/.*\.(m3u8|mp4|webm|mov|m4v)(?:[?#]|$)/i.test(e.url))?.url
    if(!url)return {...result,status:'no-match'}
    page=await browser.newPage()
    await page.goto('http://127.0.0.1:'+server.address().port)
    await page.addScriptTag({path:hlsFile})
    const state=await page.evaluate(url=>new Promise(resolve=>{
      const v=document.querySelector('video')
      let stage='start',deadline,closed=false,first,seekAt,target,waits=0
      const sample={}
      const finish=status=>{
        if(closed)return
        closed=true
        clearTimeout(deadline)
        v.pause()
        resolve({...sample,waits,status})
      }
      const limit=ms=>{
        clearTimeout(deadline)
        deadline=setTimeout(()=>finish(stage+'-timeout'),ms)
      }
      v.onerror=()=>finish('video-error')
      v.onwaiting=()=>{if(stage==='play')waits++}
      const started=performance.now()
      function frame(now,meta){
        if(closed)return
        if(stage==='start'){
          first=meta.mediaTime
          sample.firstMs=Math.round(now-started)
          sample.width=v.videoWidth
          sample.duration=Math.round(v.duration)||0
          stage='play'
          limit(7500)
        }else if(stage==='play'&&meta.mediaTime>=first+3){
          if(!Number.isFinite(v.duration)||v.duration<90)return finish('no-seek')
          target=Math.floor(v.duration*.33)
          stage='seek'
          seekAt=performance.now()
          limit(8000)
          v.currentTime=target
        }else if(stage==='seek'&&!v.seeking&&meta.mediaTime>=target-.2){
          sample.seekMs=Math.round(now-seekAt)
          stage='resume'
          limit(5000)
        }else if(stage==='resume'&&meta.mediaTime>=target+1.5){
          return finish('passed')
        }
        v.requestVideoFrameCallback(frame)
      }
      v.requestVideoFrameCallback(frame)
      limit(12000)
      if(/\.m3u8($|[?#])/i.test(url)){
        const h=new Hls({maxBufferLength:8,maxMaxBufferLength:12})
        h.on(Hls.Events.ERROR,(_,err)=>{if(err.fatal)finish(err.details)})
        h.loadSource(url)
        h.attachMedia(v)
      }else v.src=url
      v.play().catch(()=>finish('play-rejected'))
    }),url)
    const runtime=film.runtime||''
    const expected=3600*Number(runtime.match(/(\d+)\s*小时/)?.[1]||0)+60*Number(runtime.match(/(\d+)\s*分钟/)?.[1]||0)
    if(state.status==='passed'&&expected>=3600&&Math.abs(state.duration-expected)>expected*.15)
      state.status='duration-mismatch'
    return {...result,...state}
  }catch(e){
    return {...result,status:page?'browser-error':'search-error',error:e.name}
  }finally{await page?.close()}
}
let browser
try{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--mute-audio']})
  for(let n=1;n<=rounds;n++){
    for(const film of films){
      const queue=n%2?[...sources]:[...sources].reverse()
      async function work(){
        while(queue.length)console.log(JSON.stringify(await probe(browser,queue.shift(),film,n)))
      }
      await Promise.all(Array.from({length:parallel},work))
    }
  }
}finally{await browser?.close();server.close()}
