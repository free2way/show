import {useEffect,useMemo,useState} from 'react'
import {mergeFeed,recentFirst,type Film,type Source} from './library'

type Batch={items:Film[],options:string[],more:boolean}
type Result=Batch&{source:string,page:number}
const interval=5*60*1000

// Each source has its own classification scheme. Only the server knows its type IDs.
export function useBrowse(kind:string,sources:Source[],genre:string){
 const key=JSON.stringify([kind,genre,sources.map(s=>s.id)])
 const [state,setState]=useState({key,page:1,tick:0})
 if(state.key!==key)setState({key,page:1,tick:state.tick})
 const [data,setData]=useState<{key:string,rows:Result[]}>({key,rows:[]})
 const [pending,setPending]=useState(false)
 const [failures,setFailures]=useState(0)
 const page=state.key===key?state.page:1
 const refresh=()=>setState(prev=>({key,page:1,tick:prev.tick+1}))
 const more=()=>setState(prev=>({key,page:page+1,tick:prev.tick}))
 const rows=useMemo(()=>data.key===key?data.rows:[],[key,data])
 useEffect(()=>{
  if(!kind||!sources.length){
   setData({key,rows:[]});setFailures(0);setPending(false)
   return
  }
  const controller=new AbortController()
  const {signal}=controller
  const previous=page===1?[]:rows.filter(r=>r.page!==page)
  const results:Result[]=[]
  const queue=sources.map((s,offset)=>({s,offset})).filter(({s})=>!previous.some(r=>r.source===s.id&&!r.more))
  setPending(true);setFailures(0)
  let cursor=0,failed=0
  async function worker(){
   while(cursor<queue.length&&!signal.aborted){
    const {s,offset}=queue[cursor++]
    const params=new URLSearchParams({id:s.id,kind,pg:String(page),offset:String(offset),genre})
    try{
     const res=await fetch('/api/browse?'+params,{signal})
     if(!res.ok)throw Error('片库暂不可用')
     const batch:Batch=await res.json()
     if(signal.aborted)return
     results.push({...batch,source:s.id,page})
     setData({key,rows:[...previous,...results]})
    }catch{if(!signal.aborted)failed++}
   }
  }
  Promise.all(Array.from({length:Math.min(4,queue.length)},worker)).then(()=>{
   if(signal.aborted)return
   setPending(false);setFailures(failed)
  })
  return ()=>controller.abort()
 },[key,page,state.tick])
 useEffect(()=>{
  if(kind!=='最新'||page!==1||!sources.length)return
  const timer=setInterval(()=>{if(!document.hidden)refresh()},interval)
  return ()=>clearInterval(timer)
 },[key,page])
 const films=useMemo(()=>{
  const ordered=[...rows].sort((a,b)=>sources.findIndex(s=>s.id===a.source)-sources.findIndex(s=>s.id===b.source))
  return mergeFeed(ordered.flatMap(r=>r.items)).sort(recentFirst)
 },[rows,sources])
 const options=useMemo(()=>Array.from(new Set(rows.flatMap(r=>r.options))),[rows])
 return {films,options,pending,failures,more,refresh,canLoad:rows.some(r=>r.more)&&page<5000}
}
