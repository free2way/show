import {test} from 'node:test'
import assert from 'node:assert/strict'
import {merge,matches,adjacentEpisode,resumeTarget,matchingEpisode,restoreBackup,chooseNext,parseEpisodes,clock,srtToVtt,findRelatedSources,direct,parseBackup,type Film} from '../src/library.ts'
import {convert,library,parseSources,serve,search,pingSource,clearSearchCache} from '../server.mjs'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {createServer} from 'node:http'

const film:Film={id:'f',title:'沙丘2',tags:['科幻'],kind:'电影',year:'2024',original:'Dune: Part Two',poster:'dune',cast:['赞达亚']}
const line=(name:string)=>({name,episodes:[{label:'正片',url:'https://example.org/'+name+'.m3u8'}]})

test('中文、英文、全角及组合关键词',()=>{
 assert.ok(matches(film,'沙丘 ２ 赞达亚'))
 assert.ok(matches(film,'DUNE 2024'))
 assert.ok(!matches(film,'沙丘 2021'))
})

test('同名同年合并，按豆瓣 ID 处理年份冲突，保留翻拍片并补全空年份与元信息',()=>{
 const a={...film,douban:'12345',id:'a',lines:[line('a')]}
 const b={...a,id:'b',year:'2023',lines:[line('b')]}
 const result=merge([film,a,b,b,{...film,id:'c',year:'2020'}])
 assert.equal(result.length,2)
 assert.deepEqual(result[0].lines,[line('a'),line('b')])
 assert.equal(merge([a,{...b,year:a.year,douban:'99999'}]).length,2)
 // Empty year merges into unique title+kind match and backfills metadata
 const noYear:Film={id:'cms:1',title:'星际穿越',kind:'电影',year:'',tags:['科幻'],poster:'',lines:[line('online')]}
 const catalogItem:Film={id:'movie157336',title:'星际穿越',kind:'电影',year:'2014',tags:['科幻'],poster:'/art/p.jpg',rating:8.5}
 const merged=merge([catalogItem,noYear])
 assert.equal(merged.length,1)
 assert.equal(merged[0].id,'movie157336')
 assert.equal(merged[0].lines?.length,1)
 assert.equal(merged[0].rating,8.5)
})

test('相关在线片源候选匹配处理年份差异与别名',()=>{
 const detail:Film={id:'movie693134',title:'沙丘2',original:'Dune: Part Two',kind:'电影',year:'2024',tags:['科幻'],poster:''}
 const candidates:Film[]=[
  {id:'cms:1',title:'沙丘2',kind:'电影',year:'2023',tags:['科幻'],poster:'',lines:[line('src1')]},
  {id:'cms:2',title:'沙丘2：预告花絮',kind:'电影',year:'2024',tags:['科幻'],poster:'',lines:[line('src2')]},
  {id:'cms:3',title:'完全无关影片',kind:'电影',year:'2024',tags:['科幻'],poster:'',lines:[line('src3')]}
 ]
 const related=findRelatedSources(detail,candidates)
 assert.equal(related.length,2)
 assert.equal(related[0].id,'cms:1')
})

test('换源排除已失败线路和缺集线路',()=>{
 const lines=[line('a'),line('b'),line('c')]
 assert.equal(chooseNext(lines,0,0,new Set([1])),2)
 assert.equal(chooseNext(lines,1,1,new Set()),-1)
})

test('自定义剧集、海报校验与时长格式化',()=>{
 assert.equal(parseEpisodes('特别篇|https://example.org/a.mp4')[0].label,'特别篇')
 assert.throws(()=>parseEpisodes('file:///test'))
 assert.equal(clock(3661),'01:01:01')
 const custom=direct('测试片',[{label:'正片',url:'https://example.org/v.mp4'}],'电影',{year:'2025',poster:'https://example.org/p.jpg'})
 assert.equal(custom.year,'2025')
 assert.equal(custom.poster,'https://example.org/p.jpg')
 assert.throws(()=>direct('坏海报',[{label:'正片',url:'https://example.org/v.mp4'}],'电影',{poster:'javascript:alert(1)'}))
 assert.throws(()=>direct('坏年份',[{label:'正片',url:'https://example.org/v.mp4'}],'电影',{year:'25'}))
})

