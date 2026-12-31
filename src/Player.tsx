import {useMemo,useEffect,useRef,useState,type TouchEvent} from 'react'
import {ChevronLeft,RotateCcw,RotateCw,Captions,ExternalLink,TriangleAlert,FastForward,Rewind,PictureInPicture2,ArrowUpDown,X} from 'lucide-react'
import {noteStartup} from './lineSpeed'
import {varietyOrder,adjacentEpisode,chooseNext,matchingEpisode,clock,srtToVtt,type RecordEntry} from './library'

type Props={initial:RecordEntry,save:(record:RecordEntry)=>void,close:()=>void,auto:boolean,speed:number,onSpeed:(speed:number)=>void}
type LocalSub={url:string,label:string}

export default function Player({initial,save,close,auto,speed,onSpeed}:Props){
 const {film,preview}=initial
 const lines=preview?(film.preview?[{name:'Apple TV 预告',episodes:[{label:'预告片',url:film.preview}]}]:[]):film.lines||[]
 const [line,setLine]=useState(initial.line)
 const [ep,setEp]=useState(initial.episode)
 const [failure,setFailure]=useState(false)
 const [attempt,retry]=useState(0)
 const [hint,setHint]=useState('')
 const [hud,setHud]=useState('')
 const [reverse,setReverse]=useState(false)
 const [subtitle,setSubtitle]=useState<LocalSub|null>(null)
 const video=useRef<HTMLVideoElement>(null)
 const failed=useRef(new Set<number>())
 const start=useRef(initial.position)
 const progress=useRef({position:initial.position,duration:initial.duration})
 const lastTap=useRef({time:0,side:''})
 const hudTimer=useRef<number>(0)
 const active=lines[line], item=active?.episodes[ep]
 const variety=film.kind==='综艺'
 const episodeIndices=useMemo(()=>active?(variety?varietyOrder(active):active.episodes.map((_,i)=>i)):[],[active,variety])
 const chronology=useMemo(()=>active&&variety?varietyOrder(active,true):[],[active,variety])
 const position=chronology.indexOf(ep)
 const nextEp=variety?chronology[position+1]??-1:item&&film.kind!=='电影'?adjacentEpisode(active,ep,1):-1
 const prevEp=variety?chronology[position-1]??-1:item&&film.kind!=='电影'?adjacentEpisode(active,ep,-1):-1
 const currentLines=useRef(lines)
 currentLines.current=lines
 const blocked=useRef(false)
 const retried=useRef(new Set<number>())
 const serial=useRef(0)
 const recheck=useRef<(()=>void)|null>(null)
 useEffect(()=>{recheck.current?.()},[lines.length])
 const external=film.trailer?'https://www.youtube.com/watch?v='+film.trailer:''
 const embed=preview&&!item&&external
 const canPiP=typeof document!=='undefined'&&'pictureInPictureEnabled' in document&&Boolean(document.pictureInPictureEnabled)
 const latest=useRef(save)
 latest.current=save

 function flash(text:string){
  setHud(text)
  window.clearTimeout(hudTimer.current)
  hudTimer.current=window.setTimeout(()=>setHud(''),1200)
 }

 function change(l:number,e:number,manual=true,sameEpisode=false){
  serial.current++
  if(manual){failed.current.clear();retried.current.clear();setHint('')}
  if(ep!==e&&!sameEpisode){
   const el=video.current
   const pos=el?.isConnected&&Number.isFinite(el.duration)&&el.duration>0?el.currentTime:progress.current.position
   const dur=el?.isConnected&&Number.isFinite(el.duration)&&el.duration>0?el.duration:progress.current.duration
   if(Number.isFinite(dur)&&dur>0&&pos>=0.2)latest.current({film,preview,line,episode:ep,when:Date.now(),position:pos,duration:dur})
   setSubtitle(null)
   progress.current={position:0,duration:0}
  }
  start.current=sameEpisode||ep===e?video.current?.currentTime||progress.current.position||start.current:0
  setFailure(false);setLine(l);setEp(e);retry(n=>n+1)
 }

 function switchLine(next:number,manual:boolean){
  const dest=currentLines.current[next]
  const matched=matchingEpisode(active,ep,dest)
  if(matched<0)return
  if(!manual)setHint('原线路不可用，已切换至 '+dest.name)
  change(next,matched,manual,true)
 }
 useEffect(()=>{
  if(!failure)return
  const next=chooseNext(lines,line,ep,failed.current)
  if(next>=0)switchLine(next,false)
 },[failure,lines.length,line,ep])

 useEffect(()=>{
  if(!item||!video.current)return
  const generation=serial.current
  const startedAt=performance.now()
  blocked.current=false
  const el=video.current
  let disposed=false,handled=false,recoveredMedia=false,last=0,release:(()=>void)|undefined
  const snapshot=()=>{
   if(el.isConnected&&Number.isFinite(el.duration)&&el.duration>0){
    progress.current={position:el.currentTime,duration:el.duration}
   }
  }
  const store=(end=false)=>{
   snapshot()
   const {position,duration}=progress.current
   if(!Number.isFinite(duration)||duration<=0||(!end&&position<0.2))return
   latest.current({film:preview?film:{...film,lines:currentLines.current},preview,line,episode:ep,when:Date.now(),position:end?duration:position,duration})
  }
  let timeout=0
  const stop=()=>window.clearTimeout(timeout)
  const fail=(stalled=false)=>{
   if(disposed||handled||serial.current!==generation)return
   stop()
   handled=true
   if(stalled&&!retried.current.has(line)&&chooseNext(currentLines.current,line,ep,failed.current)<0){
    retried.current.add(line)
    setHint('播放长时间没有进展，正在重试当前线路')
    change(line,ep,false,true)
    return
   }
   if(!preview)noteStartup(active,null)
   failed.current.add(line)
   const next=chooseNext(currentLines.current,line,ep,failed.current)
   if(next>=0)switchLine(next,false)
   else setFailure(true)
  }
  const monitor=()=>{
   stop()
   if(blocked.current||handled)return
   const alternate=started?currentLines.current.length>1:chooseNext(currentLines.current,line,ep,failed.current)>=0
   const wait=alternate?(started?10000:7000):18000
   timeout=window.setTimeout(()=>fail(true),wait)
  }
  let started=false
  let lastTime=-1
  monitor()
  el.onloadedmetadata=()=>{
   if(start.current>0&&start.current<el.duration-1)el.currentTime=start.current
   snapshot()
   el.playbackRate=speed
   el.play().catch(error=>{
    if(disposed||handled||generation!==serial.current)return
    if(error.name==='NotAllowedError'){
     blocked.current=true
     stop()
     setHint('浏览器已暂停自动播放，请点击视频中的播放按钮')
    }else if(error.name!=='AbortError')fail()
   })
  }
  el.onerror=()=>fail()
  el.onplay=monitor
  el.onplaying=()=>{
   if(handled){el.pause();return}
   if(!started&&!blocked.current&&!preview)noteStartup(active,performance.now()-startedAt)
   started=true
   if(blocked.current){blocked.current=false;setHint('')}
   monitor()
  }
  el.ontimeupdate=()=>{
   if(!el.paused&&el.currentTime!==lastTime){lastTime=el.currentTime;monitor()}
   snapshot()
   if(Date.now()-last>3000){store();last=Date.now()}
  }
  el.onseeked=()=>{if(!el.paused)monitor();store()}
  el.onpause=()=>{if(started&&!el.error)stop();store()}
  el.onended=()=>{
   stop()
   store(true)
   if(auto&&nextEp>=0)change(line,nextEp)
  }
  const flush=()=>store()
  // Backup lines often arrive while the first manifest is still pending.
  const onMore=()=>{
   if(!started&&!handled&&!blocked.current&&chooseNext(currentLines.current,line,ep,failed.current)>=0){
    stop()
    timeout=window.setTimeout(()=>fail(true),Math.max(0,7000-(performance.now()-startedAt)))
   }
  }
  recheck.current=onMore
  window.addEventListener('pagehide',flush)
  if(/\.m3u8($|[?#])/i.test(item.url)){
   // Chrome can report "maybe" even when native HLS fails on cross-host segments.
   const native=()=>{
    if(disposed||handled||serial.current!==generation)return
    if(el.canPlayType('application/vnd.apple.mpegurl'))el.src=item.url
    else fail()
   }
   import('hls.js').then(({default:Hls})=>{
    if(disposed||handled||serial.current!==generation)return
    if(!Hls.isSupported())return native()
    const hls=new Hls()
    release=()=>hls.destroy()
    hls.on(Hls.Events.ERROR,(_,err)=>{
     if(!err.fatal)return
     if(err.type===Hls.ErrorTypes.MEDIA_ERROR&&!recoveredMedia){
      recoveredMedia=true
      hls.recoverMediaError()
      return
     }
     fail()
    })
    hls.loadSource(item.url);hls.attachMedia(el)
   },native).catch(()=>fail())
  }else el.src=item.url
  return ()=>{
   recheck.current=null;disposed=true;stop();if(generation===serial.current)store()
   window.removeEventListener('pagehide',flush)
   el.onplay=el.onplaying=el.onpause=el.onseeked=el.ontimeupdate=el.onended=el.onerror=el.onloadedmetadata=null
   release?.();el.removeAttribute('src');el.load()
  }
 },[line,ep,attempt])

 useEffect(()=>{
  const el=video.current
  if(!el||!subtitle)return
  const activate=()=>{
   for(let i=0;i<el.textTracks.length;i++){
    el.textTracks[i].mode=i===el.textTracks.length-1?'showing':'disabled'
   }
  }
  const timer=window.setTimeout(activate,50)
  return ()=>window.clearTimeout(timer)
 },[subtitle])

 useEffect(()=>()=>{
  window.clearTimeout(hudTimer.current)
  if(subtitle)URL.revokeObjectURL(subtitle.url)
 },[subtitle])

 function seek(by:number){
  const el=video.current
  if(!el)return
  const limit=Number.isFinite(el.duration)?el.duration:Infinity
  const next=Math.min(limit,Math.max(0,el.currentTime+by))
  el.currentTime=next
  if(Number.isFinite(el.duration)&&el.duration>0){
   progress.current={position:next,duration:el.duration}
   if(next>=0.2)latest.current({film,preview,line,episode:ep,when:Date.now(),position:next,duration:el.duration})
  }
  flash((by>0?'快进 ':'快退 ')+Math.abs(by)+' 秒')
 }

 async function togglePiP(){
  const el=video.current
  if(!el||!canPiP)return
  try{
   if(document.pictureInPictureElement){
    await document.exitPictureInPicture()
    flash('退出画中画')
   }else{
    await el.requestPictureInPicture()
    flash('已开启画中画')
   }
  }catch{flash('画中画暂不可用')}
 }

 async function toggleFullscreen(){
  const el=video.current
  if(!el)return
  try{
   if(document.fullscreenElement)await document.exitFullscreen()
   else await el.requestFullscreen()
  }catch{}
 }

 useEffect(()=>{
  if(!item)return
  video.current?.focus({preventScroll:true})
  const onKey=(e:KeyboardEvent)=>{
   if(e.metaKey||e.ctrlKey||e.altKey)return
   const target=e.target as HTMLElement|null
   const tag=target?.tagName||''
   if(['INPUT','TEXTAREA','SELECT'].includes(tag)&&e.key!=='Escape')return
   if(e.key===' '&&tag==='BUTTON')return
   const el=video.current
   if(!el)return
   if(e.key===' '||e.key==='k'||e.key==='K'){
    e.preventDefault()
    if(el.paused){el.play().catch(()=>{});flash('播放')}
    else{el.pause();flash('暂停')}
   }else if(e.key==='ArrowLeft'){
    e.preventDefault();seek(-10)
   }else if(e.key==='ArrowRight'){
    e.preventDefault();seek(10)
   }else if(e.key==='ArrowUp'){
    e.preventDefault()
    el.muted=false
    el.volume=Math.min(1,Math.round((el.volume+0.1)*10)/10)
    flash('音量 '+Math.round(el.volume*100)+'%')
   }else if(e.key==='ArrowDown'){
    e.preventDefault()
    el.volume=Math.max(0,Math.round((el.volume-0.1)*10)/10)
    flash('音量 '+Math.round(el.volume*100)+'%')
   }else if(e.key==='m'||e.key==='M'){
    e.preventDefault()
    el.muted=!el.muted
    flash(el.muted?'已静音':'取消静音')
   }else if(e.key==='f'||e.key==='F'){
    e.preventDefault();toggleFullscreen()
   }else if(e.key==='p'||e.key==='P'){
    e.preventDefault();togglePiP()
   }else if((e.key==='n'||e.key==='N')&&nextEp>=0){
    e.preventDefault();change(line,nextEp)
   }else if(e.key==='['||e.key===']'){
    e.preventDefault()
    const next=Math.min(2,Math.max(0.5,Math.round((el.playbackRate+(e.key===']'?0.25:-0.25))*100)/100))
    el.playbackRate=next
    flash(next+' 倍速')
   }
  }
  window.addEventListener('keydown',onKey)
  return ()=>window.removeEventListener('keydown',onKey)
 },[item,line,ep,active])

 async function loadSubtitle(file:File){
  const text=await file.text()
  const vtt=srtToVtt(text)
  const url=URL.createObjectURL(new Blob([vtt],{type:'text/vtt;charset=utf-8'}))
  setSubtitle({url,label:file.name.replace(/\.(srt|vtt)$/i,'')})
  flash('已加载字幕')
 }

 function handleTouchEnd(e:TouchEvent<HTMLDivElement>){
  if(!item||e.changedTouches.length!==1)return
  const rect=e.currentTarget.getBoundingClientRect()
  const x=e.changedTouches[0].clientX-rect.left
  const side=x<rect.width*0.33?'left':x>rect.width*0.67?'right':''
  if(!side)return
  const now=Date.now()
  if(lastTap.current.side===side&&now-lastTap.current.time<300){
   seek(side==='right'?10:-10)
   lastTap.current={time:0,side:''}
  }else{
   lastTap.current={time:now,side}
  }
 }

 const orderedEpisodes=reverse?(variety?chronology:[...episodeIndices].reverse()):episodeIndices

 return <div className="player">
  <div className="playerTitle"><button className="icon" onClick={close} aria-label="退出播放"><ChevronLeft/></button><h2>{film.title}</h2><small>{preview?'预告片':item?.label}</small></div>
  <div className="screen" onTouchEnd={handleTouchEnd}>
   {embed?<iframe allow="autoplay; fullscreen; picture-in-picture" src={'https://www.youtube-nocookie.com/embed/'+film.trailer+'?autoplay=1'} title={film.title}/>:
   item?<video controls ref={video} tabIndex={-1} playsInline poster={film.wide} onRateChange={e=>{const rate=e.currentTarget.playbackRate;if(rate>0)onSpeed(rate)}}>
    {subtitle?<track default key={subtitle.url} kind="subtitles" label={subtitle.label} src={subtitle.url}/>:item.subtitles?.map((s,i)=><track key={s.url} default={i===0} kind="subtitles" label={s.label} src={s.url}/>)}
   </video>:
   <div className="failure"><TriangleAlert/><strong>暂无可用播放源</strong><div className="actions">{external&&<a href={external} target="_blank" rel="noreferrer">前往 YouTube</a>}</div></div>}
   {hud&&<div className="hud" aria-live="polite">{hud}</div>}
   {failure&&<div className="failure"><TriangleAlert/><strong>无法加载这条线路</strong><div className="actions"><button className="primary" onClick={()=>change(line,ep)}>重新加载</button>{preview&&external&&<a href={external} target="_blank" rel="noreferrer">前往 YouTube</a>}</div></div>}
  </div>
  {item&&<div className="toolRow">
   <button onClick={()=>seek(-10)} title="左方向键"><RotateCcw size={17}/>10 秒</button>
   <button onClick={()=>seek(10)} title="右方向键"><RotateCw size={17}/>10 秒</button>
   <select aria-label="倍速" value={speed} onChange={e=>{if(video.current)video.current.playbackRate=Number(e.target.value)}}>{[...new Set([.5,.75,1,1.25,1.5,1.75,2,speed])].sort((a,b)=>a-b).map(x=><option key={x} value={x}>{x} 倍速</option>)}</select>
   <label title="支持 VTT / SRT 字幕"><Captions size={18}/>{subtitle?subtitle.label:'字幕'}<input type="file" accept=".vtt,.srt" hidden onChange={e=>{const file=e.target.files?.[0];if(file)loadSubtitle(file);e.currentTarget.value=''}}/></label>
   {subtitle&&<button className="subClear" aria-label="清除字幕" title="清除字幕" onClick={()=>setSubtitle(null)}><X size={14}/></button>}
   {canPiP&&<button onClick={togglePiP} title="快捷键 P"><PictureInPicture2 size={17}/>画中画</button>}
   {prevEp>=0&&<button onClick={()=>change(line,prevEp)}><Rewind size={16}/>{variety?'上一期':'上一集'}</button>}
   {nextEp>=0&&<button onClick={()=>change(line,nextEp)} title="快捷键 N">{variety?'下一期':'下一集'}<FastForward size={16}/></button>}
   <select aria-label="播放线路" value={line} onChange={e=>switchLine(Number(e.target.value),true)}>{lines.map((l,i)=><option key={i} disabled={matchingEpisode(active,ep,l)<0} value={i}>{l.name}</option>)}</select>
  </div>}
  {hint&&<p>{hint}</p>}
  {active?.episodes.length>1&&<div className="epSection">
   {active.episodes.length>12&&<div className="epBar"><small>共 {active.episodes.length} {variety?'期':'集'}</small><button onClick={()=>setReverse(!reverse)}><ArrowUpDown size={14}/>{reverse!==variety?'倒序':'正序'}</button></div>}
   <div className="chips">{orderedEpisodes.map(i=><button key={i} className={i===ep?'selected':''} onClick={()=>change(line,i)}>{active.episodes[i].label}</button>)}</div>
  </div>}
  {preview&&<div className="outlinks">{film.store&&<a href={film.store} target="_blank" rel="noreferrer">在 Apple TV 查看正片 <ExternalLink size={14}/></a>}{external&&<a href={external} target="_blank" rel="noreferrer">YouTube 预告 <ExternalLink size={14}/></a>}</div>}
  <div className="playerFoot">
   {initial.position>1&&!attempt&&<small>已从 {clock(initial.position)} 继续播放</small>}
   {item&&<small className="shortcuts">空格 播放/暂停 · ←/→ 快退/进 · ↑/↓ 音量 · [/] 倍速 · M 静音 · F 全屏 · P 画中画</small>}
  </div>
 </div>
}
