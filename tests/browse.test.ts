import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {browse,convert} from '../server.mjs'
import {mergeFeed,inRegion,regionOptions,matchingEpisode,varietyOrder} from '../src/library.ts'
import {orderLines,noteStartup} from '../src/lineSpeed.ts'

test('动态片库读取子分类，翻页、选类型和缓存均独立',async t=>{
 const queries:string[]=[]
 const year=String(new Date().getUTCFullYear())
 const upstream=createServer((req,res)=>{
  const u=new URL(req.url!,'http://localhost').searchParams
  queries.push(u.toString())
  const id=u.get('t')
  const film={vod_id:10,vod_year:year,vod_name:'测试',type_name:id==='12'?'爱情片':'动作片',vod_time:year+'-06-01 11:23:01',vod_play_url:'正片$https://example.org/f.m3u8'}
  res.end(JSON.stringify({class:[{type_id:1,type_name:'电影'},{type_id:9,type_name:'动作片'},{type_id:12,type_name:'爱情片'},{type_id:13,type_name:'预告片'}],pagecount:3,list:[
   film,{...film,vod_id:11,type_name:'预告片'},{...film,vod_id:12,vod_year:'2001'},{...film,vod_id:13,vod_play_url:'https://example.org/link.html'}
  ]}))
 }).listen(0,'127.0.0.1')
 await once(upstream,'listening')
 t.after(()=>upstream.close())
 const addr=upstream.address()
 assert.ok(addr&&typeof addr==='object')
 const source={id:'test',name:'测试',url:'http://127.0.0.1:'+addr.port}
 const latest=await browse(source)
 assert.equal(latest.items.length,1)
 assert.equal(latest.items[0].updated,year+'-06-01 11:23:01')
 const a=await browse(source,'电影')
 assert.deepEqual(a.options,['动作片','爱情片'])
 assert.equal(a.items.length,2)
 assert.equal((await browse(source,'电影',2)).items[0].tags[0],'爱情片')
 assert.equal((await browse(source,'电影',3)).more,true)
 assert.ok(queries.at(-1)?.includes('pg=2&t=9'))
 const count=queries.length
 await browse(source,'电影',2,0,'动作片')
 assert.equal(count,queries.length)
 assert.equal((await browse(source,'电影',3,0,'动作片')).more,false)
 assert.equal((await browse(source,'电影',1,0,'预告片')).items.length,0)
 await assert.rejects(browse(source,'电影',0))
})

test('多源相同作品合并，保留最新日期，实测失败线降级',()=>{
 const mk=(name:string,date:string)=>({id:'cms:'+name+':5',douban:'12345',title:'样片',year:'2026',kind:'电影',updated:date,tags:['剧情片'],poster:'',lines:[{name,source:name,episodes:[{label:'正片',url:'https://example.org/'+name+'.m3u8'}]}]})
 const a=mk('a','2026-02-01'),b=mk('b','2026-05-01')
 const items=mergeFeed([a,b,a])
 assert.equal(items.length,1)
 assert.equal(items[0].updated,'2026-05-01')
 assert.equal(items[0].lines?.length,2)
 assert.equal(items[0].id,mergeFeed([b,a])[0].id)
 noteStartup(a.lines[0],null)
 assert.equal(orderLines(items[0]).lines?.[0].source,'b')
 assert.equal(items[0].lines?.[0].source,'a')
})

test('合拍地区、别名、语言和缺省地区',()=>{
 const item=(vod_area:string,type_name='日韩综艺')=>convert({vod_name:'样片',vod_id:1,type_name,vod_area},{id:'a',name:'源'})
 const film=item('中国大陆 / 香港，台湾、英国 美国/USA')
 assert.deepEqual(film.regions,['中国大陆','中国香港','中国台湾','英国','美国'])
 assert.equal(inRegion(film,'美国'),true)
 assert.equal(inRegion(film,'美'),false)
 assert.deepEqual(item('日本').regions,['日本'])
 assert.deepEqual(item('泰语').regions,[])
 assert.deepEqual(item('','大陆综艺').regions,['中国大陆'])
 assert.deepEqual(item('台湾','大陆综艺').regions,['中国台湾'])
 assert.ok(inRegion(item('日韩'),'未标注'))
 assert.deepEqual(regionOptions([item('韩国'),item(''),item('韩国')],'日本'),['日本','韩国','未标注'])
})

test('综艺优先使用子分类，按来源错开，首页包含近期更新的老节目',async t=>{
 const types=['综艺','港台综艺','日韩综艺','欧美综艺','大陆综艺']
 const year=new Date().getUTCFullYear()
 const upstream=createServer((req,res)=>{
  const id=new URL(req.url!,'http://localhost').searchParams.get('t')
  const type_name=types[Number(id||3)-1]
  res.end(JSON.stringify({class:types.map((type_name,i)=>({type_id:i+1,type_name})),pagecount:1,list:[
   {type_name,vod_name:'常青节目',vod_id:8,vod_area:'韩国',vod_year:'2009',vod_time:year+'-01-01',vod_play_url:'第1期$https://example.org/show.mp4'}
  ]}))
 }).listen(0,'127.0.0.1')
 await once(upstream,'listening')
 t.after(()=>upstream.close())
 const addr=upstream.address()
 assert.ok(addr&&typeof addr==='object')
 const source={id:'variety',name:'综艺源',url:'http://127.0.0.1:'+addr.port}
 assert.equal((await browse(source)).items[0].kind,'综艺')
 const first=await browse(source,'综艺',1,1)
 assert.deepEqual(first.options,['大陆综艺','日韩综艺','港台综艺','欧美综艺'])
 assert.deepEqual(first.items[0].tags,['日韩综艺'])
 assert.deepEqual(first.items[0].regions,['韩国'])
 assert.deepEqual((await browse(source,'综艺',2,1)).items[0].tags,['港台综艺'])
 assert.equal((await browse(source,'综艺',1,0,'欧美综艺')).more,false)
})

test('综艺按日期或期数排列，换线匹配日期且区分上下期',()=>{
 const line=(labels:string[])=>({name:'test',episodes:labels.map((label,i)=>({label,url:'https://example.org/'+i+'.mp4'}))})
 const a=line(['20261221','第20261228期上','第20261228期下'])
 const b=line(['2026-12-28（下）','2026年12月28日（上）','2026-12-21'])
 assert.deepEqual(varietyOrder(a),[1,2,0])
 assert.deepEqual(varietyOrder(a,true),[0,1,2])
 assert.deepEqual(varietyOrder(line(['第2期','第10期','第1期'])),[1,0,2])
 assert.equal(matchingEpisode(a,1,b),1)
 assert.equal(matchingEpisode(a,2,b),0)
 assert.equal(matchingEpisode(a,0,b),2)
})
