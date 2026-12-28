import schema from './spec.js'
import {order,clean,copy,intent,filterClips,arrange,apply,concat} from './graph.js'
import {get,uid,checkRev} from './store.js'
import {check,ingest,candidate,split} from './media.js'
import {guide,matches,conform} from './reference.js'
import {render} from './render.js'
const jobs=new Map()
function bundle(clips){
 if(!clips?.length)throw Error('没有可用素材，请检查输入、镜头长度与筛选条件。')
 return {type:'clips',clips,total:clips.length,summary:clips.length+' 段素材'}
}
function lookup(doc,id){
 const m=doc.assets.find(a=>a.id===id)
 if(!m||m.missing)throw Error('请先选择可用素材。')
 return m
}
async function evaluate(doc,n,input,job,warnings){
 const k=n.type,c=n.config
 if(n.bypass)return copy(input[schema.spec[k].inputs[0].id])
 switch(k){
  case 'media':{
   if(!c.ids.length)throw Error('还没有选中素材。将视频或照片拖到「导入素材」节点，或用试剪示例体验。')
   return bundle(c.ids.map(id=>candidate(lookup(doc,id))))
  }
  case 'idea':{
   const idea=intent(c)
   return {type:'intent',idea,summary:(idea.duration?idea.duration+' 秒 · ':'')+({slow:'舒缓',normal:'自然',fast:'明快'})[idea.mood],shape:idea.shape}
  }
  case 'sound':{
   if(!c.id)return {type:'sound',empty:true,summary:'未接入外部声音'}
   const m=lookup(doc,c.id)
   if(!m.acodec||c.start>=m.duration)throw Error('请检查音源和起始时间。')
   return {type:'sound',id:c.id,start:c.start,name:m.name,summary:'已选用声音'}
  }
  case 'split':return bundle(await split(doc,input.clips.clips,c,job))
  case 'select':return bundle(filterClips(input.clips.clips,c))
  case 'pool':{
   const clips=[...input.a.clips,...input.b.clips]
   return bundle(c.unique?[...new Map(clips.map(m=>[m.key,m])).values()]:clips)
  }
  case 'arrange':return arrange(input.clips.clips,c,input.idea?.idea,warnings)
  case 'concat':return concat(copy(input.a),copy(input.b),c,warnings)
  case 'reference':return guide(doc,c,job,warnings)
  case 'seek':return matches(doc,input.guide,input.clips?.clips,c,job,warnings)
  case 'conform':return conform(doc,input.matches,c,job)
  case 'out':return copy(input.plan)
  default:return apply(copy(input.plan),k,c,input.music?.empty?null:input.music,warnings)
 }
}
async function execute(job,b){
 const {target,kind,pid,rev}=b
 const doc=await get('projects',pid)
 checkRev(doc,rev)
 const update=(message,p)=>{job.message=message;job.progress=Math.max(0,Math.min(1,p))}
 if(kind==='import')return ingest(doc,b.sources,{signal:job.signal,update})
 const g=clean(doc.graph),items=order(g,target)
 const nodes=job.partial,warnings=[]
 const weight=kind==='plan'?1:.31
 for(const [i,{n,ins}] of items.entries()){
  check(job.signal);job.node=n.id
  update('运行「'+schema.spec[n.type].name+'」',i/items.length*weight)
  const input=Object.fromEntries(Object.entries(ins).map(([k,id])=>[k,nodes[id]]))
  const mark=warnings.length
  const result=await evaluate(doc,n,input,{signal:job.signal,update:(msg,p)=>update(msg,(i+p)/items.length*weight)},warnings)
  if(!result)throw Error('该节点没有可用结果。')
  nodes[n.id]={...result,warnings:warnings.slice(mark)}
 }
 let output={}
 if(kind!=='plan'){
  const plan=nodes[target]
  if(!plan.shots?.length)throw Error('请选择连接了时间线的节点。')
  const n=g.nodes.find(n=>n.id===target)
  output=await render(doc,plan,target,kind,n.type==='out'?n.config:null,
    {signal:job.signal,update:(msg,p)=>update(msg,weight+(1-weight)*p)},warnings)
  nodes[target]=output.summary
 }
 return {target,nodes,warnings,assets:doc.assets,...output}
}
export function start(b){
 const id=uid('j'),controller=new AbortController()
 const job={id,kind:b.kind,status:'running',message:'正在准备',progress:0,signal:controller.signal,controller,partial:Object.create(null)}
 jobs.set(id,job)
 execute(job,b).then(result=>{Object.assign(job,{result,progress:1,status:'done',message:'已完成'})})
 .catch(async e=>{
  try{job.assets=(await get('projects',b.pid))?.assets}catch{}
  if(job.signal.aborted||e.name==='AbortError')Object.assign(job,{status:'cancelled',message:'已停止。已导入的素材保留在项目中。'})
  else Object.assign(job,{status:'error',node:e.node||job.node,message:e.message||'浏览器处理失败。'})
 })
 return {id}
}
export function poll(id,cancel=false){
 const job=jobs.get(id)
 if(!job)throw Error('任务已结束。')
 if(cancel){job.controller.abort();return {}}
 if(job.status!=='running')jobs.delete(id)
 return job
}
