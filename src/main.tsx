import {Component,useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {Search,History,Bookmark,ChevronDown,ChevronLeft,ChevronRight,Play,Check,Plus,Info,Flame,Star,X,Film as Reel,MonitorPlay,Clapperboard,Compass,Settings2,Trash2,FolderOpen,ArrowUpRight,CloudOff,LoaderCircle,ExternalLink,Trophy,RotateCcw,ArrowLeft,HardDrive,Link2,Download,Upload,ArrowUpDown,Activity,Pencil,Mic2} from 'lucide-react'
import raw from './catalog.json'
import {regionOptions,inRegion,unassigned,varietyOrder,clock,direct,validStored,restoreBackup,maxBackupBytes,resumeTarget,norm,findRelatedSources,finished,kinds,matches,merge,mergeFeed,recentFirst,parseBackup,parseEpisodes,type BackupData,type Film,type RecordEntry,type Source} from './library'
import Player from './Player'
import Live from './Live'
import {orderLines} from './lineSpeed'
import {useBrowse} from './useBrowse'
import './style.css'

const catalog:Film[]=raw
const featured=['movie693134','movie157336','movie129','movie335984','movie911430'].map(id=>catalog.find(f=>f.id===id)!)
const nav=['首页','直播',...kinds,'排行榜']
const filters=['全部',...kinds]
const validPages=new Set([...nav,'正在热播','搜索','观看历史','我的片单','我的媒体库'])
const validSorts=new Set(['推荐排序','评分最高','最新上映'])
const keyOf=(r:RecordEntry)=>r.film.id+(r.preview?'@preview':'@film')

function readRoute(){
 const params=new URLSearchParams(window.location.search)
 const rawPage=params.get('page')||'首页'
 const page=validPages.has(rawPage)?rawPage:'首页'
 const query=page==='搜索'?(params.get('q')||'').trim().slice(0,80):''
 const rawKind=params.get('kind')||'全部'
 const kind=filters.includes(rawKind)?rawKind:'全部'
 const region=(params.get('region')||'').trim().slice(0,32)
 const rawSort=params.get('sort')||(page==='排行榜'?'评分最高':'推荐排序')
 const sort=validSorts.has(rawSort)?rawSort:(page==='排行榜'?'评分最高':'推荐排序')
 return {page:page==='搜索'&&!query?'首页':page,query,kind,sort,region}
}
function writeRoute(route:{page:string,query?:string,kind?:string,sort?:string,region?:string},replace=false){
 const params=new URLSearchParams()
 if(route.page&&route.page!=='首页')params.set('page',route.page)
 if(route.page==='搜索'&&route.query)params.set('q',route.query)
 if(route.kind&&route.kind!=='全部'&&!kinds.includes(route.page))params.set('kind',route.kind)
 if(route.region)params.set('region',route.region)
 const defaultSort=route.page==='排行榜'?'评分最高':'推荐排序'
 if(route.sort&&route.sort!==defaultSort)params.set('sort',route.sort)
 const search=params.toString()
 const next=window.location.pathname+(search?'?'+search:'')
 const current=window.location.pathname+window.location.search
 if(next!==current){
  if(replace)window.history.replaceState(null,'',next)
  else window.history.pushState(null,'',next)
 }
}
function useStored<T,>(key:string,init:T){
 const [value,set]=useState<T>(()=>{
  try{
   const raw=localStorage.getItem('luma:'+key)
   if(!raw)return init
   const data:unknown=JSON.parse(raw)
   if(validStored(key,data))return data as T
  }catch{}
  return init
 })
 const last=useRef(value)
 useEffect(()=>{
  if(last.current===value)return
  try{localStorage.setItem('luma:'+key,JSON.stringify(value));last.current=value}
  catch{window.dispatchEvent(new Event('full'))}
 },[key,value])
 return [value,set] as const
}
async function request<T,>(url:string,signal?:AbortSignal):Promise<T>{
 const res=await fetch(url,{signal})
 const data=await res.json()
 if(!res.ok)throw Error(data.error||'无法连接')
 return data
}
function useSourceSearch(term:string,sources:Source[]){
 const [results,setResults]=useState<Record<string,Film[]>>({})
 const [status,setStatus]=useState<Record<string,string>>({})
 const [nonce,setNonce]=useState(0)
 const lastRefresh=useRef(0)
 useEffect(()=>{
  setResults({});setStatus({})
  const fresh=nonce!==lastRefresh.current?'&fresh=1':''
  lastRefresh.current=nonce
  if(!term)return
  const controller=new AbortController()
  const {signal}=controller
  let cursor=0
  async function worker(){
   while(cursor<sources.length&&!signal.aborted){
    const s=sources[cursor++]
    const start=performance.now()
    try{
     const items=await request<Film[]>('/api/search?id='+encodeURIComponent(s.id)+'&q='+encodeURIComponent(term)+fresh,signal)
     if(signal.aborted)return
     const relevant=items.filter(i=>matches(i,term))
     const ms=Math.round(performance.now()-start)
     setResults(prev=>({...prev,[s.id]:relevant}))
     setStatus(prev=>({...prev,[s.id]:relevant.length+' 部 · '+ms+'ms'}))
    }catch(e){
     if(!signal.aborted)setStatus(prev=>({...prev,[s.id]:(e as Error).message||'不可用'}))
    }
   }
  }
  for(let i=0;i<Math.min(4,sources.length);i++)void worker()
  return ()=>controller.abort()
 },[term,sources,nonce])
 const items=useMemo(()=>sources.flatMap(s=>results[s.id]||[]),[sources,results])
 return {items,status,refresh:()=>setNonce(n=>n+1)}
}
function Modal({children,close,wide=false}:{children:ReactNode,close:()=>void,wide?:boolean}){
 const box=useRef<HTMLDialogElement>(null)
 useEffect(()=>{
  const el=box.current!
  el.showModal()
  document.body.style.overflow='hidden'
  return ()=>{el.close();document.body.style.overflow=''}
 },[])
 return <dialog className={wide?'wide':''} ref={box} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===box.current)close()}}><div className="modalBody">
 {!wide&&<button className="icon close" onClick={close} aria-label="关闭"><X size={19}/></button>}{children}</div></dialog>
}
function Rating({film:f}:{film:Film}){
 return f.rating?<span className="rating" title="TMDB 评分"><Star size={14} fill="currentColor"/>{f.rating.toFixed(1)}</span>:null
}
function Meta({film:f}:{film:Film}){
 return <div className="meta"><Rating film={f}/>{[f.year,f.regions?.join(' / '),f.runtime,f.tags.slice(0,3).join(' / ')].filter(Boolean).map(t=><span key={t}>{t}</span>)}</div>
}
function Chips({items,value,select}:{items:string[],value:string,select:(s:string)=>void}){
 return <div className="chips">{items.map(k=><button key={k} className={value===k?'selected':''} aria-pressed={value===k} onClick={()=>select(k)}>{k}</button>)}</div>
}
function BookmarkButton({active,toggle}:{active:boolean,toggle:()=>void}){
 return <button className="secondary" onClick={toggle}>{active?<Check/>:<Plus/>}{active?'已加入片单':'加入片单'}</button>
}
function Hero({films,open,play,toggle,saved,online,paused}:{online:boolean,paused:boolean,films:Film[],open:(f:Film)=>void,play:(f:Film)=>void,toggle:(f:Film)=>void,saved:(f:Film)=>boolean}){
 const [index,setIndex]=useState(0)
 const [hover,setHover]=useState(false)
 const touch=useRef(0)
 const f=films[index%films.length]
 const live=!!f.updated
 const autoActive=!paused&&!hover&&!(typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
 useEffect(()=>{
  if(!autoActive)return
  const timer=window.setInterval(()=>setIndex(i=>(i+1)%films.length),8000)
  return ()=>window.clearInterval(timer)
 },[autoActive,films.length])
 return <section className={'hero slide'+index+(live?' liveHero':'')} onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} onFocus={()=>setHover(true)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setHover(false)}} onKeyDown={e=>{if(e.key==='ArrowLeft')setIndex((index-1+films.length)%films.length);if(e.key==='ArrowRight')setIndex((index+1)%films.length)}} onTouchStart={e=>touch.current=e.touches[0].clientX} onTouchEnd={e=>{const dx=e.changedTouches[0].clientX-touch.current;if(Math.abs(dx)>55)setIndex((index+(dx>0?-1:1)+films.length)%films.length)}}>
 <div className="heroImage" key={f.id}><img src={f.wide||f.poster} referrerPolicy="no-referrer" alt="" fetchPriority="high"/></div>
 <div className="heroContent wrap">
  <div className="intro" key={index}>
   <div className="eyebrow"><svg width="19" height="18" viewBox="0 0 20 18" fill="currentColor"><path d="M2 4 6 7 10 1 14 7 18 4 16 13H4Z"/><rect x="4" y="15" width="12" height="1.6" rx=".8"/></svg>{live?'近期更新 · '+f.updated?.slice(5,10):'经典精选'}</div>
   <h1 onClick={()=>open(f)}>{f.id==='movie693134'?<img src="/dune.png" alt={f.title}/>:f.title}</h1>
   <Meta film={f}/><p>{f.summary}</p>
   <div className="actions"><button className="primary" onClick={()=>play(f)}><Play size={19} fill="currentColor"/>{f.lines?.length?'立即播放':online?'立即观看':'播放预告'}</button>
   <BookmarkButton active={saved(f)} toggle={()=>toggle(f)}/><button className="info" onClick={()=>open(f)} aria-label="影片详情" title="影片详情与播放源"><Info/></button></div>
  </div>
  <div className="thumbs">{films.map((v,i)=><button key={v.id} className={i===index?(autoActive?'current auto':'current'):''} onClick={()=>setIndex(i)} aria-label={'推荐 · '+v.title} aria-pressed={i===index} title={v.title}><img referrerPolicy="no-referrer" src={v.wide||v.poster} alt=""/></button>)}</div>
 </div></section>
}
function Cover({film:f}:{film:Film}){
 const [bad,setBad]=useState(false)
 return f.poster&&!bad?<img loading="lazy" referrerPolicy="no-referrer" onError={()=>setBad(true)} src={f.poster} alt=""/>:<div className="fallback"><Reel/><strong>{f.title}</strong></div>
}
function Card({film:f,open,toggle,saved,rank,remove,edit}:{film:Film,open:(f:Film)=>void,toggle:(f:Film)=>void,saved:boolean,rank?:number,remove?:()=>void,edit?:()=>void}){
 return <div className="card">
 <button className="cardMain" onClick={()=>open(f)}><div className="poster"><Cover film={f}/><Rating film={f}/>
 {rank&&<b className="rank">{rank}</b>}{!!f.lines?.length&&<span className="ready"><Play size={11} fill="currentColor"/>{f.lines!.length} 线</span>}
 <span className="cardPlay"><Play size={23} fill="currentColor"/></span></div>
 <strong>{f.title}</strong><small>{[f.kind==='综艺'&&f.updated?f.updated.slice(0,10)+' 更新':f.year,f.regions?.join(' / '),f.kind,...f.tags.filter(t=>t!=='动画'&&t!==f.kind&&f.kind!=='综艺').slice(0,1)].filter(Boolean).join(' · ')}</small></button>
 {edit&&<button className="quick editBtn" aria-label="编辑影片" title="编辑影片" onClick={edit}><Pencil size={14}/></button>}
 <button className={'quick '+(saved||remove?'marked':'')} aria-label={remove?'移除影片':saved?'移出片单':'加入片单'} onClick={()=>remove?remove():toggle(f)}>{remove?<X size={17}/>:<Bookmark size={16} fill={saved?'currentColor':'none'}/>}</button>
 </div>
}
function Shelf({title,icon,items,more,render,tools}:{title:string,icon:ReactNode,items:Film[],more:()=>void,render:(f:Film)=>ReactNode,tools?:ReactNode}){
 const ref=useRef<HTMLDivElement>(null)
 function step(sign:number){
  const el=ref.current!
  if(sign<0&&el.scrollLeft<2)el.scrollTo({left:el.scrollWidth,behavior:'smooth'})
  else if(sign>0&&el.scrollLeft+el.clientWidth>=el.scrollWidth-2)el.scrollTo({left:0,behavior:'smooth'})
  else el.scrollBy({left:sign*el.clientWidth,behavior:'smooth'})
 }
 useEffect(()=>{if(ref.current)ref.current.scrollLeft=0},[items[0]?.id])
 return <section className="shelf">
 <div className="sectionHead"><h2>{icon}{title}</h2>{tools}<div className="more"><button onClick={more}>查看全部 <ChevronRight size={16}/></button>{items.length>7&&<><button className="round" aria-label={title+'上一组'} onClick={()=>step(-1)}><ChevronLeft/></button><button className="round" aria-label={title+'下一组'} onClick={()=>step(1)}><ChevronRight/></button></>}</div></div>
 <div className="rail" ref={ref}>{items.map(render)}</div></section>
}
function App(){
 const initialRoute=useMemo(()=>readRoute(),[])
 const [page,setPage]=useState(initialRoute.page)
 const [selected,setSelected]=useState('全部')
 const [kind,setKind]=useState(initialRoute.kind)
 const [region,setRegion]=useState(initialRoute.region)
 const [tag,setTag]=useState('全部类型')
 const [year,setYear]=useState('全部年代')
 const [sort,setSort]=useState(initialRoute.sort)
 const [query,setQuery]=useState(initialRoute.query)
 const [input,setInput]=useState(initialRoute.query)
 const [focus,setFocus]=useState(false)
 const [scrolled,setScrolled]=useState(false)
 const [detail,setDetail]=useState<Film>()
 const [pendingPlay,setPendingPlay]=useState(false)
 const [playing,setPlaying]=useState<RecordEntry>()
 const [settings,setSettings]=useState(false)
 const [confirmClear,setConfirmClear]=useState(false)
 const [notice,notify]=useState('')
 const [sources,setSources]=useState<Source[]>([])
 const [sourceError,setSourceError]=useState('')
 const [pings,setPings]=useState<Record<string,{ok:boolean,ms:number,total?:number,error?:string}>>({})
 const [pinging,setPinging]=useState(false)
 const [editingCustom,setEditingCustom]=useState<Film|null>(null)
 const [disk,setDisk]=useState<Film[]>([])
 const [custom,setCustom]=useStored<Film[]>('custom',[])
 const [optedIn,setOptedIn]=useStored<string[]>('optedIn',[])
 const [disabled,setDisabled]=useStored<string[]>('disabled',[])
 const [list,setList]=useStored<Film[]>('list',[])
 const [records,setRecords]=useStored<RecordEntry[]>('records',[])
 const [recent,setRecent]=useStored<string[]>('queries',[])
 const [speed,setSpeed]=useStored('speed',1)
 const [auto,setAuto]=useStored('auto',true)
 const [privacy,setPrivacy]=useStored('privacy',false)
 const [liveStars,setLiveStars]=useStored<string[]>('liveStars',[])
 const searchBox=useRef<HTMLInputElement>(null)
 const local=useMemo(()=>merge([...catalog,...disk,...custom]),[disk,custom])
 const isEnabled=(s:Source)=>s.candidate?optedIn.includes(s.id):!disabled.includes(s.name)
 function toggleSource(s:Source){
  if(s.candidate)setOptedIn(isEnabled(s)?optedIn.filter(id=>id!==s.id):[...optedIn,s.id])
  else setDisabled(isEnabled(s)?[...disabled,s.name]:disabled.filter(name=>name!==s.name))
 }
 const enabled=useMemo(()=>{
  const active=sources.filter(isEnabled)
  return [...active].sort((a,b)=>{
   const pa=pings[a.id],pb=pings[b.id]
   if(pa&&pb){
    if(pa.ok!==pb.ok)return pa.ok?-1:1
    return pa.ms-pb.ms
   }
   return 0
  })
 },[sources,disabled,optedIn,pings])
 const searchable=useMemo(()=>enabled.filter(s=>!s.browseOnly),[enabled])
 const searchTerm=page==='搜索'?query:''
 const detailTerm=detail&&(/^(cms|feed):/.test(detail.id)||/^(movie|tv)\d+$/.test(detail.id)&&(!detail.lines?.length||detail.updated))?detail.title:''
 const browseKind=kinds.includes(page)?page:page==='首页'||page==='正在热播'?'最新':''
 const genre=tag==='全部类型'||browseKind==='最新'?'':tag
 const browse=useBrowse(browseKind,enabled,browseKind==='电影'&&genre&&!genre.endsWith('片')?genre+'片':genre)
 const online=browse.films
 const browseItems=useMemo(()=>{
  if(!online.length)return local
  const combined=merge([...local,...online])
  const fresh=combined.filter(f=>f.updated).sort(browseKind==='综艺'?(a,b)=>b.updated!.localeCompare(a.updated!):recentFirst)
  return [...fresh,...combined.filter(f=>!f.updated)]
 },[local,online,browseKind])
 const banners=useMemo(()=>{
  const fresh=online.filter(f=>f.poster&&f.updated&&f.summary&&f.title.length<=22)
  const chosen=[...fresh.filter(f=>(f.lines?.length||0)>1),...fresh.filter(f=>(f.lines?.length||0)<=1)]
  return [...chosen,...featured.map(f=>local.find(x=>x.id===f.id)!)].slice(0,5)
 },[local,online])
 const {items:searchRemoteList,status:searchStatus,refresh:refreshSearch}=useSourceSearch(searchTerm,searchable)
 const {items:detailRemoteList,status:detailStatus,refresh:refreshDetail}=useSourceSearch(detailTerm,searchable)
 const managed=useMemo(()=>[...custom,...disk,...catalog.filter(f=>f.lines?.length)],[custom,disk])
 const hits=useMemo(()=>mergeFeed([...local,...searchRemoteList]),[local,searchRemoteList])
 const saved=(f:Film)=>list.some(x=>x.id===f.id)
 function toggle(f:Film){
  notify(saved(f)?'已移出片单':'已加入我的片单')
  setList(saved(f)?list.filter(v=>v.id!==f.id):[f,...list])
 }
 function refresh(force=false){
  if(force)browse.refresh()
  request<Source[]>('/api/sources').then(s=>{setSources(s);setSourceError('')}).catch(e=>setSourceError(e.message))
  request<Film[]>('/api/library'+(force?'?refresh=1':'')).then(setDisk).catch(()=>setSourceError('本地媒体库暂不可用'))
 }
 async function testSources(){
  if(!enabled.length||pinging)return
  setPinging(true)
  const results:typeof pings={}
  for(let i=0;i<enabled.length;i+=4){
   await Promise.all(enabled.slice(i,i+4).map(async s=>{
    try{
     results[s.id]=await request('/api/ping?id='+encodeURIComponent(s.id))
    }catch{
     results[s.id]={ok:false,ms:0,error:'检测失败'}
    }
   }))
  }
  setPings(results)
  setPinging(false)
 }
 useEffect(()=>{
  refresh()
  const scroll=()=>setScrolled(window.scrollY>32)
  const key=(e:KeyboardEvent)=>{
   if(document.querySelector('dialog[open]'))return
   if(e.key==='Escape'){setFocus(false);searchBox.current?.blur()}
   if(e.key==='/'&&document.activeElement!==searchBox.current){e.preventDefault();setFocus(true);searchBox.current?.focus()}
  }
  const full=()=>notify('浏览器存储空间不足，新的记录无法保存')
  const onPop=()=>{
   const r=readRoute()
   setPage(r.page);setQuery(r.query);setInput(r.query);setKind(r.kind);setRegion(r.region);setSort(r.sort)
   setTag('全部类型');setYear('全部年代');setDetail(undefined);setSettings(false);setPlaying(undefined);setFocus(false)
  }
  window.addEventListener('scroll',scroll);window.addEventListener('keydown',key);window.addEventListener('full',full);window.addEventListener('popstate',onPop)
  return ()=>{window.removeEventListener('scroll',scroll);window.removeEventListener('keydown',key);window.removeEventListener('full',full);window.removeEventListener('popstate',onPop)}
 },[])
 useEffect(()=>{if(notice){const timer=setTimeout(()=>notify(''),2400);return ()=>clearTimeout(timer)}},[notice])
 useEffect(()=>{if(focus)searchBox.current?.focus()},[focus])
 function navigate(to:string,k='全部',nextSort?:string){
  const resolvedSort=nextSort||(to==='排行榜'?'评分最高':'推荐排序')
  setPage(to);setKind(k);setRegion('');setTag('全部类型');setYear('全部年代');setSort(resolvedSort)
  setSettings(false);setDetail(undefined);setFocus(false);setConfirmClear(false);searchBox.current?.blur()
  if(to!=='搜索'){setInput('');setQuery('');writeRoute({page:to,kind:k,sort:resolvedSort})}
  window.scrollTo(0,0)
 }
 function search(s:string){
  const q=s.trim()
  if(!q)return
  setQuery(q);setInput(q);navigate('搜索')
  writeRoute({page:'搜索',query:q})
  if(!privacy)setRecent([q,...recent.filter(x=>x!==q)].slice(0,7))
 }
 function play(f:Film,preview=!f.lines?.length,episode?:number,line?:number){
  const r=records.find(x=>x.film.id===f.id&&x.preview===preview)
  if(!preview){
   f=available(f)
   if(line===undefined)f=orderLines(f)
   if(!f.lines?.length){notify('此片源已停用，请重新搜索或在设置中启用');return}
  }
  const target=r&&!preview&&(f.kind!=='综艺'||!finished(r))?resumeTarget(f.lines||[],r,line):undefined
  if(r&&!preview&&!finished(r)&&episode===undefined&&!target){
   setDetail(f);notify('无法确认上次观看的内容，请手动选择');return
  }
  const l=preview?0:line??target?.line??0
  const ep=preview?0:episode??target?.episode??(f.kind==='综艺'?varietyOrder(f.lines![l])[0]:0)
  const resume=r&&!finished(r)&&(preview||target?.episode===ep&&target.line===l)
  setPlaying({film:f,episode:ep,line:l,position:resume?r.position:0,duration:0,when:Date.now(),preview})
 }
 function available(f:Film):Film{
  if(!f.lines?.length)return f
  return {...f,lines:f.lines.filter(l=>{
   if(l.source)return enabled.some(s=>s.name===l.source)
   return !sources.some(s=>!isEnabled(s)&&(l.name===s.name||l.name.startsWith(s.name+' · ')))
  })}
 }
 function store(record:RecordEntry){
  if(!privacy)setRecords(prev=>[record,...prev.filter(r=>keyOf(r)!==keyOf(record))].slice(0,80))
 }
 function exportData(){
  const payload:BackupData={version:1,exportedAt:new Date().toISOString(),list,custom,records,disabled,speed,auto,privacy,liveStars}
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'})
  const url=URL.createObjectURL(blob)
  const a=document.createElement('a')
  a.href=url
  a.download='luma-tv-backup-'+new Date().toISOString().slice(0,10)+'.json'
  a.click()
  URL.revokeObjectURL(url)
  notify('已导出备份文件')
 }
 async function importData(file:File){
  try{
   if(file.size>maxBackupBytes)throw Error('备份文件不能超过 8 MB')
   const parsed=parseBackup(await file.text())
   if(!window.confirm('将覆盖备份中包含的片单、播放记录或设置。确认恢复？'))return
   restoreBackup(localStorage,parsed)
   if(parsed.list)setList(parsed.list)
   if(parsed.custom)setCustom(parsed.custom)
   if(parsed.records)setRecords(parsed.records)
   if(parsed.disabled)setDisabled(parsed.disabled)
   if(parsed.liveStars)setLiveStars(parsed.liveStars)
   if(parsed.speed!==undefined)setSpeed(parsed.speed)
   if(parsed.auto!==undefined)setAuto(parsed.auto)
   if(parsed.privacy!==undefined)setPrivacy(parsed.privacy)
   notify('备份数据已恢复')
  }catch(e){notify((e as Error).message)}
 }
 function render(f:Film,index?:number){
  const isCustom=page==='我的媒体库'&&custom.some(x=>x.id===f.id)
  return <Card key={f.id} film={f} open={v=>setDetail(available(v))} toggle={toggle} saved={saved(f)} rank={page==='排行榜'?(index??0)+1:undefined} remove={isCustom?()=>setCustom(custom.filter(x=>x.id!==f.id)):undefined} edit={isCustom?()=>{setEditingCustom(f);setSettings(true)}:undefined}/>
 }
 function historyCards(items:RecordEntry[]){
  return <div className="records">{items.map(r=>{
   const pct=r.duration>0?Math.min(100,100*r.position/r.duration):0
   return <div className="item" key={keyOf(r)}>
   <button className="continue" onClick={()=>play(r.film,r.preview)}><div><img src={r.film.wide||r.film.poster||'/brand.svg'} alt=""/><Play fill="white"/><i style={{width:pct+'%'}}/></div>
   <strong>{r.film.title}</strong><small>{r.preview?'预告片':r.film.lines?.[r.line]?.episodes[r.episode]?.label} · {finished(r)?'已看完':clock(r.position)+' / '+clock(r.duration)}</small></button>
   <button className="quick" aria-label="删除记录" onClick={()=>setRecords(records.filter(x=>x!==r))}><X size={17}/></button>
  </div>})}</div>
 }
 const progress=records.filter(r=>!finished(r)).slice(0,4)
 const suggestions=local.filter(f=>matches(f,input)).slice(0,5)
 const title=page==='正在热播'?'最近更新':page==='搜索'?'“'+query+'” 的搜索结果':page
 const savedItems=list.map(f=>{
  const current=local.find(x=>x.id===f.id)
  return current?.lines?.length?current:!f.regions?.length&&current?.regions?{...f,regions:current.regions}:f
 })
 const base=page==='我的片单'?savedItems:page==='搜索'?hits.filter(f=>matches(f,query)):page==='我的媒体库'?managed:kinds.includes(page)?browseItems.filter(f=>f.kind===page):page==='正在热播'?browseItems:local
 const formatTag=(name:string)=>browseKind==='电影'?name.replace(/片$/,''):name
 const byKind=base.filter(f=>kind==='全部'||f.kind===kind)
 const regions=regionOptions(byKind,region)
 const tags=['全部类型',...new Set([...browse.options,...byKind.flatMap(f=>f.tags),tag].map(formatTag).filter(t=>t!=='全部类型'))]
 const results=byKind.filter(f=>inRegion(f,region)&&(tag==='全部类型'||f.tags.some(t=>formatTag(t)===tag))&&(year==='全部年代'||(/^\d{4}$/.test(year)?f.year===year:year==='2020 至今'?+f.year>=2020:year==='2010 年代'?+f.year>=2010&&+f.year<2020:!!f.year&&+f.year<2010)))
 if(sort==='评分最高')results.sort((a,b)=>(b.rating||0)-(a.rating||0))
 if(sort==='最新上映')results.sort((a,b)=>+b.year-+a.year)
 const detailHits=useMemo(()=>{
  if(!detail)return []
  const candidates=[...detailRemoteList,...searchRemoteList]
  const base=detail.updated?{...detail,lines:detail.lines?.filter(l=>!l.source||!candidates.some(c=>
   c.year===detail.year&&c.kind===detail.kind&&norm(c.title)===norm(detail.title)&&(!c.douban||!detail.douban||c.douban===detail.douban)
   &&c.lines?.some(line=>line.name===l.name&&line.source===l.source)
  ))}:detail
  return merge([base,...candidates])
 },[detail,detailRemoteList,searchRemoteList])
 const actual=useMemo(()=>detail&&orderLines(detailHits.find(x=>x.id===detail.id)||detail),[detailHits,detail])
 const related=useMemo(()=>actual?findRelatedSources(actual,detailHits):[],[actual,detailHits])
 const detailRecord=actual?records.find(r=>r.film.id===actual.id&&!r.preview&&!finished(r)):undefined
 const renderStatuses=(activeTerm:string,statusMap:Record<string,string>,onRetry:()=>void)=>!!activeTerm&&!!searchable.length&&<div className="statuses">{searchable.map(s=><span key={s.id}>{s.name} · {statusMap[s.id]??'搜索中'}</span>)}<button className="retryBtn" onClick={onRetry} title="忽略缓存重新搜索"><RotateCcw size={13}/>刷新</button></div>
 const searchStatuses=renderStatuses(searchTerm,searchStatus,refreshSearch)
 const detailStatuses=renderStatuses(detailTerm,detailStatus,refreshDetail)
 const toast=notice&&<div className="toast" role="status">{notice}</div>
 const searchLoading=!!searchTerm&&searchable.some(x=>!searchStatus[x.id])
 const detailLoading=!!detailTerm&&searchable.some(x=>!detailStatus[x.id])
 useEffect(()=>{
  if(!pendingPlay)return
  if(!actual){setPendingPlay(false);return}
  const confident=detail&&detailRemoteList.some(f=>f.lines?.length&&f.kind===detail.kind&&(
   (f.douban&&f.douban===detail.douban)||
   (norm(f.title)===norm(detail.title)&&f.year&&f.year===detail.year&&(!f.douban||!detail.douban||f.douban===detail.douban))
  ))
  if(detailLoading&&!(confident&&actual.lines?.length))return
  if(actual.lines?.length&&confident)play(actual,false)
  else if(actual.lines?.length)notify('找到候选线路，请确认影片和集数后播放')
  else if(related.length)notify('已找到相近片源，请在下方选择播放')
  else notify('未找到匹配正片，可查看预告或添加片源')
  setPendingPlay(false)
 },[pendingPlay,actual,detailLoading,related,detailRemoteList,detail])
 useEffect(()=>{
  if(!actual?.lines?.length)return
  setPlaying(prev=>{
   if(!prev||prev.preview||prev.film.id!==actual.id)return prev
   const combined=merge([prev.film,actual])[0]
   return combined.lines?.length===prev.film.lines?.length?prev:{...prev,film:combined}
  })
 },[actual])
 return <>
 <header className={page!=='首页'||scrolled||focus?'solid':''}><div className="bar wrap">
  <button className="brand" onClick={()=>navigate('首页')}><img src="/brand.svg" alt=""/>流光<b>TV</b></button>
  <nav>{nav.map(n=><button key={n} className={page===n?'active':''} onClick={()=>navigate(n)}>{n}</button>)}</nav>
  <div className={'searchBox '+(focus?'focused':'')} onClick={()=>{setFocus(true);searchBox.current?.focus()}}>
   <Search size={18}/><input placeholder="搜索影片、节目或演员" ref={searchBox} maxLength={80} value={input} onChange={e=>setInput(e.target.value)} onFocus={()=>setFocus(true)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)search(input)}}/>
   {input||focus?<button aria-label="清空搜索" onClick={e=>{e.stopPropagation();setInput('');if(!input)setFocus(false)}}><X size={16}/></button>:<kbd>/</kbd>}
   {focus&&<div className="suggest" onClick={e=>e.stopPropagation()}>
    {!input.trim()&&recent.length>0&&<><div className="caption">最近搜索<button onClick={()=>setRecent([])}>清除</button></div><div className="chips">{recent.map(r=><button key={r} onClick={()=>search(r)}>{r}</button>)}</div></>}
    <div className="caption">{input?'匹配影片':'热门搜索'}</div>
    {suggestions.map((f,i)=><button className="suggestion" key={f.id} onClick={()=>{setFocus(false);setDetail(f);searchBox.current?.blur()}}><b>{i+1}</b>{f.title}<small>{f.year}</small><ArrowUpRight size={15}/></button>)}
    {input.trim()&&<button className="searchAll" onClick={()=>search(input)}>搜索全部来源 · {input}<Search size={16}/></button>}
   </div>}
  </div>
  <button className={'icon '+(page==='观看历史'?'active':'')} title="观看历史" aria-label="观看历史" onClick={()=>navigate('观看历史')}><History/></button>
  <button className={'icon '+(page==='我的片单'?'active':'')} title="我的片单" aria-label="我的片单" onClick={()=>navigate('我的片单')}><Bookmark/></button>
  <button className="profile" title="媒体库与设置" aria-label="媒体库与设置" onClick={()=>{setFocus(false);setSettings(true)}}><img src="/avatar.svg" alt=""/><ChevronDown size={15}/></button>
 </div></header>
 {focus&&<div className="veil" onClick={()=>setFocus(false)}/>}
 {page==='直播'?<Live stars={liveStars} save={setLiveStars}/>:page==='首页'?<>
  <Hero films={banners} open={setDetail} online={searchable.length>0} paused={Boolean(detail||playing||settings||focus)} play={f=>{
    if(f.updated&&f.lines?.length){setDetail(f);play(f,false)}
    else if(!searchable.length||f.lines?.length)play(f)
    else{setDetail(f);setPendingPlay(true)}
   }} toggle={toggle} saved={saved}/>
  <main className="wrap home">
   {progress.length>0&&<section className="shelf"><div className="sectionHead"><h2><History/>继续观看</h2><div className="more"><button onClick={()=>navigate('观看历史')}>观看历史<ChevronRight size={16}/></button></div></div>{historyCards(progress)}</section>}
   <Shelf title={online.length?'最近更新':browse.pending?'正在更新':'片库精选'} icon={<Flame/>} tools={<Chips items={filters} value={selected} select={k=>k==='综艺'?navigate(k):setSelected(k)}/>} more={()=>navigate('正在热播',selected)} render={render} items={browseItems.filter(x=>selected==='全部'||x.kind===selected).slice(0,21)}/>
   {online.some(f=>f.kind==='电影')&&<Shelf title="近期电影" icon={<Clapperboard/>} more={()=>navigate('电影')} render={render} items={online.filter(f=>f.kind==='电影').slice(0,15)}/>}
   <Shelf title="高分电影"  icon={<Clapperboard/>} more={()=>navigate('电影','全部','评分最高')} render={render} items={local.filter(f=>f.kind==='电影').sort((a,b)=>(b.rating||0)-(a.rating||0)).slice(0,15)}/>
   <Shelf title="精选剧集" icon={<MonitorPlay/>} more={()=>navigate('剧集')} render={render} items={browseItems.filter(f=>f.kind==='剧集').slice(0,15)}/>
   {browseItems.some(f=>f.kind==='综艺')&&<Shelf title="近期综艺" icon={<Mic2/>} more={()=>navigate('综艺')} render={render} items={browseItems.filter(f=>f.kind==='综艺').sort((a,b)=>(b.updated||'').localeCompare(a.updated||'')).slice(0,15)}/>}
   <Shelf title="动画世界" icon={<Compass/>} more={()=>navigate('动漫')} render={render} items={browseItems.filter(f=>f.kind==='动漫').slice(0,15)}/>
   {list.length>0&&<Shelf title="我的片单" icon={<Bookmark/>} more={()=>navigate('我的片单')} render={render} items={savedItems.slice(0,15)}/>}
   <Shelf title="我的媒体库" icon={<HardDrive/>} more={()=>navigate('我的媒体库')} render={render} items={managed.slice(0,15)}/>
  </main></>:<main className="wrap page">
   <button className="back" onClick={()=>navigate('首页')}><ArrowLeft size={16}/>返回首页</button>
   <div className="sectionHead"><h2>{page==='排行榜'&&<Trophy/>}{title}</h2>
    {page==='观看历史'&&records.length>0?<button className="back right" onClick={()=>{if(confirmClear)setRecords([]);setConfirmClear(!confirmClear)}}><Trash2 size={16}/>{confirmClear?'确认清空':'清空历史'}</button>:page!=='观看历史'&&<small>{region?'筛选后 ':browseKind?'已加载 ':''}{results.length} {page==='综艺'?'档':'部'}</small>}
    {page==='我的媒体库'&&<button className="primary right" onClick={()=>setSettings(true)}><Plus size={16}/>添加影片</button>}
   </div>
   {page==='观看历史'?records.length?historyCards(records):<div className="empty"><History/>还没有观看记录</div>:<>
   {searchStatuses}
   {browseKind&&enabled.length>0&&<div className="statuses"><small role="status">{browse.pending?'正在加载在线片目…':online.length?'在线片目 '+online.length+' 部 · 已合并重复影片':'当前仅显示本地片库'}{browse.failures>0?' · '+browse.failures+' 个源暂不可用':''}</small><button className="retryBtn" disabled={browse.pending} onClick={browse.refresh}><RotateCcw size={13}/>重新加载</button></div>}
   {(base.length>0||browse.options.length>0||!!region)&&<div className="filters">{!kinds.includes(page)&&<Chips items={filters} value={kind} select={k=>{setKind(k);setTag('全部类型');writeRoute({page,query,region,kind:k,sort},true)}}/>}
   <select value={tag} onChange={e=>setTag(e.target.value)} aria-label="类型">{tags.map(t=><option key={t}>{t}</option>)}</select>
   <select aria-label="地区" value={region} onChange={e=>{const next=e.target.value;setRegion(next);writeRoute({page,query,kind,sort,region:next},true)}}><option value="">全部地区</option>{regions.map(r=><option key={r}>{r}</option>)}</select>
   <select value={year} onChange={e=>setYear(e.target.value)} aria-label="年代">{['全部年代',String(new Date().getFullYear()),String(new Date().getFullYear()-1),'2020 至今','2010 年代','更早'].map(t=><option key={t}>{t}</option>)}</select>
   {page!=='排行榜'&&<select value={sort} onChange={e=>{const next=e.target.value;setSort(next);writeRoute({page,query,region,kind,sort:next},true)}} aria-label="排序">{['推荐排序','评分最高','最新上映'].map(t=><option key={t}>{t}</option>)}</select>}</div>}
   {results.length?<div className="grid">{results.map(render)}</div>:<div className="empty">{(page==='搜索'&&searchLoading||browse.pending)?<><LoaderCircle/>正在加载</>:<><CloudOff/>{page==='我的片单'&&!list.length?'片单里还没有影片，点击书签即可收藏':region?'已加载的片目中没有匹配结果':page==='综艺'?'暂无综艺节目，请检查片源与设置':'没有找到匹配的影片'}{region?<button onClick={()=>{setRegion('');writeRoute({page,query,kind,sort},true)}}>查看全部地区</button>:<button onClick={()=>navigate('首页')}>回首页看看</button>}</>}</div>}
   {browseKind&&browse.canLoad&&<div className="loadMore"><button className="secondary" disabled={browse.pending} onClick={browse.more}>{browse.pending?<><LoaderCircle/>加载中</>:<>加载更多<ChevronDown size={17}/></>}</button></div>}
   </>}
  </main>}
 <footer className="wrap"><span>流光 TV</span><button onClick={()=>navigate('我的媒体库')}>我的媒体库</button><button onClick={()=>setSettings(true)}>片源与设置</button><small>内置片目信息与评分来自 TMDB</small></footer>
 {playing?<Modal key="player" wide close={()=>setPlaying(undefined)}><Player initial={playing} close={()=>setPlaying(undefined)} save={store} auto={auto} speed={speed} onSpeed={setSpeed}/></Modal>:
 settings?<Modal key="settings" close={()=>{setSettings(false);setEditingCustom(null)}}><div className="settings"><h2><Settings2/>媒体库与设置</h2>
 <button className="row" onClick={()=>{setEditingCustom(null);navigate('我的媒体库')}}><FolderOpen/>我的媒体库 <span>{managed.length} 部 <ChevronRight size={17}/></span></button>
 <p>服务器的 media 文件夹支持 MP4、WebM、HLS 及同名 VTT 字幕。每个子文件夹归为一部剧集。也可在下方添加或编辑自己的播放地址。</p>
 {editingCustom&&<div className="editingBanner"><span>正在编辑：{editingCustom.title}</span><button type="button" onClick={()=>setEditingCustom(null)}>取消编辑</button></div>}
 <form key={editingCustom?.id||'new'} onSubmit={e=>{
  e.preventDefault()
  const form=new FormData(e.currentTarget)
  try{
   const pickedKind=String(form.get('kind')||'自动')
   const entries=parseEpisodes(String(form.get('urls')),pickedKind)
   const name=String(form.get('title')).trim()
   if(!name||!entries.length)throw Error('请填写片名和播放地址')
   const filmKind=pickedKind==='自动'?(entries.length>1?'剧集':'电影'):pickedKind
   const f=direct(name,entries,filmKind,{region:String(form.get('region')||''),year:String(form.get('year')||''),poster:String(form.get('poster')||'')})
   const dropIds=new Set([f.id,...(editingCustom?[editingCustom.id]:[])])
   setCustom([f,...custom.filter(x=>!dropIds.has(x.id))])
   notify(editingCustom?'已更新自定义影片':'已添加到我的媒体库')
   setEditingCustom(null);navigate('我的媒体库')
  }catch(err){notify((err as Error).message)}
 }}>
 <input name="title" required placeholder="影片名称" maxLength={80} defaultValue={editingCustom?.title||''}/>
 <div className="formRow">
  <select name="kind" aria-label="分类" defaultValue={editingCustom?.kind||'自动'}><option value="自动">分类：自动判断</option>{kinds.map(k=><option key={k} value={k}>{k}</option>)}</select>
  <input name="year" placeholder="年份（可选）" maxLength={4} inputMode="numeric" defaultValue={editingCustom?.year||''}/>
 </div>
 <select name="region" aria-label="制作地区" defaultValue={editingCustom?.regions?.[0]||''}><option value="">地区（可选）</option>{regionOptions(local,editingCustom?.regions?.[0],true).filter(r=>r!==unassigned).map(r=><option key={r}>{r}</option>)}</select>
 <input name="poster" placeholder="海报链接（可选，https://...）" maxLength={300} defaultValue={editingCustom?.poster||''}/>
 <textarea name="urls" required placeholder={'输入 MP4 / M3U8 地址，每行一集\n也支持「集名|https://...」'} defaultValue={editingCustom?.lines?.[0]?.episodes.map(e=>e.label==='正片'?e.url:e.label+'|'+e.url).join('\n')||''}/>
 <button className="secondary"><Link2 size={16}/>{editingCustom?'保存修改':'添加到媒体库'}</button></form>
 <h3><span>聚合搜索</span><span className="headTools">{sources.length>0&&<button type="button" className="pingBtn" disabled={pinging||!enabled.length} onClick={testSources}><Activity size={14}/>{pinging?'检测中...':'测速检测'}</button>}<button type="button" className="icon" title="重新加载" onClick={()=>{refresh(true);notify('已刷新媒体库与片源')}}><RotateCcw size={16}/></button></span></h3>
 {sourceError&&<p>{sourceError}</p>}
 {!sources.length?<p>在项目根目录配置 sources.json，支持 MacCMS、TVBox type 1、LibreTV 和 LunaTV 的 JSON 配置。</p>:<><p>首页和分类页从已启用的来源更新片目。搜索和详情会向支持搜索的来源提交关键词或片名。请只使用获授权的内容。</p>
 {sources.some(s=>s.candidate)&&<p>候选源来自 GitHub，默认关闭。请确认有权使用后再开启，选择仅保存在本浏览器。测速只检查已启用接口。</p>}
 {sources.map(s=>{
  const p=pings[s.id]
  return <label key={s.id} className="row"><span>{s.name}{s.browseOnly&&<small>仅分类</small>}{s.candidate&&<small>候选</small>}{p&&isEnabled(s)&&<em className={'pingBadge '+(p.ok?(p.ms>1800?'slow':'ok'):'fail')}>{p.ok?p.ms+'ms':(p.error||'不可用')}</em>}</span><input type="checkbox" checked={isEnabled(s)} onChange={()=>toggleSource(s)}/></label>
 })}</>}
 <h3>播放偏好</h3>
 <label className="row">自动播放下一集<input type="checkbox" checked={auto} onChange={()=>setAuto(!auto)}/></label>
 <label className="row">暂停记录搜索和播放历史<input type="checkbox" checked={privacy} onChange={()=>setPrivacy(!privacy)}/></label>
 <h3>数据备份与恢复</h3>
 <div className="backupRow">
  <button className="secondary" type="button" onClick={exportData}><Download size={16}/>导出备份</button>
  <label className="secondary"><Upload size={16}/>导入备份<input type="file" accept="application/json,.json" hidden onChange={e=>{const file=e.target.files?.[0];if(file)importData(file);e.currentTarget.value=''}}/></label>
 </div>
 <p>片单、播放地址和进度保存在当前浏览器。影片信息及海报来自 TMDB，本应用未经 TMDB 认证。预告片由 Apple TV 或 YouTube 提供。</p>{toast}</div></Modal>:
 actual?<Modal key="detail" close={()=>{setDetail(undefined);setPendingPlay(false)}}><Detail key={actual.id} film={actual} saved={saved(actual)} toggle={()=>toggle(actual)} play={(...args)=>{setPendingPlay(false);play(...args)}} search={search} statuses={detailStatuses} record={detailRecord} matching={pendingPlay&&detailLoading} related={related} openRelated={f=>{setPendingPlay(false);setDetail(f)}}/>{toast}</Modal>:toast}
 </>
}
function Detail({film:f,saved,toggle,play,search,statuses,record,matching,related,openRelated}:{film:Film,saved:boolean,toggle:()=>void,play:(f:Film,preview?:boolean,ep?:number,line?:number)=>void,search:(s:string)=>void,statuses:ReactNode,record?:RecordEntry,matching:boolean,related:Film[],openRelated:(f:Film)=>void}){
 const [selectedLine,setLine]=useState<string>()
 const resume=record&&f.lines?resumeTarget(f.lines,record):undefined
 const picked=f.lines?.findIndex(l=>l.name===selectedLine)??-1
 const line=picked>=0?picked:resume?.line??0
 const [reverse,setReverse]=useState(false)
 const active=f.lines?.[line]||f.lines?.[0]
 const hasTrailer=f.preview||f.trailer
 const mapped=record&&f.lines?resumeTarget(f.lines,record,line):undefined
 const resumeLabel=active&&record&&mapped&&record.position>1?(active.episodes.length>1?'继续 · '+(active.episodes[mapped.episode]?.label||'')+' '+clock(record.position):'继续观看 · '+clock(record.position)):''
 const variety=f.kind==='综艺'
 const epIndices=active?(variety?varietyOrder(active):active.episodes.map((_,i)=>i)):[]
 const ordered=reverse?(variety&&active?varietyOrder(active,true):[...epIndices].reverse()):epIndices
 return <div className="detail">
 <div className="art">{f.wide?<img src={f.wide} alt=""/>:<Cover film={f}/>}</div>
 <div className="details"><h2>{f.title}</h2><small>{f.original}</small><Meta film={f}/>
 <div className="actions">{(active||hasTrailer)&&<button className="primary" onClick={()=>play(f,!active,undefined,line)}><Play size={18} fill="currentColor"/>{resumeLabel||(active?variety?'播放最新一期':'立即播放':'播放预告')}</button>}<BookmarkButton active={saved} toggle={toggle}/>{active&&hasTrailer&&<button onClick={()=>play(f,true)}>预告片</button>}</div>
 {matching&&<div className="matchingHint"><LoaderCircle size={15}/>正在匹配正片源，找到后将自动播放...</div>}
 {statuses}
 {f.lines&&f.lines.length>1&&<div className="chips">{f.lines.map((l,i)=><button key={i} className={i===line?'selected':''} onClick={()=>setLine(l.name)}>{l.name}</button>)}</div>}
 {active&&<div className="episodes">
  <h3><span>{active.name}{variety?' · 共 '+active.episodes.length+' 期':''}</span>{active.episodes.length>12&&<button className="orderBtn" onClick={()=>setReverse(!reverse)}><ArrowUpDown size={14}/>{reverse!==variety?'倒序':'正序'}</button>}</h3>
  <div className="chips">{ordered.map(i=><button className={mapped?.episode===i?'selected':''} onClick={()=>play(f,false,i,line)} key={i}>{active.episodes[i].label}</button>)}</div>
 </div>}
 {!active&&related.length>0&&<div className="relatedSources">
  <h3>相关在线片源</h3>
  <div className="relatedList">{related.map(r=><div className="relatedItem" key={r.id}>
   <button className="relatedInfo" onClick={()=>openRelated(r)}><strong>{r.title}</strong><small>{[r.year,r.kind,r.lines?.map(l=>l.name).slice(0,2).join(' / ')].filter(Boolean).join(' · ')}</small></button>
   <button className="primary smallBtn" onClick={()=>{openRelated(r);play(r,false)}}><Play size={14} fill="currentColor"/>播放</button>
  </div>)}</div>
 </div>}
 {f.summary&&<p>{f.summary}</p>}
 {f.director?.length?<div className="people"><span>主创</span>{f.director.map(n=><button key={n} onClick={()=>search(n)}>{n}</button>)}</div>:null}
 {f.cast?.length?<div className="people"><span>演员</span>{f.cast.map((n,i)=><button key={i} onClick={()=>search(n)}>{n}</button>)}</div>:null}
 {f.store&&<a className="store" href={f.store} target="_blank" rel="noreferrer">在 Apple TV 查看正片 <ExternalLink size={15}/></a>}
 {f.id==='movie10378'&&<p>© 2008 Blender Foundation · www.bigbuckbunny.org · CC BY 3.0</p>}
 </div></div>
}
class Recovery extends Component<{children:ReactNode}>{
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){
  if(!this.state.failed)return this.props.children
  return <main className="wrap page"><h2>页面加载失败</h2><p>请重新加载，已保存的片单和历史不会被清空。</p><button className="primary" onClick={()=>window.location.reload()}>重新加载</button></main>
 }
}
createRoot(document.getElementById('root')!).render(<Recovery><App/></Recovery>)
