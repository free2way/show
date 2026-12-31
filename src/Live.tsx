import {useEffect,useRef,useState,type RefObject} from 'react'
import {AudioLines,ChevronLeft,ChevronRight,LoaderCircle,Radio,RotateCw,Search,Star,TvMinimal,X} from 'lucide-react'

type Channel={id:string,name:string,group:string,lines:number}
const subjects=['综合','财经','综艺','中文国际','体育','电影','国防军事','电视剧','纪录','科教','戏曲','社会与法','新闻','少儿','音乐','奥林匹克','农业农村']
function subject(c:Channel){
 if(c.group!=='央视')return ''
 return c.name.endsWith('+')?'体育赛事':subjects[Number(c.name.slice(5))-1]||''
}
const normalize=(s:string)=>s.toLowerCase().replace(/[-\s]/g,'').replace('央视','cctv')

function Broadcast({channel,sound}:{channel:Channel,sound:RefObject<{muted:boolean,volume:number}>}){
 const video=useRef<HTMLVideoElement>(null)
 const [start,setStart]=useState({index:0,attempt:0})
 const [state,setState]=useState<'loading'|'playing'|'error'|'paused'>('loading')
 const [quality,setQuality]=useState('')
 const line=(start.index+start.attempt)%channel.lines
 useEffect(()=>{
  const el=video.current!
  el.muted=sound.current.muted
  el.volume=sound.current.volume
  let closed=false,failed=false,timer=0,release=()=>{}
  const url='/api/live/'+channel.id+'/'+line+'.m3u8'
  setState('loading')
  setQuality('')
  function fail(){
   if(closed||failed)return
   failed=true
   window.clearTimeout(timer)
   release()
   el.removeAttribute('src')
   el.load()
   if(start.attempt+1<channel.lines)setStart({...start,attempt:start.attempt+1})
   else setState('error')
  }
  function loading(){
   if(closed||failed)return
   setState('loading')
   if(!timer)timer=window.setTimeout(fail,12000)
  }
  function ready(){
   if(closed||failed)return
   if(!el.videoWidth)return
   window.clearTimeout(timer)
   timer=0
   setQuality(el.videoHeight+'p')
   setState('playing')
  }
  function paused(){
   if(closed||failed||el.ended||el.error)return
   window.clearTimeout(timer)
   timer=0
   setState('paused')
  }
  function play(){
   if(closed||failed)return
   el.play().catch(err=>{
    if(err.name==='NotAllowedError')paused()
    else if(err.name!=='AbortError')fail()
   })
  }
  loading()
  el.addEventListener('playing',ready)
  el.addEventListener('waiting',loading)
  el.addEventListener('pause',paused)
  el.addEventListener('ended',fail)
  el.addEventListener('error',fail)
  if(el.canPlayType('application/vnd.apple.mpegurl')){
   el.src=url
   play()
  }else{
   import('hls.js').then(({default:Hls})=>{
    if(closed||failed)return
    if(!Hls.isSupported())return fail()
    const hls=new Hls({liveSyncDurationCount:2,liveMaxLatencyDurationCount:5,maxBufferLength:18})
    release=()=>hls.destroy()
    hls.on(Hls.Events.ERROR,(_,error)=>{if(error.fatal)fail()})
    hls.on(Hls.Events.MANIFEST_PARSED,play)
    hls.loadSource(url)
    hls.attachMedia(el)
   }).catch(fail)
  }
  return ()=>{
   closed=true
   window.clearTimeout(timer)
   el.removeEventListener('playing',ready)
   el.removeEventListener('waiting',loading)
   el.removeEventListener('pause',paused)
   el.removeEventListener('ended',fail)
   el.removeEventListener('error',fail)
   if(!failed)release()
   el.removeAttribute('src')
   el.load()
  }
 },[channel,line,start,sound])
 return <>
  <div className="tvScreen">
   <video ref={video} playsInline controls autoPlay aria-label={channel.name+'直播'}
    onVolumeChange={({currentTarget:el})=>{sound.current={muted:el.muted,volume:el.volume}}}/>
   {state==='loading'&&<div className="tvOverlay" role="status"><LoaderCircle/>{start.attempt?'正在自动换线':'正在连接 '+channel.name}</div>}
   {state==='error'&&<div className="tvOverlay tvError" role="alert"><TvMinimal/>当前频道暂时无法播放<button className="primary" onClick={()=>setStart({index:0,attempt:0})}><RotateCw size={17}/>重新连接</button></div>}
  </div>
  <div className="tvTools">
   <span className={'tvStatus '+state}>{state==='playing'?<><Radio size={16}/>直播中</>:state==='paused'?'已暂停':state==='error'?'连接失败':'连接中'}</span>
   <small>{quality}</small>
   <div>{Array.from({length:channel.lines},(_,i)=><button key={i} aria-pressed={line===i} onClick={()=>setStart({index:i,attempt:0})}>线路 {i+1}</button>)}</div>
   <button title="重新连接直播" aria-label="重新连接直播" onClick={()=>setStart({index:line,attempt:0})}><RotateCw size={17}/></button>
  </div>
 </>
}

