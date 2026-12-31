export type SubtitleTrack={label:string,url:string}
export type Episode={label:string,url:string,subtitles?:SubtitleTrack[]}
export type Line={name:string,episodes:Episode[],source?:string}
export type Film={
 regions?:string[],updated?:string,douban?:string,id:string,title:string,kind:string,year:string,tags:string[],poster:string,
 rating?:number,summary?:string,cast?:string[],director?:string[],runtime?:string,
 original?:string,wide?:string,lines?:Line[],preview?:string,trailer?:string,store?:string
}
export type RecordEntry={film:Film,episode:number,line:number,position:number,duration:number,when:number,preview:boolean}
export type Source={id:string,name:string,candidate?:boolean,browseOnly?:boolean}
export type BackupData={
 version:number,
 exportedAt:string,
 list:Film[],
 custom:Film[],
 records:RecordEntry[],
 disabled:string[],
 liveStars?:string[],
 speed:number,
 auto:boolean,
 privacy:boolean
}
export const kinds=['电影','剧集','综艺','动漫','纪录片']
const popular=['中国大陆','中国香港','中国台湾','中国澳门','美国','日本','韩国','英国','法国','德国','泰国','印度','加拿大','意大利','西班牙','澳大利亚']
export const unassigned='未标注'
export function regionOptions(items:Film[],selected='',showCommon=false){
 const found=new Set(items.flatMap(f=>f.regions?.length?f.regions:[unassigned]))
 if(showCommon)for(const r of popular)found.add(r)
 if(selected)found.add(selected)
 return [...popular.filter(r=>found.has(r)),
  ...[...found].filter(r=>r!==unassigned&&!popular.includes(r)).sort((a,b)=>a.localeCompare(b,'zh')),
  ...(found.has(unassigned)?[unassigned]:[])]
}
export function inRegion(f:Film,region:string){
 return !region||(region===unassigned?!f.regions?.length:!!f.regions?.includes(region))
}
export const norm=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/[\s·：:，。、!？?\-]/g,'')
export function matches(f:Film,query:string){
 const info=[f.title,f.original,f.year,...f.cast||[],...f.director||[],...f.tags,...f.regions||[],f.kind].map(x=>norm(x||''))
 return query.trim().split(/\s+/).every(s=>info.some(p=>p.includes(norm(s))))
}
function mergeLines(base:Line[]|undefined,incoming:Line[]|undefined){
 const lines=[...base||[]]
 for(const line of incoming||[]){
  if(!lines.some(l=>l.episodes.length===line.episodes.length&&l.episodes.every((e,i)=>e.url===line.episodes[i].url)))lines.push(line)
 }
 return lines
}
export function merge(items:Film[]){
 // Prefer a catalog match over whichever provider happened to reply first.
 const known=new Map<string,Set<string>>()
 const anchors=new Map<string,Film>()
 const identity=(f:Film)=>[norm(f.title),f.kind,f.year].join('|')
 const localKeys=new Set(items.filter(f=>!f.id.startsWith('cms:')).map(identity))
 const quality=(f:Film)=>Number(!f.id.startsWith('cms:'))*4+Number(!!f.year)*2+Number(localKeys.has(identity(f)))
 for(const f of items){
  const tk=norm(f.title)+'|'+f.kind
  if(f.year){
   if(!known.has(tk))known.set(tk,new Set())
   known.get(tk)!.add(f.year)
  }
  if(!f.douban)continue
  const prev=anchors.get(f.douban)
  if(!prev||quality(f)>quality(prev)||(quality(f)===quality(prev)&&f.id<prev.id))anchors.set(f.douban,f)
 }
 const grouped=items.map(f=>{
  const first=f.douban?anchors.get(f.douban):undefined
  if(!first||first===f)return f
  // Do not silently turn a remake or a different type into an alternate line.
  if(f.kind!==first.kind||(f.year&&first.year&&Math.abs(+f.year- +first.year)>1))return f
  return {...f,title:first.title,year:first.year||f.year}
 })
 const result=new Map<string,Film>()
 for(const f of grouped){
  const tk=norm(f.title)+'|'+f.kind
  const years=known.get(tk)
  const year=f.year||(years?.size===1?[...years][0]:undefined)
  let key=tk+'|'+(year||f.douban||f.id)
  if(f.douban&&result.get(key)?.douban&&result.get(key)?.douban!==f.douban)key+='|'+f.douban
  const prev=result.get(key)
  if(!prev){
   result.set(key,f)
   continue
  }
  const lines=mergeLines(prev.lines,f.lines)
  result.set(key,{
   ...prev,
   updated:!prev.updated||f.updated&&f.updated>prev.updated?f.updated:prev.updated,
   tags:Array.from(new Set([...prev.tags,...f.tags])),
   regions:Array.from(new Set([...prev.regions||[],...f.regions||[]])),
   year:prev.year||f.year,
   douban:prev.douban||f.douban,
   poster:prev.poster||f.poster,
   wide:prev.wide||f.wide,
   summary:prev.summary||f.summary,
   rating:prev.rating??f.rating,
   runtime:prev.runtime||f.runtime,
   original:prev.original||f.original,
   cast:prev.cast?.length?prev.cast:f.cast,
   director:prev.director?.length?prev.director:f.director,
   preview:prev.preview||f.preview,
   trailer:prev.trailer||f.trailer,
   store:prev.store||f.store,
   lines
  })
 }
 return Array.from(result.values())
}
export function findRelatedSources(detail:Film,candidates:Film[]):Film[]{
 const existingUrls=new Set((detail.lines||[]).flatMap(l=>l.episodes.map(e=>e.url)))
 const targetTitle=norm(detail.title)
 const targetOriginal=detail.original?norm(detail.original):''
 const targetYear=Number(detail.year)||0
 const seen=new Set<string>()
 const scored:{film:Film,score:number}[]=[]
 for(const c of candidates){
  if(!c.lines?.length||c.id===detail.id)continue
  const hasNew=c.lines.some(l=>l.episodes.some(e=>!existingUrls.has(e.url)))
  if(!hasNew)continue
  if(seen.has(c.id))continue
  seen.add(c.id)
  const ct=norm(c.title)
  let score=0
  if(detail.douban&&c.douban===detail.douban)score+=100
  if(ct===targetTitle||(targetOriginal&&ct===targetOriginal))score+=50
  else if(ct.includes(targetTitle)||targetTitle.includes(ct))score+=25
  else continue
  if(c.kind===detail.kind)score+=10
  const cy=Number(c.year)||0
  if(targetYear&&cy){
   const diff=Math.abs(targetYear-cy)
   if(diff===0)score+=20
   else if(diff<=1)score+=12
   else if(diff<=2)score+=5
   else score-=15
  }
  if(score>0)scored.push({film:c,score})
 }
 return scored.sort((a,b)=>b.score-a.score).map(x=>x.film).slice(0,8)
}
export function mergeFeed(films:Film[]){
 const byId=new Map<string,Film>()
 for(const f of films){
  const prev=byId.get(f.id)
  if(!prev||(f.updated||'')>(prev.updated||''))byId.set(f.id,f)
 }
 return merge([...byId.values()]).map(f=>f.douban&&f.id.startsWith('cms:')?
  {...f,id:'feed:'+f.douban+':'+f.kind+':'+f.year}:f)
}
export function recentFirst(a:Film,b:Film){
 return (Number(b.year)||0)-(Number(a.year)||0)||(b.updated||'').localeCompare(a.updated||'')
}
function issueParts(label:string){
 const text=label.normalize('NFKC').replace(/\s+/g,'')
 const m=/^第?((?:19|20)\d{2})[-./年]?(\d{2})[-./月]?(\d{2})[日期]?(.*)$/.exec(text)
 if(!m||+m[2]<1||+m[2]>12||+m[3]<1||+m[3]>31)return
 return {date:m[1]+m[2]+m[3],part:m[4].replace(/^[期:.-]/,'').replace(/^\((上|中|下)\)$/,'$1')}
}
export function varietyOrder(line:Line,oldestFirst=false){
 const ranked=line.episodes.map(({label},index)=>{
  const issue=issueParts(label)
  const number=label.replace(/\s+/g,'').match(/^第?(\d{1,5})期/)?.[1]
  const part=issue?.part
  return {index,rank:Number(issue?.date||number||0),part:part==='上'?1:part==='中'?2:part==='下'?3:0}
 })
 if(!ranked.some(r=>r.rank)){
  const order=ranked.map(r=>r.index)
  return oldestFirst?order:order.reverse()
 }
 return ranked.sort((a,b)=>(oldestFirst?a.rank-b.rank:b.rank-a.rank)||a.part-b.part).map(r=>r.index)
}
function episodeKey(label:string){
 const issue=issueParts(label)
 if(issue)return 'issue:'+issue.date+':'+issue.part

 const v=label.normalize('NFKC').toLowerCase().replace(/^s(\d+)\s*·\s*(?=\d)/,'s$1e').replace(/[\s·]/g,'')
 const parts=/^(?:s(\d+)|第(\d+)季)?(?:ep?|第)?(\d+)(?:集|话|期)?$/.exec(v)
 if(!parts)return v?'label:'+v:''
 const season=parts[1]??parts[2]
 return 'episode:'+(season===undefined?'':Number(season))+':'+Number(parts[3])
}
export function matchingEpisode(from:Line,index:number,to:Line){
 const original=from.episodes[index]
 if(!original)return -1
 if(from===to)return index
 const key=episodeKey(original.label)
 const byUrl=to.episodes.findIndex(e=>e.url===original.url&&e.label===original.label)
 if(byUrl>=0)return byUrl
 if(!key||from.episodes.filter(e=>episodeKey(e.label)===key).length!==1)return -1
 const matches=to.episodes.map((e,i)=>episodeKey(e.label)===key?i:-1).filter(i=>i>=0)
 if(matches.length===1)return matches[0]
 // A single movie with a quality label can also be called 正片 by another provider.
 const isFeature=(v:string)=>/^(正片|hd|bd|高清|超清|1080p|4k)(中字|高清|国语|英语|原声|完整版|中字版)?$/i.test(v.trim())
 if(from.episodes.length===1&&to.episodes.length===1&&isFeature(original.label)&&isFeature(to.episodes[0].label))return 0
 return -1
}
export function adjacentEpisode(line:Line,index:number,step:1|-1){
 const key=episodeKey(line.episodes[index].label)
 if(!key.startsWith('episode:'))return line.episodes[index+step]?index+step:-1
 const prefix=key.slice(0,key.lastIndexOf(':')+1)
 const wanted=prefix+(Number(key.slice(prefix.length))+step)
 const dest=line.episodes.findIndex(e=>episodeKey(e.label)===wanted)
 return dest>=0&&line.episodes.filter(e=>episodeKey(e.label)===wanted).length===1?dest:-1
}
export function chooseNext(lines:Line[],from:number,episode:number,failed:Set<number>){
 if(!lines[from])return -1
 return lines.findIndex((l,i)=>i!==from&&!failed.has(i)&&matchingEpisode(lines[from],episode,l)>=0)
}
export function resumeTarget(lines:Line[],record:RecordEntry,preferred?:number){
 const previous=record.film.lines?.[record.line]
 if(!previous)return
 const candidates=lines.map((l,i)=>({line:i,episode:matchingEpisode(previous,record.episode,l),same:l.name===previous.name}))
 return candidates.find(c=>c.episode>=0&&(preferred===undefined?c.same:c.line===preferred))
  ??candidates.find(c=>c.episode>=0&&preferred===undefined)
}
export function clock(t:number){
 const n=Math.max(0,Math.floor(t)||0)
 return [Math.floor(n/3600),Math.floor(n%3600/60),n%60].slice(n<3600?1:0).map(x=>String(x).padStart(2,'0')).join(':')
}
export const finished=(r:RecordEntry)=> r.duration>0 && r.position>=r.duration-1
export function srtToVtt(text:string){
 const clean=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim()
 if(/^WEBVTT\b/i.test(clean))return clean
 const converted=clean.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})(?=\s*-->)/g,'$1.$2').replace(/(-->\s*\d{1,2}:\d{2}:\d{2}),(\d{3})/g,'$1.$2')
 return 'WEBVTT\n\n'+converted+'\n'
}
export function direct(title:string,entries:Episode[],kind:string,extra?:{poster?:string,year?:string,region?:string}):Film{
 if(!entries.length)throw Error('请填写播放地址')
 const poster=extra?.poster?.trim()||''
 if(poster&&!safeUrl(poster))throw Error('海报地址请使用 HTTP(S) 链接')
 const year=extra?.year?.trim()||''
 if(year&&!/^\d{4}$/.test(year))throw Error('年份请填写四位数字')
 return {title,kind,year,regions:extra?.region?[extra.region]:[],id:'url:'+entries[0].url,poster,tags:['自定义'],lines:[{name:'我的片源',episodes:entries}]}
}
export function parseEpisodes(text:string,kind='') {
 const entries=text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean)
 return entries.map((entry,i)=>{
  const pieces=entry.split('|')
  const url=pieces.pop()!.trim()
  if(!safeUrl(url)||url.startsWith('/'))throw Error('请检查第 '+(i+1)+' 行播放地址')
  return {url,label:pieces.join('|').trim()||(entries.length>1?'第 '+(i+1)+(kind==='综艺'?' 期':' 集'):'正片')}
 })
}
export const maxBackupBytes=8*1024*1024
function safeUrl(v:unknown):v is string{
 if(typeof v!=='string'||!v||v.length>8192||/[\u0000-\u001f\\]/.test(v))return false
 if(/^\/(?!\/)/.test(v))return true
 if(!/^https?:\/\//i.test(v)||!URL.canParse(v))return false
 const u=new URL(v)
 return !u.username&&!u.password
}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const str=(v:unknown):v is string=>typeof v==='string'&&v.length<=10000
const strings=(v:unknown)=>Array.isArray(v)&&v.every(str)
function validEpisode(v:unknown):boolean{
 return object(v)&&str(v.label)&&safeUrl(v.url)
  &&(v.subtitles===undefined||Array.isArray(v.subtitles)&&v.subtitles.every(t=>object(t)&&str(t.label)&&safeUrl(t.url)))
}
function validFilm(v:unknown):v is Film{
 if(!object(v)||!str(v.id)||!v.id||!str(v.title)||!v.title||!str(v.kind)||!str(v.year)||!strings(v.tags))return false
 if(v.poster!==''&&!safeUrl(v.poster)&&!(str(v.poster)&&/^[\w.-]+$/.test(v.poster)))return false
 for(const key of ['summary','runtime','original','douban','trailer','updated'])if(v[key]!==undefined&&!str(v[key]))return false
 for(const key of ['store','preview','wide'])if(v[key]!==undefined&&v[key]!==''&&!safeUrl(v[key]))return false
 for(const key of ['cast','director','regions'])if(v[key]!==undefined&&!strings(v[key]))return false
 if(v.rating!==undefined&&!Number.isFinite(v.rating))return false
 return v.lines===undefined||Array.isArray(v.lines)&&v.lines.every(l=>object(l)&&str(l.name)
  &&(l.source===undefined||str(l.source))&&Array.isArray(l.episodes)&&l.episodes.length>0&&l.episodes.every(validEpisode))
}
function validRecord(v:unknown){
 if(!object(v)||!validFilm(v.film)||typeof v.preview!=='boolean')return false
 const {line,episode,position,duration,when}=v
 if(typeof line!=='number'||typeof episode!=='number'||!Number.isSafeInteger(line)||!Number.isSafeInteger(episode))return false
 if(typeof position!=='number'||typeof duration!=='number'||!Number.isFinite(position)||!Number.isFinite(duration)||position<0||duration<=0||position>duration+1||!Number.isFinite(when))return false
 return v.preview?line===0&&episode===0&&!!v.film.preview:!!v.film.lines?.[line]?.episodes[episode]
}
const validators:Record<string,(v:unknown)=>boolean>={
 list:v=>Array.isArray(v)&&v.length<=5000&&v.every(validFilm),
 custom:v=>Array.isArray(v)&&v.length<=5000&&v.every(f=>validFilm(f)&&!!f.lines?.length),
 records:v=>Array.isArray(v)&&v.length<=80&&v.every(validRecord),
 disabled:strings,queries:strings,optedIn:strings,liveStars:strings,
 speed:v=>typeof v==='number'&&v>=0.25&&v<=4,
 auto:v=>typeof v==='boolean',privacy:v=>typeof v==='boolean'
}
export function validStored(key:string,value:unknown){
 return Object.hasOwn(validators,key)&&validators[key](value)
}
export function parseBackup(raw:string):Partial<BackupData>{
 if(raw.length>maxBackupBytes)throw Error('备份文件过大')
 let data:unknown
 try{data=JSON.parse(raw)}catch{throw Error('备份文件不是有效的 JSON')}
 if(!object(data))throw Error('备份格式不正确')
 if(data.version!==undefined&&data.version!==1)throw Error('不支持该备份版本')
 const out:Partial<BackupData>={}
 for(const key of ['list','custom','records','disabled','speed','auto','privacy','liveStars']){
  if(!Object.hasOwn(data,key))continue
  if(!validStored(key,data[key]))throw Error('备份字段 '+key+' 无效，原数据未更改')
  Object.assign(out,{[key]:data[key]})
 }
 if(!Object.keys(out).length)throw Error('备份文件中没有可恢复的数据')
 return out
}
export function restoreBackup(storage:Storage,data:Partial<BackupData>){
 const previous=new Map<string,string|null>()
 try{
  for(const [key,value] of Object.entries(data)){
   const name='luma:'+key
   const old=storage.getItem(name)
   storage.setItem(name,JSON.stringify(value))
   previous.set(name,old)
  }
 }catch{
  for(const [key,old] of [...previous].reverse()){
   if(old===null)storage.removeItem(key)
   else storage.setItem(key,old)
  }
  throw Error('浏览器存储空间不足，已撤销恢复')
 }
}
