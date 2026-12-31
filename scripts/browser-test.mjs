import assert from 'node:assert/strict'
import {once} from 'node:events'
import {chromium} from 'playwright'
import {serve} from '../server.mjs'

const server=serve(undefined,'').listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
let browser,release
const slow=new Promise(resolve=>{release=resolve})
try{
 browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--mute-audio']})
 const page=await browser.newPage({reducedMotion:'reduce'})
 page.setDefaultTimeout(6500)
 const errors=[],queries=[]
 page.on('pageerror',err=>errors.push(err.message))
 const click=selector=>page.locator(selector).first().click()
 const waitVideo=seconds=>page.waitForFunction(t=>document.querySelector('video')?.currentTime>t,seconds)
 const sources=[{id:'a',name:'快源'},{id:'b',name:'慢源'},{id:'c',name:'候选源',candidate:true}]
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url())
  if(u.origin!==origin)return route.abort()
  if(u.pathname==='/api/library')return route.fulfill({json:[]})
  if(u.pathname==='/api/sources')return route.fulfill({json:sources})
  if(u.pathname==='/api/browse'){
   const id=u.searchParams.get('id'),pg=u.searchParams.get('pg')
   if(u.searchParams.get('kind')==='综艺'){
    const items=['韩国','中国大陆'].map((region,i)=>({
     id:'cms:'+id+':show'+i,title:region+'样片',kind:'综艺',tags:[i?'大陆综艺':'日韩综艺'],regions:[region],poster:'',
     year:i?'2026':'2009',updated:i?'2026-01-01':'2026-01-08',
     lines:[{name:id,episodes:['20260101','第20260108期'].map(label=>({label,url:'/bunny.mp4?episode='+label}))}]
    }))
    return route.fulfill({json:{items,options:['日韩综艺','大陆综艺'],more:false}})
   }
   const items=u.searchParams.get('kind')==='电影'?[{id:'cms:'+id+':'+pg,title:'在线电影'+pg,year:'2026',kind:'电影',updated:'2026-01-01',tags:['动作片'],poster:'',lines:[{name:id,episodes:[{label:'正片',url:'/bunny.mp4?source='+id}]}]}]:[]
   return route.fulfill({json:{items,options:['动作片'],more:pg==='1'}})
  }
  if(u.pathname!=='/api/search')return route.continue()
  const id=u.searchParams.get('id'),title=u.searchParams.get('q')
  queries.push(u.searchParams)
  if(id==='b')await slow
  const name=sources.find(s=>s.id===id).name
  const series=title==='换线样片'
  const labels=series?(id==='a'?['第1集','第2集','第3集']:['第2集','第1集']):['正片']
  const episodes=labels.map(label=>({label,url:series&&id==='a'&&label==='第2集'?'/missing.mp4':'/bunny.mp4?src='+id+'&ep='+encodeURIComponent(label)}))
  const film={id:'cms:'+id+':1',title,year:'2024',kind:series?'剧集':'电影',tags:[],poster:'',lines:[{name,source:name,episodes}]}
  await route.fulfill({json:[film]})
 })
 await page.goto(origin)
 await page.getByText('立即观看',{exact:true}).waitFor()
 await click('.hero .primary')
 await waitVideo(.3)
 assert.equal(await page.locator('[aria-label="播放线路"] option').count(),1)
 release()
 await page.locator('[aria-label="播放线路"] option').nth(1).waitFor({state:'attached'})
 assert.equal(await page.locator('[aria-label="播放线路"]').inputValue(),'0')
 assert.ok(!queries.some(q=>q.get('id')==='c'))
 await page.keyboard.press('ArrowRight')
 await waitVideo(10)
 await click('[aria-label="退出播放"]')
 await click('[aria-label="关闭"]')
 await page.reload()
 await page.getByText('立即观看',{exact:true}).waitFor()
 await click('.continue')
 await waitVideo(10)
 await click('[aria-label="退出播放"]')
 console.log('通过：慢源未完成时起播、后台追加、刷新后续播')

 async function search(title){
  await page.locator('.searchBox input').fill(title)
  await page.keyboard.press('Enter')
  await page.locator('.statuses span').nth(1).filter({hasText:'部'}).waitFor()
 }
 await search('换线样片')
 await click('.cardMain')
 await click('.episodes .chips button:nth-child(2)')
 await waitVideo(.3)
 assert.equal(await page.locator('.playerTitle small').innerText(),'第2集')
 assert.equal(await page.locator('[aria-label="播放线路"]').inputValue(),'1')
 await click('[aria-label="退出播放"]')
 await click('[aria-label="关闭"]')
 await Promise.all([page.waitForResponse(r=>r.url().includes('fresh=1')),click('.retryBtn')])
 assert.ok(queries.some(q=>q.get('fresh')==='1'))
 await search('另一个片名')
 assert.ok(queries.some(q=>q.get('q')==='另一个片名'))
 assert.ok(queries.filter(q=>q.get('q')==='另一个片名').every(q=>!q.has('fresh')))
 console.log('通过：失效线路切至倒序来源同一集、刷新不影响下一次搜索')

 await click('.profile')
 const candidate=page.locator('label.row').filter({hasText:'候选源'}).locator('input')
 assert.equal(await candidate.isChecked(),false)
 await Promise.all([page.waitForResponse(r=>r.url().includes('search?id=c')),candidate.check()])
 assert.ok(queries.some(q=>q.get('id')==='c'))
 const malformed={version:1,custom:[{id:'sample',title:'样片',kind:'电影',year:'',poster:'',tags:[1]}]}
 await page.locator('.backupRow input').setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(malformed))})
 await page.locator('.toast').filter({hasText:'原数据未更改'}).waitFor()
 await click('[aria-label="关闭"]')
 await page.setViewportSize({width:390,height:844})
 await click('.searchBox')
 await page.locator('.searchBox input:focus').waitFor()
 await page.keyboard.press('Escape')
 await page.locator('nav button').getByText('电影',{exact:true}).click()
 await page.getByText('在线电影1',{exact:true}).first().waitFor()
 await click('.loadMore button')
 await page.getByText('在线电影2',{exact:true}).first().waitFor()
 assert.equal(await page.locator('.grid .card').count(),52)
 console.log('通过：电影页在线加载、多源去重和翻页')
 await page.locator('nav button').getByText('综艺',{exact:true}).click()
 await page.getByText('韩国样片',{exact:true}).first().waitFor()
 assert.equal(await page.locator('.grid strong').first().innerText(),'韩国样片')
 assert.equal(await page.locator('.grid .card').count(),2)
 const region=page.getByLabel('地区',{exact:true})
 await region.selectOption('韩国')
 assert.equal(await page.locator('.grid .card').count(),1)
 assert.equal(new URL(page.url()).searchParams.get('region'),'韩国')
 await page.reload()
 await page.locator('.grid .cardMain').getByText('韩国样片',{exact:true}).first().waitFor()
 assert.equal(await region.inputValue(),'韩国')
 assert.equal(await page.locator('.grid .card').count(),1)
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await click('.grid .cardMain')
 assert.equal(await page.locator('.episodes .chips button').first().innerText(),'第20260108期')
 await page.getByText('播放最新一期',{exact:true}).click()
 await waitVideo(.3)
 assert.equal(await page.locator('.playerTitle small').innerText(),'第20260108期')
 await page.getByText('上一期',{exact:true}).click()
 await waitVideo(.3)
 assert.equal(await page.locator('.playerTitle small').innerText(),'20260101')
 console.log('通过：窄屏综艺、地区筛选和刷新保留、最新一期播放与切期')
 await page.route('**/api/live',route=>route.fulfill({json:[
  {id:'tv1',name:'CCTV-1',group:'央视',lines:2},
  {id:'tv2',name:'浙江卫视',group:'卫视',lines:1}
 ]}))
 const attempts=[]
 await page.route('**/api/live/**/*.m3u8',route=>{
  attempts.push(new URL(route.request().url()).pathname)
  return route.fulfill({contentType:'application/vnd.apple.mpegurl',body:'invalid'})
 })
 await page.goto(origin+'/?page=直播')
 await page.locator('.tvError').waitFor({timeout:30000})
 assert.ok(attempts.includes('/api/live/tv1/0.m3u8')&&attempts.includes('/api/live/tv1/1.m3u8'))
 await page.getByRole('button',{name:'收藏CCTV-1',exact:true}).click()
 await page.locator('.tvSearch input').fill('浙江')
 await click('.tvRow strong')
 assert.equal(await page.locator('.tvTitle h1').innerText(),'浙江卫视')
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.reload()
 await page.locator('.tvTabs').getByText('收藏').click()
 assert.equal(await page.locator('.tvRow strong').first().innerText(),'CCTV-1')
 await click('nav button')
 assert.equal(await page.locator('.tvScreen').count(),0)
 console.log('通过：直播自动换线、失败提示、搜索、切台、收藏和退出')
 // A browser can advertise native HLS support while rejecting segmented video.
 // Exercise the related-season shortcut with a broken playlist and a working backup.
 await page.addInitScript(()=>{
  const original=HTMLMediaElement.prototype.canPlayType
  HTMLMediaElement.prototype.canPlayType=function(type){
   return type==='application/vnd.apple.mpegurl'?'maybe':original.call(this,type)
  }
 })
 await page.route('**/api/sources',route=>route.fulfill({json:sources.slice(0,2)}))
 await page.route('**/api/search?*',route=>{
  const id=new URL(route.request().url()).searchParams.get('id')
  const source=sources.find(s=>s.id===id).name
  return route.fulfill({json:[{
   id:'cms:'+id+':season',title:id==='a'?'真探 第一季':'真探第一季',year:'2014',
   kind:'剧集',tags:[],poster:'',lines:[{source,name:source,episodes:[
    {label:id==='a'?'第1集':'第01集',url:id==='a'?'/broken.m3u8':'/bunny.mp4'}
   ]}]
  }]})
 })
 let hlsRequest=false
 await page.route('**/broken.m3u8',route=>{
  hlsRequest=['xhr','fetch'].includes(route.request().resourceType())
  return route.fulfill({contentType:'application/vnd.apple.mpegurl',body:'invalid'})
 })
 await page.goto(origin+'/?page=搜索&q=真探')
 await page.locator('.grid .cardMain').getByText('真探',{exact:true}).first().click()
 await page.locator('.relatedInfo').filter({hasText:'慢源'}).waitFor()
 assert.equal(await page.locator('.relatedItem').count(),1)
 await click('.relatedItem .primary')
 await waitVideo(.3)
 assert.ok(hlsRequest)
 assert.equal(await page.locator('[aria-label="播放线路"] option').count(),2)
 assert.equal(await page.locator('[aria-label="播放线路"]').inputValue(),'1')
 assert.equal(await page.locator('.playerTitle small').innerText(),'第01集')
 console.log('通过：Chrome 声明可能支持 HLS 时使用 hls.js，相关片源同季合并并自动换到同一集')
 assert.deepEqual(errors,[])
 console.log('通过：候选源需手动开启、异常备份拒绝、窄屏搜索聚焦')
}finally{
 release()
 await browser?.close()
 server.closeAllConnections()
 server.close()
}
