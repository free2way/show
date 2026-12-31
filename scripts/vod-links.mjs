import {browse,search,sources} from '../server.mjs'

// Use the same discovery, duplicate removal and fallback logic as the web app.
const args=process.argv.slice(2)
const showUrls=args.includes('--urls')
const byCategory=args.includes('--browse')
const [name,term,page='1']=args.filter(x=>!['--urls','--browse'].includes(x))

async function main(){
  const list=await sources()
  if(!name){
    console.table(list.map(s=>({片源:s.name,模式:s.browseOnly?'仅分类':'搜索和分类',候选:!!s.candidate})))
    console.log('用法：npm run vod:links -- 片源名 片名 [--urls]，或加 --browse 并使用分类名和页码。')
    return
  }
  const source=list.find(s=>s.name===name)
  if(!source)throw Error('找不到这个来源。请先运行 npm run vod:refresh 或配置 sources.json。')
  if(!term?.trim())throw Error('请输入片名或分类。')
  if(!byCategory&&source.browseOnly)throw Error('该来源仅支持分类，请使用 --browse 电影 1 等参数。')
  const films=byCategory?(await browse(source,term,Number(page))).items:await search(source,term)
  const results=films.map(({title,year,lines})=>({title,year,lines:lines.map(line=>({
    name:line.name,
    episodes:line.episodes.map(({label,url})=>showUrls?{label,url}:{label,host:new URL(url).host})
  }))}))
  console.log(JSON.stringify(results,null,2))
}

main().catch(error=>{
  console.error(error.message)
  process.exitCode=1
})