test('SRT 字幕自动转换为 WebVTT',()=>{
 const srt='\uFEFF1\r\n00:00:01,500 --> 00:00:04,250\r\n你好，流光 TV\r\n\r\n2\r\n00:00:05,000 --> 00:00:07,000\r\n第二行字幕'
 const vtt=srtToVtt(srt)
 assert.ok(vtt.startsWith('WEBVTT\n\n'))
 assert.ok(vtt.includes('00:00:01.500 --> 00:00:04.250'))
 assert.ok(vtt.includes('00:00:05.000 --> 00:00:07.000'))
 // Already VTT passes through
 assert.equal(srtToVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi'),'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi')
})

test('备份数据校验与恢复解析',()=>{
 const valid=JSON.stringify({version:1,list:[film],custom:[],records:[],disabled:['测试源'],speed:1.5,auto:false,privacy:true})
 const parsed=parseBackup(valid)
 assert.equal(parsed.list?.length,1)
 assert.equal(parsed.speed,1.5)
 assert.equal(parsed.auto,false)
 assert.equal(parsed.privacy,true)
 assert.throws(()=>parseBackup('not json'))
 assert.throws(()=>parseBackup('{}'))
})

test('TVBox 只接受可搜索 HTTP JSON 站点，过滤脚本和重复配置',()=>{
 const site={type:1,name:'a',api:'https://example.org/feed?ac=list'}
 const result=parseSources({sites:[site,{...site,type:3,api:'csp_sample'},{...site,api:'https://example.org/feed'},{...site,api:'https://example.org/feed2',searchable:0}]})
 assert.equal(result.length,1)
 assert.equal(result[0].name,'a')
 assert.equal(result[0].url,'https://example.org/feed')
 assert.match(result[0].id,/^[a-f0-9]{16}$/)
})

test('PandaTv 原生 API 配置只导入启用的 JSON 接口，保留 LibreTV 兼容性',()=>{
 const api='https://example.org/api.php/provide/vod/'
 const result=parseSources({sources:[
  {name:'Panda',api,enabled:true,priority:70,fingerprints:[[1]]},
  {name:'重复',url:api.slice(0,-1)},
  {name:'停用',api:api+'disabled',enabled:false},
  {name:'过滤',api:api+'adult',isAdult:true},
  {name:'本地规则',api:'assets://panda/drpy.js'},
  {name:'Libre',url:api+'other',browseOnly:true},null
 ]})
 assert.deepEqual(result,parseSources([{name:'Panda',url:api},{name:'Libre',url:api+'other',browseOnly:true}]))
})

test('解析线路和剧集，优先直链，拒绝非 HTTP URL',()=>{
 const item=convert({vod_name:'电视剧',vod_id:1,type_name:'国产剧',vod_play_from:'web$$$m3u8',vod_play_url:'跳转$https://example.org/demo.html$$$1$https://example.org/a.m3u8#2$https://example.org/b.m3u8#3$javascript:alert(1)'},{id:'1',name:'家庭'})
 assert.equal(item.lines.length,1);assert.equal(item.lines[0].episodes.length,2);assert.equal(item.kind,'剧集')
})

test('媒体文件夹按集数自然排序，支持多格式海报、分季标签与同名 VTT 字幕',()=>{
 const arr=library([
  '剧 (2022)/S01/1.mp4',
  '剧 (2022)/S01/1.zh.vtt',
  '剧 (2022)/S01/2.mp4',
  '剧 (2022)/poster.webp',
  '电影.mp4',
  '电影.vtt',
  '电影.png'
 ])
 assert.equal(arr.length,2)
 assert.equal(arr[0].year,'2022')
 assert.equal(arr[0].poster,'/media/%E5%89%A7%20(2022)/poster.webp')
 assert.equal(arr[0].lines[0].episodes[0].label,'S01 · 1')
 assert.equal(arr[0].lines[0].episodes[0].subtitles?.[0].label,'zh')
 assert.equal(arr[1].poster,'/media/%E7%94%B5%E5%BD%B1.png')
 assert.equal(arr[1].lines[0].episodes[0].subtitles?.[0].label,'默认字幕')
})

test('聚合搜索支持 TTL 缓存与强制刷新',async t=>{
 clearSearchCache()
 let hits=0
 const upstream=createServer((req,res)=>{
  hits++
  res.writeHead(200,{'Content-Type':'application/json'})
  res.end(JSON.stringify({list:[{vod_id:hits,vod_name:'沙丘2',type_name:'科幻片',vod_year:'2024',vod_play_from:'m3u8',vod_play_url:'正片$https://example.org/dune.m3u8'}]}))
 }).listen(0,'127.0.0.1')
 await once(upstream,'listening')
 t.after(()=>upstream.close())
 const addr=upstream.address()
 assert.ok(addr&&typeof addr==='object')
 const source={id:'0',name:'测试源',url:`http://127.0.0.1:${addr.port}/vod`}
 const r1=await search(source,'沙丘2')
 const r2=await search(source,'沙丘2')
 assert.equal(hits,1)
 assert.equal(r1[0].id,r2[0].id)
 const r3=await search(source,'沙丘2',{fresh:true})
 assert.equal(hits,2)
 assert.notEqual(r3[0].id,r1[0].id)
})

test('片源连通性探测 pingSource 返回延迟与可用状态',async t=>{
 const okServer=createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':'application/json'})
  res.end(JSON.stringify({total:42,list:[{vod_id:1,vod_name:'演示'}]}))
 }).listen(0,'127.0.0.1')
 const badServer=createServer((req,res)=>{
  res.writeHead(503).end()
 }).listen(0,'127.0.0.1')
 await Promise.all([once(okServer,'listening'),once(badServer,'listening')])
 t.after(()=>{okServer.close();badServer.close()})
 const okAddr=okServer.address(),badAddr=badServer.address()
 assert.ok(okAddr&&typeof okAddr==='object'&&badAddr&&typeof badAddr==='object')
 const good=await pingSource({id:'0',name:'快源',url:`http://127.0.0.1:${okAddr.port}/vod`})
 assert.equal(good.ok,true)
 assert.equal(good.total,42)
 assert.ok(good.ms>=0)
 const bad=await pingSource({id:'1',name:'坏源',url:`http://127.0.0.1:${badAddr.port}/vod`})
 assert.equal(bad.ok,false)
 assert.equal(bad.error,'HTTP 503')
})

