import type {Film,Line} from './library'

// Keep session measurements local. Source API latency does not measure video startup.
const stats=new Map<string,{ms:number,until:number}>()
export function noteStartup(line:Line,ms:number|null){
 if(!line.source)return
 const previous=stats.get(line.source)
 const score=ms===null?30000:previous&&previous.ms<30000?0.7*ms+0.3*previous.ms:ms
 stats.set(line.source,{ms:score,until:Date.now()+(ms===null?120000:1800000)})
}
export function orderLines(film:Film):Film{
 if(!film.lines||film.lines.length<2)return film
 const score=(line:Line)=>{
  if(!line.source)return -1
  const measure=stats.get(line.source)
  return measure&&measure.until>Date.now()?measure.ms:2600
 }
 return {...film,lines:[...film.lines].sort((a,b)=>score(a)-score(b))}
}
