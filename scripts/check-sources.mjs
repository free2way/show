import {readFile} from 'node:fs/promises'
import {parseSources,search} from '../server.mjs'
import {matches,merge,norm} from '../src/library.ts'

const files=process.argv.slice(2)
if(!files.length)files.push('sources.json')
const catalog=JSON.parse(await readFile(new URL('../src/catalog.json',import.meta.url),'utf8'))
const films=['movie693134','movie157336','movie129','movie335984','movie911430'].map(id=>catalog.find(f=>f.id===id))
const sources=new Map()
for(const file of files){
 const config=JSON.parse(await readFile(file,'utf8'))
 for(const source of parseSources(config))if(!source.browseOnly)sources.set(source.id,source)
}
if(!sources.size)throw Error('没有可检测的来源')
console.log('仅查询片目信息，不请求视频。样本为 '+films.map(f=>f.title).join('、'))
async function check(source){
 const times=[],misses=[]
 let exact=0,merged=0,secure=0,errors=0
 for(const film of films){
  const start=performance.now()
  try{
   const rows=await search(source,film.title)
   times.push(Math.round(performance.now()-start))
   const hits=rows.filter(f=>matches(f,film.title))
   const same=hits.filter(f=>norm(f.title)===norm(film.title)&&f.year===film.year)
   if(same.length)exact++
   if(same.some(f=>f.lines.some(l=>l.episodes.some(e=>/^https:.*\.(?:m3u8|mp4|webm|mov|m4v)(?:[?#]|$)/i.test(e.url)))))secure++
   if(merge([film,...hits])[0].lines?.length)merged++
   else misses.push(film.title)
  }catch{
   errors++
   if(errors===2&&!times.length)break
  }
 }
 times.sort((a,b)=>a-b)
 const mid=Math.floor(times.length/2)
 const median=times.length?Math.round((times[mid]+times[Math.floor((times.length-1)/2)])/2):'—'
 return {来源:source.name,响应:times.length,同名同年:exact,HTTPS候选:secure,自动合并:merged,中位毫秒:median,异常:errors,未合并:misses.join('、')}
}
const queue=[...sources.values()],rows=[]
for(let i=0;i<queue.length;i+=2)rows.push(...await Promise.all(queue.slice(i,i+2).map(check)))
console.table(rows)
if(rows.every(r=>!r.响应))process.exitCode=1
