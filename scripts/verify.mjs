import {chromium} from 'playwright'
import {parseSources,search} from '../server.mjs'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {resolve} from 'node:path'
const file=process.argv[2]||'sources.json'
const terms=process.argv.slice(3)
if(!terms.length)terms.push('大雄兔')
const sources=parseSources(JSON.parse(await readFile(file,'utf8')))
const server=createServer((req,res)=>{
  res.writeHead(200,{'content-type':'text/html; charset=UTF-8'})
  res.end('<video playsinline muted></video>')
}).listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[·：: 。，\-]/g,'')
async function probe(browser,source,title){
 const start=performance.now()
 const result={source:source.name,title}
 let page
 try{
  const films=await search(source,title)
  result.ms=Math.round(performance.now()-start)
  const matched=films.filter(f=>norm(f.title).includes(norm(title)))
  result.hits=matched.length
  const film=matched.find(f=>norm(f.title)===norm(title))
  if(!film)return {...result,status:'未精确匹配'}
  const episode=film.lines[0].episodes[0]
  if(!/^https?:\/\//.test(episode.url))return {...result,status:'非直链'}
  result.year=film.year
  result.episodes=film.lines[0].episodes.length
  page=await browser.newPage()
  await page.goto(origin)
  await page.addScriptTag({path:resolve('node_modules/hls.js/dist/hls.min.js')})
  const state=await page.evaluate(url=>new Promise(done=>{
    const video=document.querySelector('video')
    const report=status=>done({status,size:video.videoWidth+'×'+video.videoHeight,seconds:Math.floor(video.duration)||0})
    setTimeout(()=>report('起播超时'),18000)
    video.onerror=()=>report('无法解码')
    video.ontimeupdate=()=>{if(video.currentTime>1&&video.videoWidth>0)report('已起播')}
    if(/\.m3u8(?:[?#]|$)/i.test(url)){
      const hls=new Hls({maxBufferLength:6})
      hls.on(Hls.Events.ERROR,(_,err)=>{if(err.fatal)report(err.details)})
      hls.loadSource(url)
      hls.attachMedia(video)
    }else video.src=url
    video.play().catch(()=>{})
  }),episode.url)
  return {...result,...state}
 }catch(e){return {...result,status:'检查失败 '+e.name}}
 finally{await page?.close()}
}
let browser
try{
 browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--mute-audio']})
 for(const term of terms){
  for(let k=0;k<sources.length;k+=3){
   const rows=await Promise.all(sources.slice(k,k+3).map(s=>probe(browser,s,term)))
   rows.forEach(r=>console.log(JSON.stringify(r)))
  }
 }
}finally{await browser?.close();server.close()}