test('生产服务支持本地拖动、无效范围、SPA 回退、异常 URI 与配置隔离',async t=>{
 const dist=await mkdtemp(join(tmpdir(),'luma-fixture-'))
 t.after(()=>rm(dist,{recursive:true,force:true}))
 await writeFile(join(dist,'index.html'),'流光 TV')
 await writeFile(join(dist,'bunny.mp4'),Buffer.alloc(50))
 const s=serve(dist,'').listen(0,'127.0.0.1')
 await once(s,'listening')
 t.after(()=>s.close())
 const addr=s.address()
 assert.ok(addr&&typeof addr==='object')
 const url='http://127.0.0.1:'+addr.port
 const r=await fetch(url+'/bunny.mp4',{headers:{Range:'bytes=5-12'}})
 assert.equal(r.status,206);assert.equal((await r.arrayBuffer()).byteLength,8)
 assert.equal((await fetch(url+'/bunny.mp4',{headers:{Range:'bytes=9999999999-'}})).status,416)
 assert.equal((await fetch(url+'/sources.json')).status,404)
 assert.equal((await fetch(url+'/api/search?id=9999&q=test')).status,400)
 assert.equal((await fetch(url+'/api/ping?id=9999')).status,404)
 assert.equal((await fetch(url+'/media/%E0%A4%A')).status,400)
 assert.equal((await fetch(url+'/api/library',{method:'POST'})).status,405)
 const spa=await fetch(url+'/discover')
 assert.equal(spa.status,200)
 assert.ok((await spa.text()).includes('流光 TV'))
})

test('分类区分剧情片、多个配音版本和连续剧，排除网页线路',()=>{
 const source={id:'a',name:'源'}
 const item=convert({type_name:'剧情片',vod_play_url:'HD国语$https://example.org/a.mp4#HD中字$https://example.org/b.mp4'},source)
 assert.equal(item.kind,'电影')
 assert.equal(item.lines[0].source,'源')
 assert.equal(convert({type_name:'喜剧片',vod_play_url:'网页$https://example.org/view.html?x=1'},source).lines.length,0)
 assert.equal(convert({type_name:'国产剧',vod_play_url:'第01集$https://example.org/v.m3u8'},source).kind,'剧集')
})

test('同名缺年份的合并不依赖返回顺序，翻拍和类别冲突保留为候选',()=>{
 const missing={...film,id:'cms:x',year:'',lines:[line('u')]}
 for(const items of [[film,missing],[missing,film]]){
  const merged=merge(items)
  assert.equal(merged.length,1)
  assert.equal(merged[0].year,'2024')
 }
 const other={...film,year:'2012',id:'other'}
 assert.equal(merge([film,other,missing]).length,3)
 const a={...film,douban:'12345'}
 assert.equal(merge([a,{...a,id:'other',kind:'剧集'}]).length,2)
})

