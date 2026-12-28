// Search uses user-supplied public terms or a fixed vocabulary. No frames or file names leave the browser.
import {get,put,source} from './store.js'
import {accept,open,release,seek,cuts,sec,check,distance,capture,candidate} from './media.js'
import {makePlan,ratio} from './graph.js'
const MB=1024**2
function guess(p){
 if(p.light<44)return ['夜色','night city',['night sky','street lights']]
 if(p.b>p.r*1.14&&p.b>p.g*1.03)return ['蓝色画面','ocean waves',['blue sky','river']]
 if(p.g>1.06*p.r&&p.g>1.09*p.b)return ['绿色画面','forest',['park','grass']]
 if(p.r>1.35*p.b&&p.r>p.g*1.09)return ['暖色画面','sunset',['sunrise','autumn']]
 if(p.light>183)return ['明亮画面','clouds',['snow','beach']]
 return ['中性色画面','city skyline',['street','university campus']]
}
export async function guide(doc,c,job,warnings){
 const m=doc.assets.find(m=>m.id===c.id&&m.kind==='video')
 if(!m)throw Error('请先在参考视频拆镜节点放入一条视频。')
 const el=await open(source(doc.id,m.id),'video',job.signal)
 try{
  const a=c.fromSec,b=c.toSec||m.duration
  if(b-a<.08||b>m.duration+.001)throw Error('请检查参考片的起止秒数。')
  const marks=await cuts(el,a,b,c,job.signal,p=>job.update('在浏览器内拆分参考镜头',p*.8))
  const references=[]
  for(let i=1;i<marks.length;i++){
   const start=marks[i-1],end=marks[i]
   await seek(el,(start+end)/2,job.signal)
   const shot=capture(el),[label,query,alternatives]=guess(shot)
   references.push({...shot,label,query,alternatives,start,end,sec:sec(end-start),fingerprint:[m.id,start,end].join('_')})
  }
  warnings.push('浏览器按颜色、亮度提供检索词，请先核对或改词。识别物体和场景可使用桌面模型。')
  return {type:'guide',src:m.id,references,shape:ratio(m),seconds:sec(b-a),fps:25,summary:references.length+' 镜 · '+sec(b-a)+' 秒'}
 }finally{release(el)}
}
function trusted(str){
 try{const u=new URL(str)
  return ['https://upload.wikimedia.org','https://thumb.wikimedia.org'].includes(u.origin)&&u.pathname.startsWith('/wikipedia/commons/')&&!u.username&&!u.password&&!u.hash
 }catch{return false}
}
function silent(info){
 const md=Object.fromEntries((info.metadata||[]).map(m=>[m.name,m.value]))
 if('audio' in md)return false
 if(info.mime==='video/webm'&&md.video)return true
 return Array.isArray(md.streams)&&md.streams.length>0&&md.streams.every(s=>s.value?.some(row=>row.name==='type'&&row.value==='Theora'))
}
function parse(page,kind){
 const vid=kind==='video',info=(vid?page.videoinfo:page.imageinfo)?.[0]
 if(!info||!trusted(info.thumburl))return
 const field=k=>String(info.extmetadata?.[k]?.value||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,600)
 const license=field('LicenseShortName'),author=field('Attribution')||field('Artist')
 if(!/^(CC BY(-SA)? [1-4]\.[05]|CC0( 1\.0)?|Public domain)$/i.test(license)||field('Restrictions'))return
 let licenseUrl=field('LicenseUrl').replace('http://','https://')
 if(!licenseUrl.startsWith('https://creativecommons.org/'))licenseUrl=/cc0/i.test(license)?'https://creativecommons.org/publicdomain/zero/1.0/':''
 if(/^cc by/i.test(license)&&(!author||!licenseUrl.includes('/licenses/')))return
 const id=Number(page.pageid),duration=vid?+info.duration:0,formats=[]
 if(!Number.isSafeInteger(id)||info.width<100||info.height<100)return
 if(vid){
  if(!(duration>.1&&duration<=3600)||!silent(info))return
  for(const f of info.derivatives||[]){
   const bytes=Math.ceil(f.bandwidth*duration/8)
   if(!trusted(f.src)||!f.src.split('?')[0].endsWith('.webm')||!(bytes>0&&bytes<=96*MB&&f.width&&f.height))continue
   formats.push({url:f.src,bytes,height:Math.min(+f.width,+f.height)})
  }
 }else if(!['image/jpeg','image/png','image/webp'].includes(info.mime)||info.width*info.height>45e6)return
 if((!vid||info.mime==='video/webm')&&trusted(info.url)&&info.size>0&&info.size<=(vid?96:20)*MB){
  formats.push({url:info.url,bytes:info.size,height:Math.min(info.height,info.width)})
 }
 if(formats.length)return {key:'wm'+id,title:page.title.replace(/^File:/,''),page:'https://commons.wikimedia.org/?curid='+id,source:'Commons',
  license,licenseUrl,author:author||'详见来源页',kind,duration,w:info.width,h:info.height,poster:info.thumburl,formats}
}
async function fetchSafe(url,limit,signal){
 const response=await fetch(url,{mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.any([signal,AbortSignal.timeout(18000)])})
 if(!response.ok)throw Error('素材站返回 '+response.status)
 if(Number(response.headers.get('content-length'))>limit)throw Error('远端文件超过大小限制。')
 const reader=response.body.getReader(),chunks=[];let bytes=0
 for(;;){const {done,value}=await reader.read();if(done)break
  bytes+=value.length
  if(bytes>limit){await reader.cancel();throw Error('下载超过大小限制。')}
  chunks.push(value)
 }
 return new Blob(chunks,{type:response.headers.get('content-type')||''})
}
async function remote(q,kind,c,signal){
 const key=kind+'/'+q.toLowerCase(),cache=await get('cache',key)
 if(cache&&(c.cacheOnly||Date.now()-cache.time<7*864e5))return cache.data
 if(c.cacheOnly)return []
 const video=kind==='video',prefix=video?'vi':'ii'
 const params=new URLSearchParams({action:'query',origin:'*',format:'json',formatversion:'2',generator:'search',gsrnamespace:'6',
  gsrsearch:q+' filetype:'+(video?'video':'bitmap'),gsrlimit:video?'40':'20',prop:video?'videoinfo':'imageinfo',
  [prefix+'prop']:'url|size|extmetadata|mime'+(video?'|derivatives|metadata':''),
  [prefix+'urlwidth']:'320',[prefix+'extmetadatalanguage']:'en',[prefix+'extmetadatafilter']:'LicenseShortName|LicenseUrl|Artist|Attribution|Restrictions'})
 const blob=await fetchSafe('https://commons.wikimedia.org/w/api.php?'+params,8*MB,signal)
 const pages=JSON.parse(await blob.text()).query?.pages||[],data=[]
 for(const page of pages){
  check(signal)
  try{
   const t=parse(page,kind)
   if(!t)continue
   const b=await fetchSafe(t.poster,2*MB,signal)
   if(!/^image\/(jpeg|png|webp)/i.test(b.type))continue
   const url=URL.createObjectURL(b)
   try{const el=await open(url,'image',signal);data.push({...t,...capture(el)})}finally{URL.revokeObjectURL(url)}
   if(data.length>=Math.max(c.take+1,5))break
  }catch{check(signal)}
 }
 if(data.length)await put('cache',key,{time:Date.now(),data})
 return data
}
export async function matches(doc,guide,clips,c,job,warnings){
 const ref=doc.assets.find(x=>x.id===guide.src)
 const local=(clips||[]).filter(m=>m.src!==ref.id&&!(m.name===ref.name&&m.bytes===ref.bytes&&m.duration===ref.duration)).map(m=>({
  ...m,key:'local'+m.key,clip:m,title:m.name,w:m.width,h:m.height,source:'本机'
 }))
 if(!local.length&&c.scope==='local')throw Error('请在「相似素材搜索」节点接入其他本机素材。')
 const web=c.scope==='web'||(c.scope==='prefer'&&!local.length)
 const terms=c.queries.replace(/\r/g,'').split('\n')
 const groups=new Map(),options={},rows=[]
 let failed=false
 for(const [i,r] of guide.references.entries()){
  const q=(terms[i]?.trim()||r.query).replace(/\s+/g,' ')
  if(web&&!/^(?=.*[a-zA-Z\u3400-\u9fff])[\w \-\u3400-\u9fff]{1,72}$/.test(q))throw Error('检索词请用简短的公开中英文词语，不要输入网址、文件名或私人信息。')
  job.update('比对第 '+(i+1)+' 镜',i/guide.references.length)
  if(web&&!groups.has(q)&&!failed){
   let data=[]
   try{
    data=await remote(q,'video',c,job.signal)
    if(c.photos&&data.length<c.take)data.push(...await remote(q,'image',c,job.signal))
   }catch{check(job.signal);failed=true;warnings.push('素材站连接失败。可以接入本机备选素材，或稍后重试。')}
   groups.set(q,data)
  }
  const items=[...local,...(groups.get(q)||[]).filter(m=>c.share||!/-SA/i.test(m.license))]
  const candidates=items.map(t=>{
   const size=(t.w/t.h)/(ref.width/ref.height)
   const fit=Math.min(size,1/size),rank=.75*(1-distance(t,r))+.15*fit+.1*Math.min(1,(t.clip?.sec||t.duration)/r.sec)
   return {key:t.key,rank}
  }).sort((a,b)=>b.rank-a.rank).slice(0,c.take)
  for(const t of items)if(candidates.some(m=>m.key===t.key))options[t.key]=t
  rows.push({query:q,ref:r,candidates})
 }
 const len=rows.filter(r=>r.candidates.length).length
 return {type:'matches',rows,options,guide,offline:c.cacheOnly,summary:len+' / '+rows.length+' 镜找到候选',method:'画面色彩、构图与时长'}
}
async function resolve(doc,t,c,manual,offline,signal){
 if(t.clip)return t.clip
 const existing=doc.assets.find(m=>m.credit?.key===t.key)
 if(existing)return candidate(existing)
 if(offline)throw Error('只读缓存时不能下载新视频。')
 const formats=t.formats.filter(f=>trusted(f.url)&&f.bytes<=(manual?96:c.budget)*MB)
 formats.sort((a,b)=>Math.abs(a.height-c.resolution)-Math.abs(b.height-c.resolution))
 if(!formats.length)throw Error('素材超过下载预算。')
 const fmt=formats.find(f=>f.height<=Number(c.resolution))||formats[0]
 const content=await fetchSafe(fmt.url,96*MB,signal)
 if(t.kind==='video'?!/^video\/webm/.test(content.type):!/^image\/(jpeg|png|webp)/.test(content.type))throw Error('格式不受支持。')
 const {key,title,license,licenseUrl,author,page}=t
 const ext=content.type.split('/')[1].split(';')[0]
 const file=new File([content],key+'.'+ext,{type:content.type})
 const m=await accept(doc,file,signal,{key,title,license,licenseUrl,author,page})
 return candidate(m)
}
export async function conform(doc,match,c,job){
 const selected=new Map(c.picks.map(x=>[x.ref,x.key])),used=new Set(),shots=[]
 for(const [i,row] of match.rows.entries()){
  const manual=selected.get(row.ref.fingerprint),choices=manual?row.candidates.filter(x=>x.key===manual):[...row.candidates]
  if(!manual&&c.variety)choices.sort((a,b)=>Number(used.has(a.key))-Number(used.has(b.key)))
  job.update('选用第 '+(i+1)+' 镜',i/match.rows.length)
  let reason='请修改检索词或接入本机备选素材。',found=false
  for(const choice of choices){
   try{
    const opt=match.options[choice.key]
    const m=await resolve(doc,opt,c,!!manual,match.offline,job.signal)
    const len=row.ref.sec,seg=Math.min(len,m.end-m.start)
    let start=m.start
    if(c.inside&&m.kind==='video'&&m.end-m.start-seg>.16){
     const el=await open(source(doc.id,m.id),'video',job.signal)
     let best=Infinity
     try{for(const p of [0,.33,.67,1]){
      const a=m.start+(m.end-m.start-seg)*p
      await seek(el,a+seg*.5,job.signal)
      const score=distance(capture(el),row.ref)
      if(score<best){best=score;start=sec(a)}
     }}finally{release(el)}
    }
    shots.push({...m,start,end:sec(start+seg),sec:len,original:!!(c.keep&&m.acodec&&!m.credit),framing:{fit:c.fit},
     label:opt.title,why:'参考第 '+(i+1)+' 镜 · '+opt.source,matched:choice.key})
    found=true;used.add(choice.key);break
   }catch(e){check(job.signal);reason=e.message}
  }
  if(!found)throw Error('第 '+(i+1)+' 镜没有可用画面。'+reason+' 请先运行「相似素材搜索」逐镜检查。')
 }
 return makePlan(shots,match.guide.shape,'沿用参考片的镜头长度与顺序')
}
