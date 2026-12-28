import {web,$,q,all,esc,icon,clone,api,toast,menu,ask,dialog,tip,download,bytes,portColor} from './ui.js'

export class Projects{
 constructor(app){
  this.a=app
  const bundle=(id,name,hint,steps)=>({
   id,name,hint,block:true,icon:'Layers',graph:{schema:1,
    nodes:steps.map(([type,cfg],i)=>({id:'part'+i,type,x:i*278,y:0,config:{...clone(app.spec[type].defaults),...cfg}})),
    edges:steps.slice(1).map(([k],i)=>({from:'part'+i,to:'part'+(i+1),port:app.spec[k].inputs[0].id}))}
  })
  this.bundles=[
    bundle('soft-transition','暖调与叠化','暖色调色、镜头叠化和首尾淡入淡出。',[['grade',{look:'warm'}],['pace',{overlap:.32}]]),
    bundle('phone-text','竖屏与字幕','裁成 9∶16，预留一条定时字幕，填写文案即可。',[['frame',{ratio:'9:16',fit:'cover'}],['words',{kind:'custom',at:.4,duration:2.5}]]),
    bundle('shortlist','分段与筛选','按场景切分长片，每段最长 8 秒。仅保留 1 秒以上视频。',[['split',{span:8}],['select',{kind:'video',minSec:1}]])
  ]
 }
 get blocks(){return [...this.a.boot.templates.filter(t=>t.block),...this.bundles]}
 io(t,kind){
  const {nodes,edges}=t.graph,exits=nodes.filter(n=>!edges.some(e=>e.from===n.id)),ins=[]
  if(exits.length!==1||this.a.spec[exits[0].type].output!==kind)return null
  for(const n of nodes)for(const p of this.a.spec[n.type].inputs){
   if(!p.optional&&!edges.some(e=>e.to===n.id&&e.port===p.id))ins.push({node:n,port:p})
  }
  if(ins.length!==1||ins[0].port.type!==kind)return null
  return {entry:ins[0].node,port:ins[0].port.id,exit:exits[0]}
 }
 bind(){
  const a=this.a
  $('rename').onclick=()=>ask('重命名项目','项目名称',a.doc.name,'保存',async name=>{
   if(/[\\/:*?"<>|]/.test(name))throw Error('名称含有文件名不支持的字符。')
   a.doc.name=name;a.refresh();a.markSave();await a.flush()
  })
  $('projects').onclick=()=>this.list()
  $('templates').onclick=$('blankTemplates').onclick=()=>this.templates()
  $('options').onclick=()=>menu($('options'),[
   ['Plus','新建空白项目',()=>this.create('blank')],['Save','保存流程模板',()=>this.save(false)],
   ['Bookmark','将选中节点存为模块',()=>this.save(true),!!a.g.pick.size],
   null,['FileDown','下载流程文件',()=>this.export()],['FileInput','载入流程文件',()=>$('importFile').click()],
   ['FolderOpen',web?'管理本机存储':'打开项目文件夹',()=>api('folder',{pid:a.doc.id})],null,
   ['Link2',web?'复制镜像站链接':'复制本机项目链接',()=>this.link()],
   ['CircleHelp','使用指南',()=>this.help()],web?['Download','获取桌面版',()=>web.desktop()]:['Power','退出本机工作台',()=>this.quit()]
  ])
  $('importFile').onchange=async e=>{
   const file=e.target.files[0];e.target.value=''
   if(!file)return
   if(file.size>10*1024**2)return toast('流程文件过大。',true)
   try{
    const obj=JSON.parse(await file.text())
    this.create(null,obj.graph||obj,file.name.replace(/\.json$/i,'').slice(0,55))
   }catch{toast('请选择工作台导出的 JSON 流程文件。',true)}
  }
  $('how').onclick=()=>this.help()
 }
 async link(){
  if(web)return web.share()
  const url=location.origin+'/#project='+this.a.doc.id
  try{await navigator.clipboard.writeText(url);toast('项目链接已复制，仅本机工作台启动时可用。')}
  catch{
   dialog('本机项目链接','<label class="field">仅本机工作台启动时可用<input id="deepLink" readonly value="'+esc(url)+'"></label>')
   $('deepLink').select()
  }
 }
 async list(){
  const a=this.a
  await a.flush()
  const {projects}=await api('bootstrap')
  const d=dialog('项目',projects.map(p=>'<button class="listRow" data-project="'+p.id+'">'+icon('Workflow',20)+'<span><b>'+esc(p.name)+'</b><small>'+p.count+' 个节点 · '+esc(p.modified)+'</small></span>'+icon(p.id===a.doc.id?'Check':'ChevronRight')+'</button>').join(''),
   '<button class="bare" id="loadFrom">'+icon('FileInput')+'载入流程文件</button><span class="grow"></span><button class="btn" id="fresh">空白项目</button><button class="btn primary" id="fromPreset">从模板新建</button>')
  all('[data-project]',d).forEach(b=>b.onclick=async()=>{
    const id=b.dataset.project
    if(id!==a.doc.id)await a.open(await api('state?pid='+id))
    d.close()
  })
  $('fresh').onclick=()=>this.create('blank')
  $('fromPreset').onclick=()=>this.templates()
  $('loadFrom').onclick=()=>$('importFile').click()
 }
 create(tid,graph,name){
  const a=this.a,t=a.boot.templates.find(x=>x.id===tid)
  ask('新建项目','项目名称',name||t?.name||'新工作流','创建项目',async value=>{
   await a.flush()
   const doc=await api('create',{preset:tid,name:value,graph})
   await a.open(doc)
  },'在新项目里使用这套结构。原项目和素材会保留。')
 }
 portable(selected=false,retain=false){
  const a=this.a,g=clone(a.doc.graph)
  if(selected){
   g.nodes=g.nodes.filter(n=>a.g.pick.has(n.id))
   g.edges=g.edges.filter(e=>a.g.pick.has(e.from)&&a.g.pick.has(e.to))
  }
  for(const n of g.nodes)for(const f of a.spec[n.type].fields)if(f.private&&!(retain&&['brief','sequence','caption'].includes(f.key)))n.config[f.key]=clone(f.default)
  return g
 }
 save(block){
  const a=this.a,g=this.portable(block)
  if(!g.nodes.length){toast('请先添加节点。');return}
  const name=block?(g.nodes.length===1?a.name(g.nodes[0]):'我的模块'):a.doc.name
  ask(block?'保存可复用模块':'保存流程模板',block?'模块名称':'模板名称',name,'保存',async label=>{
    const retain=!!$('retainText')?.checked
    const data=await api('template',{name:label,graph:retain?this.portable(block,true):g,block,retain})
    a.boot.templates=data.templates
    if(block){a.panels.tab('nodes');$('library').scrollTop=0}
    toast(block?'已放入节点库的「我的模块」':'模板已保存，可用于新项目。')
  },'保留 '+g.nodes.length+' 个节点的参数和内部连线。新项目会清空素材、手动剪点和输出文件名。')
  if(g.nodes.some(n=>['words','idea'].includes(n.type)))$('askWarning').insertAdjacentHTML('beforebegin','<label class="check"><input id="retainText" type="checkbox">同时保留创作想法、画面顺序及字幕文案</label>')
 }
 export(){
  const g=this.portable()
  download(this.a.doc.name+'-流程.json',JSON.stringify(g,null,2))
  toast('已下载可复用的流程文件，项目素材和正文已清空。')
 }
 addBlock(tid,p,index=-1){
  const a=this.a,t=[...a.boot.templates,...this.bundles].find(t=>t.id===tid)
  if(!t?.graph.nodes.length)return
  const {nodes,edges}=clone(t.graph)
  const ids=new Map(nodes.map(n=>[n.id,'n'+crypto.randomUUID().replaceAll('-','').slice(0,13)]))
  const left=Math.min(...nodes.map(n=>n.x)),top=Math.min(...nodes.map(n=>n.y))
  const edge=a.doc.graph.edges[index],src=edge&&a.g.node(edge.from),dst=edge&&a.g.node(edge.to)
  const link=edge&&this.io(t,a.spec[src.type].output)
  if(edge&&!link){toast('这组节点不能直接插入此处，请先拖到空白处再接线。',true);return}
  if(link)p={x:src.x+278,y:(src.y+dst.y)/2-link.entry.y+top}
  if(!p)p={x:a.doc.graph.nodes.length?Math.max(...a.doc.graph.nodes.map(n=>n.x))+280:0,y:0}
  const ok=a.change(g=>{
   if(link){
    const shift=Math.max(0,p.x+Math.max(...nodes.map(n=>n.x))-left+278-dst.x)
    if(shift&&src.x<dst.x)for(const n of g.nodes)if(n.x>=dst.x)n.x+=shift
    g.edges.splice(index,1,{from:src.id,to:ids.get(link.entry.id),port:link.port},{from:ids.get(link.exit.id),to:dst.id,port:edge.port})
   }
   g.nodes.push(...nodes.map(n=>({...n,id:ids.get(n.id),x:Math.round(p.x+n.x-left),y:Math.round(p.y+n.y-top)})))
   g.edges.push(...edges.map(e=>({...e,from:ids.get(e.from),to:ids.get(e.to)})))
  })
  if(ok){
   a.g.pick=new Set(ids.values());a.g.mark();a.selected=[...a.g.pick].at(-1)
   a.panels.select(a.selected);a.g.fit();toast(link?'已插入「'+t.name+'」，连线已接好。':'已添加 '+nodes.length+' 个节点，可连接到现有流程。')
  }
 }
 mini(t){
  const g=t.graph,w=202,h=70
  if(!g.nodes.length)return '<div class="tileMap empty">'+icon('Plus',24)+'</div>'
  if(t.block&&g.nodes.length<=2&&(g.nodes.length===1||g.edges.length===1)){
   const pair=[...g.nodes].sort((a,b)=>a.id===g.edges[0]?.from?-1:1)
   return '<div class="tileMap tileSteps">'+pair.map(n=>{
    const spec=this.a.spec[n.type],color=portColor(spec.output)
    return '<span class="tileStep" style="--tone:'+color+'">'+icon(spec.icon,17)+'<span>'+esc(n.label||spec.name)+'</span></span>'
   }).join(icon('ArrowRight',14))+'</div>'
  }
  const xs=g.nodes.map(n=>n.x),ys=g.nodes.map(n=>n.y),left=Math.min(...xs),top=Math.min(...ys)
  const gw=Math.max(...xs)-left+218,gh=Math.max(...ys)-top+169,k=Math.min((w-16)/gw,(h-14)/gh,.25)
  const pos=new Map(g.nodes.map(n=>[n.id,{x:(n.x-left)*k+(w-gw*k)/2,y:(n.y-top)*k+(h-gh*k)/2}]))
  const lines=g.edges.map(e=>{
   const a=pos.get(e.from),b=pos.get(e.to),x=a.x+218*k,y=a.y+84*k,xx=b.x,yy=b.y+84*k
   return '<path d="M'+x+' '+y+' C'+(x+12)+' '+y+' '+(xx-12)+' '+yy+' '+xx+' '+yy+'" stroke="#91a49d" fill="none" stroke-width="1.2"/>'
  }).join('')
  const cards=g.nodes.map(n=>{
   const {x,y}=pos.get(n.id),color=portColor(this.a.spec[n.type].output)
   return '<rect x="'+x+'" y="'+y+'" width="'+218*k+'" height="'+169*k+'" rx="3" fill="#fff" stroke="'+color+'"/><rect x="'+(x+3)+'" y="'+(y+3)+'" width="'+Math.max(3,65*k)+'" height="'+Math.max(3,52*k)+'" fill="'+color+'" rx="1"/>'
  }).join('')
  return '<div class="tileMap"><svg viewBox="0 0 202 70">'+lines+cards+'</svg></div>'
 }
 templates(){
  const a=this.a
  const section=(name,ts)=>ts.length?'<h3>'+name+'</h3><div class="tileGrid">'+ts.map(t=>'<div class="templateTile"><button data-template="'+t.id+'">'+this.mini(t)+'<strong>'+esc(t.name)+'</strong><small>'+esc(t.hint)+'</small></button>'+(t.own?'<button class="bare" data-append="'+t.id+'">'+icon('Plus',14)+'追加到当前画布</button>':'')+'</div>').join('')+'</div>':''
  const rows=a.boot.templates
  const d=dialog('流程模板','<p class="small">选择模板来新建项目。需要复用其中几步时，按住 Shift 选择节点后存为模块。</p>'+
   section('我的模板',rows.filter(t=>t.own&&!t.block))+section('起始模板',rows.filter(t=>!t.own))+section('我的模块',rows.filter(t=>t.block)),
   '<button class="bare" id="loadTemplate">'+icon('FileInput')+'载入流程文件</button><span class="grow"></span><button class="btn" id="saveBlock" '+(!a.g.pick.size?'disabled':'')+'>'+icon('Bookmark')+'选中节点存为模块</button><button class="btn primary" id="saveTemplate">'+icon('Save')+'保存当前流程</button>','wide')
  all('[data-template]',d).forEach(b=>b.onclick=()=>this.create(b.dataset.template))
  all('[data-append]',d).forEach(b=>b.onclick=()=>{d.close();this.addBlock(b.dataset.append)})
  $('saveTemplate').onclick=()=>this.save(false);$('saveBlock').onclick=()=>this.save(true)
  $('loadTemplate').onclick=()=>$('importFile').click()
 }
 async help(){
  if(web)return web.help()
  const boot=await api('bootstrap');this.a.boot.model=boot.model
  const steps=[
   ['Images','加入自己的素材','把视频或照片拖到导入节点，或点「选择文件」直接引用原片。拖入文件会复制一份到项目目录。可以在素材库添加人物、地点、事件等标签。'],
   ['MessageSquareText','写下想法','用「先…然后…最后…」描述镜头顺序，也可以写节奏、画幅和时长。编排节点会结合画面线索和标签生成初稿，复杂叙事请在分镜中确认。'],
   ['GitBranch','搭建和修改','从右边圆点拉到同色的左边圆点，或拉到空白处选择下一步。单击连线可插入一步或断开。右键节点可以临时旁路。只执行目标节点和它的上游。'],
   ['ListVideo','检查分镜','点「看分镜」了解每一镜的选取依据。打开「微调分镜」可以拖动排序、调整入出点和时长。改动会留在可随时重设的节点中。'],
   ['MonitorPlay','预览与回改','预览时可以逐帧前进或后退，点「切一刀」拆开当前镜头，也可以按时间标记意见，点「改这镜」直接定位。导出菜单和版本记录会保留历史版本。'],
   ['Aperture','剪参考视频同款','在「流程模板」选择「参考视频同款」，放入原片并运行拆镜。检索词可以逐镜修改。搜索只发送通用词或你填写的公开检索词，画面留在本机。'],
   ['Search','选用相似素材','点击候选锁定该镜，未锁定的镜头会自动选择。可以把自己的素材接到「本机备选」。网络素材使用前请核对来源和许可。'],
   ['WandSparkles','只改一个时刻','在预览中暂停，点「精修这一刻」，框选或涂抹后说明修改要求。对比原帧，再应用为节点。需要进一步改图时可以保存本机精修单。'],
   ['Scissors','接着在剪映里改','从预览或成片进入「剪映接续编辑」。精修包有按编号排好的画面、可用音轨、字幕和时间线。剪映版本不兼容时可以手动导入。'],
   ['Bookmark','复用流程','保存整套流程，或按住 Shift 逐个选择节点保存为模块。模块会放到节点库，拖出后可以独立修改参数。']
  ]
  dialog('使用指南','<div class="helpGrid">'+steps.map((s,i)=>'<article><h3>'+icon(s[0])+(i+1)+'  '+s[1]+'</h3><p>'+s[2]+'</p></article>').join('')+'</div><hr><p>滚轮缩放　空白处拖动画布　F 全览　Shift 多选　Ctrl + D 复制　Delete 删除　Ctrl + Z 撤销</p>'+
    tip((boot.model?'本机画面语义匹配已启用':'画面语义模型未就绪，先按标签、文件名与明暗等特征选镜')+' · '+(boot.engine?'音视频引擎已就绪':'未找到 FFmpeg')+' · 可用 '+bytes(boot.free))+'<p class="small path">'+esc(boot.root)+'</p>',
   '<button class="btn close primary">知道了</button>','wide')
 }
 quit(){
  const d=dialog('退出本机工作台','<p>流程将先保存。退出后，其他打开此工作台的页面也会断开。</p>','<button class="btn close">取消</button><button class="btn" id="doQuit">保存并退出</button>')
  $('doQuit').onclick=async()=>{await this.a.flush();await api('quit',{});d.close();document.body.innerHTML='<div class="goodbye">工作台已退出。下次请双击「启动视频工作流」。</div>'}
 }
}