test('按季集换线和恢复进度，拒绝缺集、错季和歧义',()=>{
 const episodes=(name:string,...labels:string[])=>({name,episodes:labels.map((label,i)=>({label,url:'https://example.org/'+name+i}))})
 const a=episodes('原','第01集','第02集','第03集')
 const gap=episodes('缺','第1集','第3集')
 const reversed=episodes('倒序','第2集','第1集')
 assert.equal(chooseNext([a,gap,reversed],0,1,new Set()),2)
 assert.equal(matchingEpisode(a,1,reversed),0)
 assert.equal(adjacentEpisode(reversed,1,1),0)
 assert.equal(adjacentEpisode(gap,0,1),-1)
 assert.equal(matchingEpisode(a,1,episodes('重复','E02','第2集')),-1)
 assert.equal(matchingEpisode(episodes('1','S01E02'),0,episodes('2','第二季','S02E02')),-1)
 assert.equal(matchingEpisode(episodes('1','S01 · 02'),0,episodes('2','第1季第2集')),0)
 const r={film:{...film,lines:[a]},episode:1,line:0,position:10,duration:30,when:1,preview:false}
 assert.deepEqual(resumeTarget([gap,reversed],r),{line:1,episode:0,same:false})
 assert.equal(resumeTarget([gap,reversed],r,0),undefined)
})

test('导入拒绝损坏字段、未知版本、非法链接和越界进度，写入失败回滚',()=>{
 const f={...film,poster:'',lines:[line('a')]}
 const r={film:f,episode:0,line:0,position:10,duration:30,when:1,preview:false}
 assert.equal(parseBackup(JSON.stringify({custom:[f],records:[r]})).records?.length,1)
 for(const invalid of [
  {version:2,list:[]},{list:[film,{...f,tags:[5]}]},{custom:[{...f,lines:[{}]}]},
  {list:[{...f,store:'file:///foo'}]},{records:[{...r,episode:1}]},{auto:'yes'}
 ])assert.throws(()=>parseBackup(JSON.stringify(invalid)))
 const values=new Map([['luma:list','old']])
 const storage={
  getItem:(k:string)=>values.get(k)??null,
  setItem:(k:string,v:string)=>{if(k==='luma:records')throw Error('quota');values.set(k,v)},
  removeItem:(k:string)=>values.delete(k)
 }as unknown as Storage
 assert.throws(()=>restoreBackup(storage,{list:[f],speed:2,records:[r]}))
 assert.deepEqual([...values],[['luma:list','old']])
})

test('兼容 LibreTV、LunaTV，同一站点重排后 ID 不变',()=>{
 const a={name:'A',url:'https://example.org/feed/'}
 const b={name:'B',url:'https://example.org/other'}
 const id=parseSources([a,b])[0].id
 assert.equal(parseSources({sources:[b,a]})[1].id,id)
 assert.equal(parseSources({api_site:{a:{name:'A',api:a.url}}})[0].id,id)
 assert.equal(parseSources([a,{...a,url:'https://example.org/feed?'},{...b,enabled:false}]).length,1)
})

test('同一关键词并发访问只请求上游一次',async t=>{
 let hits=0
 const upstream=createServer((_,res)=>{hits++;res.end('{"list":[]}')}).listen(0,'127.0.0.1')
 await once(upstream,'listening')
 t.after(()=>upstream.close())
 const addr=upstream.address()
 assert.ok(addr&&typeof addr==='object')
 const source={id:'a',name:'模拟',url:'http://127.0.0.1:'+addr.port}
 await Promise.all(Array.from({length:8},()=>search(source,'同一个片名',{fresh:true})))
 assert.equal(hits,1)
})

test('开启口令后静态页、API、私有媒体统一认证',async t=>{
 const server=serve(undefined,'test-only').listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 const addr=server.address()
 assert.ok(addr&&typeof addr==='object')
 const base='http://127.0.0.1:'+addr.port
 for(const path of ['/','/api/library','/media/example.mp4','/api/sources']){
  assert.equal((await fetch(base+path)).status,401)
 }
 const headers={Authorization:'Basic '+Buffer.from('luma:test-only').toString('base64')}
 assert.equal((await fetch(base+'/api/library',{headers})).status,200)
})

test('完整内置片单包含空预告字段也能导出再导入',async()=>{
 const list=JSON.parse(await readFile(new URL('../src/catalog.json',import.meta.url),'utf8'))
 assert.deepEqual(parseBackup(JSON.stringify({version:1,list})).list,list)
})
test('同一站点并发上限生效，任务完成后可继续查询',async t=>{
 const upstream=createServer((_,res)=>res.end('{"list":[]}')).listen(0,'127.0.0.1')
 await once(upstream,'listening')
 t.after(()=>upstream.close())
 const addr=upstream.address()
 assert.ok(addr&&typeof addr==='object')
 const source={id:'x',name:'单站并发',url:'http://127.0.0.1:'+addr.port}
 const requests=['a','b','c','d'].map(q=>search(source,q))
 await assert.rejects(search(source,'e'),/busy/)
 await Promise.all(requests)
 assert.deepEqual(await search(source,'e'),[])
})
