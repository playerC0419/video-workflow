import schema from './spec.js'
import {temporary,all,get,put,commit,checkRev,stamp,asFileName,uid,pick,openMedia,expose} from './store.js'
import {start,poll} from './engine.js'
import {clean} from './graph.js'
import {localLook} from './draw.js'

export const repo='https://github.com/playerC0419/video-workflow'
export const site=new URL('../',import.meta.url).href
export const requested=()=>new URL(location.href).searchParams.get('template')
const defaults=structuredClone(schema)
defaults.spec.out.description='下载浏览器生成的短片，保留版本、分镜和审片标记。支持的格式依设备而定。'
defaults.spec.media.description='添加视频或照片。文件仅存储在当前浏览器中。'
defaults.spec.reference.description='提取切点与画幅，按画面色彩建议公开检索词。原片保存在此设备。'
defaults.spec.repair.description='在预览中选区，调整亮度、冷暖、锐度、模糊或叠入图片。AI 补全需桌面版。'
defaults.templates.find(t=>t.id==='polish').hint='按原顺序和时长导入，暂停预览后定位、框选和局部调整。'
for(const [type,keys] of [['out',['handoff']],['repair',['track']],['arrange',['smart']]]){
 for(const f of defaults.spec[type].fields)if(keys.includes(f.key))f.kind='hidden'
}
const field=(type,k)=>defaults.spec[type].fields.find(f=>f.key===k)
Object.assign(field('repair','action').options,{detail:'局部锐化',erase:'AI 消除 · 桌面版',background:'AI 换背景 · 桌面版'})
field('repair','instruction').placeholder='例如，提亮这块区域，或把它变暖'
field('out','size').options['2160']='4K · 桌面版'
field('out','fps').options.auto='自动 · 网页按 25 fps'
field('seek','queries').hint='空行使用按色彩推荐的词，请在参考拆镜结果中核对。联网时只发送检索词。'
field('pace','motion').hint='网页按原帧采样，需要补帧时请用桌面版。'
const listTemplates=async()=>[...defaults.templates,...(await all('templates')).sort((a,b)=>b.changed.localeCompare(a.changed))]
export async function create({name,preset,graph}){
 const t=(await listTemplates()).find(t=>t.id===preset)
 if(!graph&&!t)throw Error('找不到流程模板。')
 const id=uid('p'),now=stamp()
 const doc={id,modified:now,created:now,rev:1,name:asFileName(name),assets:[],history:[],graph:clean(graph||t.graph,true,!!t?.retain)}
 await put('projects',id,doc)
 return openMedia(doc)
}
async function bootstrap(){
 const label=document.getElementById('projectName')
 if(label?.textContent==='正在载入')label.textContent='正在打开工作区'
 let docs=await all('projects')
 if(!docs.length){
  const chosen=defaults.templates.find(t=>t.id===requested())
  docs=[await create({name:chosen?.name||'我的工作流',preset:chosen?.id||'story'})]
 }
 const projects=docs.map(d=>({id:d.id,name:d.name,modified:d.modified,count:d.graph.nodes.length})).sort((a,b)=>b.modified.localeCompare(a.modified))
 const free=0
 return {...defaults,temporary:await temporary(),projects,templates:await listTemplates(),root:'本浏览器的站点存储',version:'1.2 Web',engine:!!window.VideoEncoder,free,model:false,jy:{},repair:{}}
}
function update({pid,rev,name,graph}){
 const cleaned=clean(graph)
 return commit(pid,[],doc=>{
  checkRev(doc,rev)
  doc.graph=cleaned;doc.name=asFileName(name);doc.modified=stamp();doc.rev++
  return {rev:doc.rev,modified:doc.modified}
 })
}
async function template({name,graph,block,retain}){
 const id=uid('t'),changed=stamp()
 await put('templates',id,{id,changed,name:asFileName(name),own:true,icon:'Workflow',retain,block,graph:clean(graph,true,retain),
  hint:(block?'可复用模块':'自定义模板')+' · '+changed.slice(0,10)})
 return {templates:await listTemplates()}
}
async function record(pid,version){
 const id=pid+'/'+version,r=await get('versions',id)
 if(!r)throw Error('此版本已不在浏览器中。')
 expose(pid+'/out/'+r.tag+'/'+r.file,await get('files',id+'/video'))
 expose(pid+'/out/'+r.tag+'/时间线.csv',await get('files',id+'/timeline'))
 return r
}
export async function api(path,b={}){
 const [verb,query]=path.split('?'),params=Object.fromEntries(new URLSearchParams(query)),pid=params.pid||b.pid
 switch(verb){
  case 'bootstrap':return bootstrap()
  case 'create':return create(b)
  case 'state':{
   const doc=await get('projects',pid)
   if(!doc)throw Error('本浏览器中找不到这个项目。')
   return openMedia(doc)
  }
  case 'update':return update(b)
  case 'template':return template(b)
  case 'health':return {model:false}
  case 'pick':return pick(b.pick)
  case 'drop':return {path:b}
  case 'retag':return commit(pid,[],d=>{
   const m=d.assets.find(a=>a.id===b.id)
   if(!m)throw Error('找不到原素材。')
   m.tags=String(b.tags).slice(0,200)
   return d.assets
  })
  case 'start':return start(b)
  case 'job':return poll(params.id)
  case 'cancel':return poll(b.id,true)
  case 'record':return record(pid,params.version)
  case 'notes':{
   const k=pid+'/'+b.version,r=await get('versions',k)
   if(!r)throw Error('请重新打开当前版本。')
   r.notes=b.notes;await put('versions',k,r);return r.notes
  }
  case 'moment':{
   if(b.task!=='look')throw Error('生成式精修单需要桌面版。')
   const r=await get('versions',pid+'/'+b.version)
   return localLook(pid,r,b.frame,b.config)
  }
  case 'sample':throw Error('浏览器无法直接播放该文件，请用桌面版。')
  case 'folder':return window.videoWorkflowWeb.storage()
  default:throw Error('这个操作需要桌面版，请从右下角获取。')
 }
}
