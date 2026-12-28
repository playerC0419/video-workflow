import {web,$,q,all,esc,icon,fillIcons,clone,api,toast,menu,closePopup,ask,dialog,tip,bytes} from './ui.js'
import {Graph} from './graph.js'
import {Panels} from './inspector.js'
import {Review} from './review.js'
import {Projects} from './projects.js'
import {StudioFX} from './studiofx.js'
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))

function validate(g){
 if(g.nodes.length>120)throw Error('一张画布最多可放 120 个节点。')
 const seen=new Set(),done=new Set()
 function walk(id){
  if(seen.has(id))throw Error('这条连线会形成循环。请连接到后面的节点。')
  if(done.has(id))return
  seen.add(id)
  for(const e of g.edges)if(e.from===id)walk(e.to)
  seen.delete(id);done.add(id)
 }
 for(const n of g.nodes)walk(n.id)
}
class Studio{
 constructor(boot){
  this.boot=boot;this.spec=boot.spec
  this.doc=null;this.selected=null;this.working=false;this.errorNode=null
  this.job=null;this.running=null;this.results=Object.create(null)
  this.dirty=false;this.saving=null;this.undo=[];this.redo=[];this.timer=0
  this.projects=new Projects(this);this.panels=new Panels(this);this.review=new Review(this);this.fx=new StudioFX(this)
 }
 async open(doc){
  this.doc=doc;this.dirty=false;this.errorNode=null;this.failure=''
  this.results=Object.create(null);this.undo=[];this.redo=[];this.lastForm=''
  if(web)web.remember(doc.id);else localStorage.setItem('videoFlow.project',doc.id)
  if(!this.g){
   this.g=new Graph({
    spec:this.spec,ports:this.boot.ports,graph:()=>this.doc.graph,pid:()=>this.doc.id,
    assets:()=>this.doc.assets,results:()=>this.results,error:()=>this.errorNode,
    busy:()=>this.working,busyNode:()=>this.running,change:(fn,options)=>this.change(fn,options),
    select:id=>{this.selected=id;this.panels.select(id)},edit:()=>q('#inspector textarea')?.focus(),
    run:(kind,id)=>this.run(kind,id),addFiles:id=>this.pick(id),
    drop:(files,id,p)=>this.drop(files,id,p),attach:(ids,id,p)=>this.attach(ids,id,p),
    renameNode:id=>this.renameNode(id),block:(id,p,i)=>this.projects.addBlock(id,p,i),saveBlock:()=>this.projects.save(true),
    blocks:kind=>this.projects.blocks.filter(t=>this.projects.io(t,kind))
   })
   this.bind();this.panels.bind();this.projects.bind()
  }
  this.g.resetDrag();this.g.pick.clear();this.g.edge=-1;this.g.render();this.g.fit()
  this.g.select(doc.graph.nodes.find(n=>n.type==='media')?.id||doc.graph.nodes[0]?.id)
  if(innerWidth<=820)$('work').classList.add('leftOff','rightOff')
  this.panels.tab('nodes')
  this.refresh();this.status('已保存')
  if(doc.busy)this.resume(doc.busy)
 }
 status(msg,bad=false){
  $('saveState').textContent=msg==='已保存'&&this.boot.temporary?'仅本次有效':msg;$('saveState').classList.toggle('danger',bad)
 }
 refresh(){
  $('projectName').textContent=this.doc.name
  document.title=this.doc.name+' · 视频工作流'
  $('mediaCount').textContent=this.doc.assets.length||''
  $('historyCount').textContent=this.doc.history.length||''
  $('undo').disabled=!this.undo.length||this.working;$('redo').disabled=!this.redo.length||this.working
  for(const id of ['projects','templates','plan','preview','runMenu','layout','rename','options','blankTemplates'])$(id).disabled=this.working
  $('app').classList.toggle('working',this.working)
  if(web){$('tryDemo').disabled=this.working;web.sync?.()}
  $('inspector').inert=this.working;$('footAction').inert=this.working
  $('library').inert=this.working
 }
 markSave(){
  this.dirty=true;this.status('待保存');clearTimeout(this.timer)
  this.timer=setTimeout(()=>this.flush().catch(report),420)
 }
 async flush(){
  clearTimeout(this.timer)
  if(this.saving)await this.saving
  if(!this.dirty)return
  this.saving=(async()=>{
   while(this.dirty){
    this.dirty=false;this.status('保存中…')
    try{
     const {id:pid,rev,name,graph}=this.doc
     Object.assign(this.doc,await api('update',{pid,rev,name,graph}))
     this.status('已保存')
    }catch(e){this.dirty=true;this.status('保存失败',true);throw e}
   }
  })()
  try{await this.saving}finally{this.saving=null}
 }
 invalidate(prev,next){
  const changed=new Set()
  for(const n of [...prev.nodes,...next.nodes]){
   const a=prev.nodes.find(x=>x.id===n.id),b=next.nodes.find(x=>x.id===n.id)
   if(!a||!b||!eq(a.config,b.config)||!!a.bypass!==!!b.bypass)changed.add(n.id)
  }
  const different=(g,h)=>g.edges.filter(e=>!h.edges.some(l=>l.from===e.from&&l.to===e.to&&l.port===e.port))
  for(const e of [...different(prev,next),...different(next,prev)])changed.add(e.to)
  for(const id of changed){
   delete this.results[id]
   for(const e of next.edges)if(e.from===id)changed.add(e.to)
  }
  if(changed.has(this.errorNode)){this.errorNode=null;this.failure=''}
 }
 change(fn,opt={}){
  if(this.working){toast('请等这次运行结束后再修改。');return false}
  const old=this.doc.graph,next=clone(old)
  try{fn(next);validate(next)}catch(e){report(e);return false}
  if(eq(old,next))return true
  const now=Date.now()
  if(!opt.form||this.lastForm!==opt.form||now-this.lastAt>900)this.undo.push(old)
  if(this.undo.length>80)this.undo.shift()
  this.lastForm=opt.form;this.lastAt=now;this.redo=[]
  this.replace(next,opt)
  return true
 }
 replace(next,opt={}){
  if(!opt.positions)this.invalidate(this.doc.graph,next)
  this.doc.graph=next
  for(const id of this.g.pick)if(!this.g.node(id))this.g.pick.delete(id)
  if(!this.g.node(this.selected))this.selected=[...this.g.pick].at(-1)||null
  this.g.edge=-1;this.g.render();this.refresh()
  if(!opt.form&&!opt.positions)this.panels.render()
  this.markSave()
 }
 back(redo=false){
  const [from,to]=redo?[this.redo,this.undo]:[this.undo,this.redo]
  if(!from.length||this.working)return
  this.lastForm=null;to.push(this.doc.graph);this.g.resetDrag();this.replace(from.pop())
 }
 config(id,vals,opts){
  return this.change(g=>Object.assign(g.nodes.find(n=>n.id===id).config,vals),opts)
 }
 renameNode(id){
  const n=this.g.node(id)
  ask('节点名称','名称',this.name(n),'保存',label=>this.change(g=>g.nodes.find(x=>x.id===id).label=label.slice(0,42)))
 }
 name(n){return n?.label||this.spec[n?.type]?.name||'未选择'}
 focus(id,tab='params'){
  if(!this.g.node(id))return
  this.g.select(id);this.g.zoomTo(id);this.panels.show(tab)
 }
 target(kind){
  const curr=this.g.node(this.selected)
  if(curr?.type==='out')return curr.id
  const outputs=this.doc.graph.nodes.filter(n=>n.type==='out')
  if(outputs.length>1){
   const reachable=new Set([curr?.id])
   for(const id of reachable)for(const e of this.doc.graph.edges)if(e.from===id)reachable.add(e.to)
   const matches=outputs.filter(n=>reachable.has(n.id))
   if(matches.length===1)return matches[0].id
   menu($(kind==='plan'?'plan':'preview'),outputs.map((n,j)=>['MonitorPlay',(j+1)+' · '+this.name(n)+' '+n.config.size+'p',()=>this.run(kind,n.id)]))
   return null
  }
  if(outputs.length)return outputs[0].id
  if(kind!=='export'){
   if(curr&&this.spec[curr.type].output==='plan')return curr.id
   const plans=this.doc.graph.nodes.filter(n=>this.spec[n.type].output==='plan')
   if(plans.length)return plans.at(-1).id
  }
  toast('请先添加并连接「'+(kind==='export'?'预览与导出':'编排分镜')+'」节点。',true)
  return null
 }
 setWorking(on,message='正在准备'){
  this.working=on
  if(!on){this.job=null;this.running=null}
  $('running').hidden=!on
  $('cancel').disabled=!this.job
  this.refresh();this.progress(message,0)
  if(!on)this.g.render()
 }
 progress(msg,p){
  $('runTitle').textContent=msg;$('runTitle').title=msg
  $('runPct').textContent=Math.round(p*100)+'%';$('runBar').style.width=100*p+'%'
 }
 async watch(id){
  this.job=id;$('cancel').disabled=false
  while(true){
   const j=await api('job?id='+id)
   this.progress(j.message,j.progress)
   if(j.node!==this.running){this.running=j.node;this.g.render()}
   if(j.status==='done')return j
   if(j.status==='cancelled'){toast(j.message);return null}
   if(j.status==='error'){
    if(j.partial)Object.assign(this.results,j.partial)
    if(j.assets){this.doc.assets=j.assets;this.panels.library()}
    throw Object.assign(Error(j.message),{node:j.node})
   }
   await delay(340)
  }
 }
 async resume(id){
  this.setWorking(true,'恢复正在进行的任务')
  try{this.finish(await this.watch(id))}
  catch(e){this.fail(e)}
 }
 async submit(kind,params,onDone){
  if(this.working)return
  this.errorNode=null;this.failure='';this.setWorking(true)
  try{
   await this.flush()
   const {id}=await api('start',{pid:this.doc.id,rev:this.doc.rev,kind,...params})
   this.finish(await this.watch(id),onDone)
  }catch(e){this.fail(e)}
 }
 fail(e){
  this.errorNode=e.node||null;this.failure=e.message;this.setWorking(false)
  if(this.errorNode)this.focus(this.errorNode)
  report(e)
 }
 finish(job,onDone){
  this.setWorking(false)
  if(!job)return
  let r=job.result
  if(r.assets){this.doc.assets=r.assets;this.panels.library()}
  if(job.kind==='handoff'||job.kind==='fill'){
   this.refresh()
   if(onDone)onDone(r)
   else if(job.kind==='handoff')this.fx.package(r.version,r.handoff)
   else this.review.open(r.version)
   return
  }
  if(job.kind==='import'){
   this.doc.assets=r.assets
   if(onDone)onDone(r)
   else this.panels.tab('media')
   this.panels.library();this.panels.render();this.refresh();this.g.render()
   const failed=r.issues.length
   if(failed)dialog('已导入 '+r.ids.length+' 份素材，其余文件需要检查',r.issues.slice(0,40).map(x=>tip((x.file||'')+' '+x.error,'warn')).join(''),'<button class="btn close">知道了</button>')
   else toast('已导入 '+r.ids.length+' 份素材'+(r.relinked.length?'，已恢复 '+r.relinked.length+' 个引用':''))
   return
  }
  if(r.history)this.doc.history=r.history
  Object.assign(this.results,r.nodes)
  this.results[r.target].warnings=[...new Set(r.warnings)]
  if(r.version)this.results[r.target].version=r.version
  this.g.render();this.refresh()
  this.focus(r.target,'results')
  if(onDone)onDone(r)
  else if(r.version)this.review.open(r.version)
  else if(this.results[r.target].type==='matches')this.fx.compare(r.target)
  else if(this.results[r.target].type==='guide')this.fx.guide(r.target)
  else toast(this.results[r.target].summary)
 }
 run(kind,id,then){
  if(this.working)return
  const to=id||this.target(kind)
  if(!to)return
  if(kind==='plan'&&!id&&!then)then=r=>this.review.story(r.target)
  return this.submit(kind,{target:to},then)
 }
 attach(ids,id,p){
  const assets=ids.map(mid=>this.doc.assets.find(a=>a.id===mid)).filter(Boolean)
  if(!assets.length)return
  let n=this.g.node(id),kind=n?.type
  if(!n&&assets.length===1){
   const refs=this.doc.graph.nodes.filter(n=>n.type==='reference'&&!n.config.id)
   if(assets[0].kind==='video'&&refs.length===1&&!this.doc.graph.nodes.some(e=>e.type==='media')){n=refs[0];kind='reference'}
  }
  if(kind==='reference'||kind==='repair'){
   const ref=kind==='reference',asset=assets.find(a=>a.kind===(ref?'video':'image'))
   if(!asset){toast(ref?'请选一条视频作为参考。':'请添加一张背景图或精修图。',true);return}
   this.config(n.id,ref?{id:asset.id,fromSec:0,toSec:0,cuts:''}:{image:asset.id})
   this.focus(n.id)
   return
  }
  if(!['media','sound'].includes(kind)){
   kind=assets.every(a=>a.kind==='audio')?'sound':'media'
   const matches=this.doc.graph.nodes.filter(i=>i.type===kind)
   const selected=this.g.node(this.selected)
   const empty=matches.filter(m=>kind==='media'?!m.config.ids.length:!m.config.id)
   n=selected?.type===kind?selected:empty.length===1?empty[0]:matches.length===1?matches[0]:null
  }
  const valid=assets.filter(a=>kind==='media'?a.kind!=='audio':a.acodec)
  if(!valid.length){toast(kind==='media'?'音频已存入素材库，请将它放到「音频素材」节点。':'请选择含声音的素材。',true);return}
  const config=kind==='media'?{ids:[...new Set([...(n?.config.ids||[]),...valid.map(a=>a.id)])]}:{id:valid[0].id,start:0}
  if(!n){this.g.add(kind,p,config);return}
  this.config(n.id,config);this.focus(n.id)
 }
 importPaths(sources,id,p,recursive=false){
  if(!sources?.length)return
  return this.submit('import',{sources,recursive},r=>this.attach(r.ids,id,p))
 }
 async pick(id,mode='files'){
  if(this.working)return
  if(mode==='files'&&this.g.node(id)?.type==='sound')mode='audio'
  this.setWorking(true,'请在系统窗口选择素材')
  try{
   const {paths}=await api('pick',{pick:mode})
   this.setWorking(false)
   await this.importPaths(paths,id,null,mode==='folder')
  }catch(e){this.setWorking(false);this.paths(id,e.message)}
 }
 paths(id,reason=''){
  if(web){if(reason)return toast(reason,true);return this.pick(id)}
  const d=dialog('从本机路径导入',(reason?tip(reason,'warn'):'')+'<label class="field">文件或文件夹路径，每行一个<textarea id="paths" rows="5" placeholder="D:\\素材\\旅行"></textarea></label><label class="check"><input type="checkbox" id="recursive" checked>包含子文件夹</label><p class="small">保留在原处，工作台只保存引用。若素材移动，可重新导入以恢复引用。</p>','<button class="btn close">取消</button><button class="btn primary" id="pathOk">导入素材</button>')
  $('paths').focus()
  $('pathOk').onclick=()=>{const paths=$('paths').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);if(!paths.length)return;d.close();this.importPaths(paths,id,null,$('recursive').checked)}
 }
 async drop(files,id,p){
  if(this.working)return
  const paths=[],issues=[]
  this.setWorking(true)
  try{
   for(let f of files){
    this.progress('正在复制到本机项目 · '+f.name,paths.length/files.length)
    try{paths.push((await api('drop?pid='+this.doc.id+'&name='+encodeURIComponent(f.name),f,true)).path)}
    catch(e){issues.push(f.name+' · '+e.message)}
   }
  }finally{this.setWorking(false)}
  if(paths.length)await this.importPaths(paths,id,p)
  if(issues.length)toast(issues.slice(0,3).join('，'),true)
 }
 bind(){
  $('plan').onclick=()=>this.run('plan')
  $('preview').onclick=()=>this.run('preview')
  $('runMenu').onclick=()=>{
   let n=this.g.node(this.selected)
   menu($('runMenu'),[
    ['Download','导出成片',()=>this.run('export')],
    ['ListChecks','运行到选中节点',()=>this.run('plan',n.id),!!n],
    ['MonitorPlay','预览到选中节点',()=>this.run('preview',n.id),!!n&&['plan','result'].includes(this.spec[n.type].output)]
   ])
  }
  $('cancel').onclick=async()=>{if(this.job){$('cancel').disabled=true;await api('cancel',{id:this.job})}}
  $('undo').onclick=()=>this.back();$('redo').onclick=()=>this.back(true)
  $('history').onclick=()=>this.review.history()
  $('folder').onclick=()=>api('folder',{pid:this.doc.id})
  for(const side of ['left','right'])for(const action of ['Close','Open']){
   $(side+action).onclick=()=>{
    $('work').classList.toggle(side+'Off',action==='Close')
    if(innerWidth<=820&&action==='Open')$('work').classList.add(side==='left'?'rightOff':'leftOff')
   }
  }
  window.addEventListener('keydown',e=>{
   if($('modal').open||e.isComposing)return
   const text=!!e.target.closest('input,textarea,select,[contenteditable]')
   if(e.key==='Escape'){closePopup();this.g.resetDrag();this.g.select(null);document.activeElement?.blur();return}
   if(text||this.working)return
   const key=e.key.toLowerCase(),cmd=e.ctrlKey||e.metaKey
   if(cmd&&key==='z')this.back(e.shiftKey)
   else if(cmd&&key==='y')this.back(true)
   else if(cmd&&key==='d')this.g.duplicate()
   else if(cmd&&key==='s')this.flush().catch(report)
   else if(key==='delete'||key==='backspace')this.g.remove()
   else if(key==='f'&&!cmd)this.g.fit()
   else if(key==='?'&&!cmd)this.projects.help()
   else if(e.code==='Space'){this.g.space=true;this.g.togglePan(this.g.pan)}
   else return
   e.preventDefault()
  })
  const stop=()=>{this.g.space=false;this.g.togglePan(this.g.pan)}
  window.addEventListener('keyup',e=>{if(e.code==='Space')stop()})
  window.addEventListener('blur',()=>{stop();this.g.resetDrag()})
  document.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()})
  document.addEventListener('drop',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();$('dropzone').hidden=true}})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)this.flush().catch(report)})
  window.addEventListener('beforeunload',e=>{if(this.dirty||this.saving){this.flush().catch(report);e.preventDefault();e.returnValue=''}})
 }
}
function report(e){toast(e.message||String(e),true,6600)}
window.addEventListener('unhandledrejection',e=>report(e.reason))
fillIcons()
async function main(){
 const boot=await api('bootstrap'),app=new Studio(boot)
 const prefer=()=>new URLSearchParams(location.hash.slice(1)).get('project')
 const id=boot.projects.find(p=>p.id===prefer())?.id||boot.projects.find(p=>p.id===(web?web.remember():localStorage.getItem('videoFlow.project')))?.id||
   boot.projects.find(p=>!p.name.startsWith('示例 · '))?.id||boot.projects[0].id
 await app.open(await api('state?pid='+id))
 if(prefer())history.replaceState(null,'',location.pathname)
 window.addEventListener('hashchange',async()=>{
  const pid=prefer()
  if(!pid||!/^p[a-f0-9]{12}$/.test(pid))return
  history.replaceState(null,'',location.pathname)
  if(pid===app.doc.id)return
  if(app.working||$('modal').open){toast('请先完成当前操作，再从左上角切换项目。',true);return}
  await app.flush()
  await app.open(await api('state?pid='+pid))
 })
 if(web){await web.ready(app);return}
 $('engine').title=(boot.engine?'音视频引擎就绪':'未找到 FFmpeg')+' · '+(boot.model?'本机画面匹配可用':'按标签和画面特征匹配')+' · 可用空间 '+bytes(boot.free)
 if(!boot.engine)toast('未找到 FFmpeg。请查看工作流目录中的启动说明。',true)
}
main().catch(e=>{dialog('工作台未能启动',tip(e.message,'warn'),'<button class="btn primary" id="retry">重新载入</button>');$('retry').onclick=()=>location.reload()})