export default function Live({stars,save}:{stars:string[],save:(ids:string[])=>void}){
 const [channels,setChannels]=useState<Channel[]>([])
 const [selected,select]=useState('')
 const [group,filter]=useState('全部')
 const [query,search]=useState('')
 const [error,setError]=useState(false)
 const [retry,reload]=useState(0)
 const list=useRef<HTMLDivElement>(null)
 const sound=useRef({muted:true,volume:1})
 useEffect(()=>{
  const ctrl=new AbortController()
  setError(false)
  fetch('/api/live',{signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(8000)])})
   .then(r=>r.json()).then(data=>{
    if(!Array.isArray(data)||!data.length)throw Error()
    setChannels(data)
   }).catch(()=>{if(!ctrl.signal.aborted)setError(true)})
  return ()=>ctrl.abort()
 },[retry])
 useEffect(()=>{if(list.current)list.current.scrollTop=0},[group,query])
 const current=channels.find(c=>c.id===selected)||channels[0]
 if(!current)return <main className="wrap page"><div className="empty">{error?<>暂时无法获取频道列表<button onClick={()=>reload(retry+1)}>重新加载</button></>:<>正在获取频道列表</>}</div></main>
 const shown=channels.filter(c=>(group==='全部'||group===c.group||group==='收藏'&&stars.includes(c.id))&&normalize(c.name+subject(c)).includes(normalize(query)))
 function move(dir:number){
  const i=shown.indexOf(current)
  const next=shown[i===-1?(dir>0?0:shown.length-1):(i+dir+shown.length)%shown.length]
  select(next.id)
  list.current?.querySelector<HTMLElement>('[data-channel="'+next.id+'"]')?.scrollIntoView({block:'nearest'})
 }
 const locked=!shown.length||shown.length===1&&shown[0]===current
 return <main className="wrap tvPage">
  <section className="tvStage">
   <div className="tvTitle">
    <h1>{current.name}</h1><span>{subject(current)}</span>
    <button aria-label="上一台" disabled={locked} onClick={()=>move(-1)}><ChevronLeft/></button>
    <button aria-label="下一台" disabled={locked} onClick={()=>move(1)}><ChevronRight/></button>
   </div>
   <Broadcast key={current.id} channel={current} sound={sound}/>
  </section>
  <aside className="tvGuide" aria-label="频道列表">
   <div className="tvHeading"><TvMinimal size={20}/>电视频道<small>{shown.length} 个频道</small></div>
   <div className="tvSearch"><Search size={16}/><input aria-label="搜索频道" placeholder="搜索频道、台号或类型" value={query} onChange={e=>search(e.target.value)}/>{query&&<button aria-label="清除频道搜索" onClick={()=>search('')}><X size={16}/></button>}</div>
   <div className="tvTabs">{['全部','央视','卫视','收藏'].map(g=><button key={g} aria-pressed={group===g} onClick={()=>filter(g)}>{g}</button>)}</div>
   <div className="tvList" ref={list}>
    {shown.map(c=>{
     const favorite=stars.includes(c.id)
     return <div key={c.id} className="tvRow" data-channel={c.id} aria-current={c===current}>
      <button onClick={()=>select(c.id)}>{c===current?<AudioLines size={18}/>:<small>{c.id.slice(2).padStart(2,'0')}</small>}<strong>{c.name}</strong><small>{subject(c)}</small></button>
      <button aria-label={(favorite?'取消收藏':'收藏')+c.name} aria-pressed={favorite} onClick={()=>save(favorite?stars.filter(id=>id!==c.id):[...stars,c.id])}><Star size={17} fill={favorite?'currentColor':'none'}/></button>
     </div>
    })}
    {!shown.length&&<div className="empty">{group==='收藏'&&!stars.length?'点击频道旁的星标收藏':'没有匹配的频道'}</div>}
   </div>
  </aside>
 </main>
}
