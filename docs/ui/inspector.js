import {web,$,q,all,esc,icon,clone,api,toast,menu,ask,dialog,tip,portColor,thumb,tidy,format,bytes} from './ui.js'
import {sourceHTML,mount} from './viewer.js'
const control=(id,title,ic='Play',style='btn')=>'<button id="'+id+'" class="'+style+'">'+icon(ic,16)+esc(title)+'</button>'
const meta=m=>m.missing?'原片不在原路径':(m.kind==='audio'?'音频':m.width+' × '+m.height)+(m.kind==='image'?'':' · '+tidy(m.duration)+' 秒')
const flag=(on,text)=>'<span class="flag '+(on?'ok':'')+'">'+esc(text)+'</span>'
const star=(ico,color,size=16)=>'<span class="iconTag" style="--tone:'+color+'">'+icon(ico,size)+'</span>'
export class Panels{
 constructor(app){this.a=app;this.mode='nodes';this.side='params'}
 bind(){
  const a=this.a
  $('nodesTab').onclick=()=>this.tab('nodes');$('mediaTab').onclick=()=>this.tab('media')
  $('blocksTab').onclick=()=>this.tab('blocks')
  $('search').oninput=()=>this.library()
  $('propTab').onclick=()=>this.show('params');$('resultTab').onclick=()=>this.show('results')
  $('srtFile').onchange=async e=>{
   const file=e.target.files[0];e.target.value=''
   if(file){const caption=await file.text();if(caption.length>50000)return toast('请使用 5 万字以内的字幕。',true);a.config(this.subtitleNode,{caption,kind:'srt'})}
  }
 }
 tab(mode){
  this.mode=mode
  $('nodesTab').classList.toggle('active',mode==='nodes');$('mediaTab').classList.toggle('active',mode==='media')
  $('blocksTab').classList.toggle('active',mode==='blocks')
  $('search').placeholder=mode==='nodes'?'搜索节点':mode==='blocks'?'搜索模块':'搜索文件名或标签';$('search').value=''
  $('library').scrollTop=0;this.library()
 }
 img(item){
  const t=item.thumb
  return t?'<img loading="lazy" alt="" src="'+thumb(this.a.doc.id,t)+'">':'<span class="audioImg">'+icon('AudioLines',21)+'</span>'
 }
 library(){
  const a=this.a,lib=$('library'),find=$('search').value.toLowerCase().trim(),has=s=>s.toLowerCase().includes(find)
  if(this.mode==='nodes'){
   const block=a.boot.templates.filter(t=>t.block&&has(t.name))
   const row=(k,v,ic,color,title,hint)=>'<button class="paletteItem" draggable="true" data-drag="'+k+'" data-key="'+v+'" title="'+esc(hint)+'">'+star(ic,color)+'<b>'+esc(title)+'</b>'+icon('GripVertical',15)+'</button>'
   const blocks=block.map(t=>row('block',t.id,'Workflow','#2a7761',t.name,t.hint)).join('')
   lib.innerHTML=(blocks?'<h4>我的模块</h4>'+blocks:'')+a.boot.groups.map((group,g)=>{
    const kinds=Object.values(a.spec).filter(s=>s.group===g&&has(s.name+' '+group+' '+s.key+' '+s.description))
    return kinds.length?'<h4>'+esc(group)+'</h4>'+kinds.map(t=>row('node',t.key,t.icon,portColor(t.output),t.name,t.description)).join(''):''
   }).join('')
   if(!lib.innerHTML)lib.innerHTML='<p class="emptyText">没有匹配的节点</p>'
   all('[data-drag]',lib).forEach(b=>b.onclick=()=>b.dataset.drag==='node'?a.g.add(b.dataset.key):a.projects.addBlock(b.dataset.key))
  }else if(this.mode==='blocks'){
   const cards=items=>items.map(t=>'<button class="moduleCard" draggable="true" data-drag="block" data-key="'+t.id+'">'+a.projects.mini(t)+'<b>'+esc(t.name)+'</b><small>'+esc(t.hint)+'</small></button>').join('')
   const mine=a.projects.blocks.filter(t=>t.own&&has(t.name)),bundles=a.projects.bundles.filter(t=>has(t.name+' '+t.hint))
   lib.innerHTML='<p class="small">拖到匹配的连线上自动接入，或放到空白处自己连线。</p>'+
    (mine.length?'<h4>我的模块</h4>'+cards(mine):'')+
    (bundles.length?'<h4>常用模块</h4>'+cards(bundles):'')+
    (mine.length||bundles.length?'':'<p class="emptyText">没有匹配的模块。</p>')+
    '<p class="small">按住 Shift 多选节点，再点右侧「存为模块」。</p>'
   all('[data-drag]',lib).forEach(b=>b.onclick=()=>a.projects.addBlock(b.dataset.key))
  }else{
   const entries=a.doc.assets.filter(m=>has([m.name,m.id,m.tags].join(' ')))
   lib.innerHTML='<div class="libButtons">'+control('moreMedia','添加素材','Plus','btn')+control('ways','','ChevronDown','btn')+'</div>'+
    (entries.length?'<p class="small">拖到输入节点，点击可预览或添加标签。</p>':'<p class="emptyText">'+(find?'没有匹配素材':'选择本机文件或将文件拖进画布。')+'</p>')+
    entries.map(m=>'<button class="miniature" data-drag="media" draggable="true" data-key="'+m.id+'" title="'+esc(m.name)+'">'+this.img(m)+'<span><b>'+esc(m.name)+'</b><small class="'+(m.missing?'danger':'')+'">'+esc(m.tags||meta(m))+'</small></span></button>').join('')
   $('moreMedia').onclick=()=>a.pick()
   $('ways').onclick=()=>menu($('ways'),[['Folder','导入文件夹',()=>a.pick(null,'folder')],web?['Images','选择本机文件',()=>a.pick(null)]:['Clipboard','粘贴本机路径',()=>a.paths()]])
   all('.miniature',lib).forEach(b=>b.onclick=()=>this.mediaDetail(b.dataset.key))
  }
  all('[data-drag]',lib).forEach(b=>b.ondragstart=e=>{
   e.dataTransfer.setData('application/x-'+b.dataset.drag,b.dataset.key);e.dataTransfer.effectAllowed='copy'
  })
 }
 mediaDetail(id){
  const a=this.a,m=a.doc.assets.find(t=>t.id===id)
  if(!m)return
  const media=m.missing?tip('原片不在原路径，请重新添加文件。','warn'):m.kind==='image'?'<div class="sourceView">'+this.img(m)+'</div>':sourceHTML(a.doc.id,m)
  const d=dialog(m.name,media+'<p class="small">'+esc(m.id)+'　'+esc(meta(m))+'　'+bytes(m.bytes)+'</p><label class="field">画面标签<input id="tags" value="'+esc(m.tags||'')+'" maxlength="200" placeholder="地点、人物、动作、情境"></label><p class="small">标签供筛选和编排分镜使用。给关键画面加上与你描述相同的词语，选镜会更准确。</p>',
   control('put','放入节点','Plus')+'<span class="grow"></span><button class="btn close">取消</button>'+control('tagOk','保存标签','Check','btn primary'))
  if(!m.missing&&m.kind!=='image')mount(d,a.doc.id,m)
  const save=async()=>{
   if($('tags').value.trim()!==(m.tags||'')){
    a.doc.assets=await api('retag',{pid:a.doc.id,id,tags:$('tags').value})
    a.results=Object.create(null);a.g.render();this.library();this.render()
   }
   d.close()
  }
  $('put').onclick=async()=>{await save();a.attach([id])}
  $('tagOk').onclick=save
 }
 select(id){
  if(id)$('work').classList.remove('rightOff')
  if(id&&innerWidth<=820)$('work').classList.add('leftOff')
  this.show('params')
  if(!this.a.boot.model&&this.a.g.node(id)?.type==='arrange')api('health').then(info=>{
   if(info.model){this.a.boot.model=true;if($('modelStatus'))$('modelStatus').textContent='本机画面匹配可用'}
  }).catch(()=>{})
 }
 show(tab){
  this.side=tab
  $('propTab').classList.toggle('active',tab==='params');$('resultTab').classList.toggle('active',tab==='results')
  $('inspector').scrollTop=0;this.render()
 }
 media(n){
  const a=this.a,ref=n.type==='reference',audio=n.type==='sound'||ref,list=a.doc.assets.filter(m=>ref?m.kind==='video':audio?m.acodec:m.kind!=='audio')
  const ids=audio?[n.config.id].filter(Boolean):n.config.ids
  const deck='<div class="dropArea" id="chooseFiles" role="button" tabindex="0">'+icon(ref?'Aperture':audio?'FileMusic':'ImagePlus',28)+'<strong>'+(ref?'选择参考视频':audio?'选择音频或视频':'选择视频或照片')+'</strong><span>或将文件拖到这里</span></div>'+
   '<div class="two">'+control('byFolder','文件夹','FolderOpen')+control('byPath',web?'试剪示例':'粘贴路径',web?'Play':'Clipboard')+'</div>'
  return deck+(list.length?'<div class="line sectionTitle"><b>已选 '+ids.length+' / '+list.length+'</b><span class="grow"></span>'+(audio?'':'<button class="link" id="chooseAll">全选</button>')+'<button class="link" id="chooseNone">清空</button></div>'+
   '<div class="assetList">'+list.map(m=>'<div class="assetRow"><label class="checkedAsset"><input '+(ids.includes(m.id)?'checked':'')+' type="'+(audio?'radio':'checkbox')+'" name="assetPick" value="'+m.id+'">'+this.img(m)+'<span><b title="'+esc(m.name)+'">'+esc(m.name)+'</b><small class="'+(m.missing?'danger':'')+'">'+esc(meta(m))+'</small></span></label><button class="ico" data-detail="'+m.id+'" title="查看素材或修改标签">'+icon('Pencil',14)+'</button></div>').join('')+'</div>':'')+
   (web?'<p class="small webNote">拖入视频或图片即可开始。'+(a.boot.temporary?'素材仅在本次打开期间可用。':'素材保存在此浏览器，无需上传。')+'示例会单独新建项目。</p>':'<p class="small">选择文件或路径会引用原件。拖入文件会在本机项目里保存副本。</p>')
 }
 mediaEvents(n){
  const a=this.a,b=$('chooseFiles')
  b.onclick=()=>a.pick(n.id)
  b.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();b.click()}}
  b.ondragover=e=>{e.preventDefault();b.classList.add('over')}
  b.ondragleave=()=>b.classList.remove('over')
  b.ondrop=e=>{
   e.preventDefault();b.classList.remove('over')
   const mid=e.dataTransfer.getData('application/x-media')
   if(mid)a.attach([mid],n.id)
   else if(e.dataTransfer.files.length)a.drop([...e.dataTransfer.files],n.id)
  }
  $('byFolder').onclick=()=>a.pick(n.id,'folder')
  $('byPath').onclick=()=>web?web.demo():a.paths(n.id)
  const checks=all('[name="assetPick"]')
  for(const el of checks)el.onchange=()=>{
   const c=n.type==='reference'?{id:el.value,fromSec:0,toSec:0,cuts:''}:n.type==='sound'?{id:el.value,start:0}:{ids:el.checked?[...n.config.ids,el.value]:n.config.ids.filter(id=>id!==el.value)}
   a.config(n.id,c)
  }
  if($('chooseAll'))$('chooseAll').onclick=()=>a.config(n.id,{ids:checks.map(e=>e.value)})
  if($('chooseNone'))$('chooseNone').onclick=()=>a.config(n.id,n.type==='reference'?{id:''}:n.type==='sound'?{id:'',start:0}:{ids:[]})
  all('[data-detail]').forEach(el=>el.onclick=()=>this.mediaDetail(el.dataset.detail))
 }
 field(n,f){
  const v=n.config[f.key],key=f.key,kind=f.kind
  if(kind==='hidden'||n.type==='words'&&(key==='at'&&n.config.kind!=='custom'||key==='duration'&&n.config.kind==='srt'))return ''
  if(['media','audio','video'].includes(kind))return this.media(n)
  if(kind==='image')return this.a.fx.imageField(n)
  if(n.type==='conform'&&key==='picks')return control('inspectMatches','逐镜对照与选用','GalleryHorizontalEnd','btn full')+(v.length?control('clearMatches','清空 '+v.length+' 个指定镜头','RotateCcw','bare full'):'')
  if(kind==='shots')return '<div class="boxText">'+(v.length?v.length+' 镜已调整':'尚未手动调整')+'</div>'+control('editShots','打开分镜微调','ListVideo','btn full')+(v.length?control('resetEdits','重载上游分镜','RotateCcw','bare full'):'')
  const attrs=' data-key="'+key+'" class="config" aria-label="'+esc(f.label)+'"'
  const range=' min="'+f.min+'" max="'+f.max+'" step="'+f.step+'"'
  const hint=f.hint?'<small>'+esc(f.hint)+'</small>':''
  const head='<span>'+esc(f.label)+'</span>'
  if(kind==='switch')return '<div class="field"><label class="switch">'+head+'<input type="checkbox" '+attrs+(v?' checked':'')+'><i></i></label>'+hint+'</div>'
  let field=''
  if(kind==='select')field='<select'+attrs+'>'+Object.entries(f.options).map(([id,name])=>'<option value="'+esc(id)+'" '+(id===v?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select>'
  if(kind==='textarea')field='<textarea rows="'+(key==='brief'?6:4)+'" placeholder="'+esc(f.placeholder)+'" maxlength="50000"'+attrs+'>'+esc(v)+'</textarea>'
  if(kind==='text')field='<input type="text" maxlength="500" value="'+esc(v)+'" placeholder="'+esc(f.placeholder)+'"'+attrs+'>'
  if(kind==='number')field='<div class="withUnit"><input type="number" value="'+v+'"'+attrs+range+'><span>'+esc(f.unit)+'</span></div>'
  if(kind==='color')field='<input type="color" value="'+v+'"'+attrs+'>'
  if(kind==='range')field='<output>'+tidy(v)+esc(f.unit)+'</output><input type="range" value="'+v+'"'+attrs+range+'>'
  return '<label class="field '+kind+'">'+head+field+hint+'</label>'+(key==='caption'?control('readSrt','从 SRT 文件导入','FileText','bare srtButton'):'')
 }
 fields(n,s){
  const a=this.a
  if($('chooseFiles'))this.mediaEvents(n)
  if($('readSrt'))$('readSrt').onclick=()=>{this.subtitleNode=n.id;$('srtFile').click()}
  if($('editShots'))$('editShots').onclick=()=>a.review.adjust(n.id)
  if($('resetEdits'))$('resetEdits').onclick=()=>a.config(n.id,{base:'',edits:[]})
  if($('clearMatches'))$('clearMatches').onclick=()=>a.config(n.id,{picks:[]})
  if($('inspectMatches'))$('inspectMatches').onclick=()=>a.fx.fromConform(n)
  if($('addPatch'))$('addPatch').onclick=()=>a.pick(n.id)
  if($('patchAsset'))$('patchAsset').onchange=e=>a.config(n.id,{image:e.target.value})
  if($('locatePatch'))$('locatePatch').onclick=()=>a.fx.relocate(n)
  if($('releasePatch'))$('releasePatch').onclick=()=>a.config(n.id,{bind:'',box:'',mask:''})
  if($('linkLocal'))$('linkLocal').onclick=()=>a.fx.linkLocal(n)
  if($('toGuide'))$('toGuide').onclick=()=>a.fx.guideFrom(n)
  for(const el of all('.config',$('inspector'))){
   const f=s.fields.find(f=>f.key===el.dataset.key),key=f.key
   const apply=()=>{
    let val=el.value
    if(f.kind==='number'||f.kind==='range'){
     if(!val.trim()||!Number.isFinite(+val))return
     val=+val
     if(val<f.min||val>f.max||f.step===1&&!Number.isInteger(val))return
     if(f.kind==='range')el.previousElementSibling.textContent=tidy(val)+(f.unit||'')
    }
    if(f.kind==='switch')val=el.checked
    const redraw=f.kind==='select'&&n.type==='words'&&key==='kind'
    a.config(n.id,{[key]:val},redraw?{}:{form:n.id+'-'+key})
   }
   el.oninput=apply
   if(f.kind==='number'){
    el.onchange=()=>{if(!el.value.trim()||+el.value<f.min||+el.value>f.max||f.step===1&&!Number.isInteger(+el.value)){
      el.value=a.g.node(n.id)?.config[key]??f.default;toast('请输入 '+f.min+' 到 '+f.max+' 的'+(f.step===1?'整数':'数值'),true)
    }else apply()}
   }
  }
 }
 inputs(n,s){
  const a=this.a
  if(!s.inputs.length)return ''
  return '<section class="portsList"><h4>上游连接</h4>'+s.inputs.map(i=>{
   const edge=a.doc.graph.edges.find(e=>e.to===n.id&&e.port===i.id)
   const nodes=a.doc.graph.nodes.filter(t=>t.id!==n.id&&a.spec[t.type].output===i.type)
   return '<label class="inputRow"><span><i style="background:'+portColor(i.type)+'"></i>'+esc(i.label)+'</span><select data-port="'+i.id+'" aria-label="'+esc(i.label)+'来源"><option value="">'+(i.optional?'可不连接':'待连接')+'</option>'+nodes.map((m,j)=>'<option value="'+m.id+'" '+(m.id===edge?.from?'selected':'')+'>'+(nodes.length>1?j+1+' · ':'')+esc(a.name(m))+'</option>').join('')+'</select></label>'
  }).join('')+'</section>'
 }
 results(n,res){
  const a=this.a
  if(!res)return '<div class="emptyResults">'+icon('CirclePlay',32)+'<h3>等待运行</h3><p>运行到当前节点后，可在这里检查结果。</p></div>'
  const idea=res.idea,source=res.shots||res.clips||[]
  return '<div class="dataBox"><strong>'+esc(res.summary)+'</strong><small>'+
   esc((res.width?res.width+' × '+res.height+' · '+res.fps+' fps':res.shape||'')+(res.method?'　'+res.method:''))+'</small></div>'+
   (res.warnings||[]).slice(0,6).map(w=>tip(w,'warn')).join('')+
   (res.type==='matches'||res.type==='guide'?a.fx.result(res):'')+
   (res.version?control('seeVersion','查看 '+res.version,'MonitorPlay','btn full'):'')+
   (res.shots?control('seeStory','查看分镜','ListVideo','btn full'):'')+
   (res.name?'<p>'+esc(res.name)+'</p>':'')+
   (idea?'<dl><dt>节奏</dt><dd>'+({fast:'明快',slow:'舒缓',normal:'自然'}[idea.mood])+'</dd><dt>时长</dt><dd>'+(idea.duration?idea.duration+' 秒':'跟随素材')+'</dd><dt>画幅</dt><dd>'+(idea.shape==='auto'?'跟随素材':esc(idea.shape))+'</dd><dt>声音</dt><dd>'+(idea.mute?'静音':'保留原声')+'</dd></dl>':'')+
   ((idea?.cues||res.cues)?.length?'<h4>画面线索</h4><div class="tags">'+(idea?.cues||res.cues).map(x=>flag(true,x)).join('')+'</div>':'')+
   (idea?.omit?.length?'<h4>按标签排除</h4>'+idea.omit.map(v=>flag(false,v)).join(''):'')+
   (idea?.context?.length?'<h4>氛围参考</h4><p class="small">'+esc(idea.context.join(' · '))+'</p>':'')+
   (source.length?'<h4>'+(res.shots?'时间线':'候选片段')+'</h4>':'')+
   source.slice(0,200).map((m,i)=>'<button class="miniature" data-detail="'+m.src+'">'+this.img(m)+'<span><b title="'+esc(m.why||m.name)+'">'+(i+1)+' · '+esc(m.label||m.name)+'</b><small>'+esc(m.sec?tidy(m.sec)+' 秒 · '+m.why:m.kind==='image'?'照片':format(m.start)+' – '+format(m.end))+'</small></span></button>').join('')+
   ((res.total||source.length)>200?'<p class="small">这里只列出前 200 段。</p>':'')
 }
 render(){
  const a=this.a,n=a.g.node(a.selected),main=$('inspector'),foot=$('footAction'),scroll=main.scrollTop
  foot.innerHTML=''
  if(a.g.pick.size>1){
   main.innerHTML='<h2>已选 '+a.g.pick.size+' 个节点</h2><p class="small">拖动其中任一节点可一起移动。内部连接会随复制和模块一起保留。</p>'+
    control('multiSave','存为模块','Bookmark','btn primary full')+control('multiClone','复制所选','Copy','btn full')+control('multiDelete','移除所选','Trash2','bare full')
   $('multiSave').onclick=()=>a.projects.save(true);$('multiClone').onclick=()=>a.g.duplicate();$('multiDelete').onclick=()=>a.g.remove()
   return
  }
  if(!n){
   main.innerHTML='<div class="summaryIntro">'+icon('Workflow',28)+'<h2>'+esc(a.doc.name)+'</h2><p>点击节点来修改参数，或点击连线插入新的步骤。</p></div><h4>端口颜色</h4>'+
    Object.entries(a.boot.ports).map(([k,name])=>'<div class="colorGuide"><i style="background:'+portColor(k)+'"></i>'+esc(name)+'</div>').join('')+'<hr>'+control('inspectHelp','使用指南','CircleHelp','bare full')+control('projectPreset','保存当前流程','Save','btn full')
   $('inspectHelp').onclick=()=>a.projects.help();$('projectPreset').onclick=()=>a.projects.save(false);return
  }
  const s=a.spec[n.type],res=a.results[n.id],bypass=s.inputs[0]?.type===s.output&&s.inputs.filter(i=>!i.optional).length===1
  const heading='<div class="propHead">'+star(s.icon,portColor(s.output),19)+'<b title="'+esc(a.name(n))+'">'+esc(a.name(n))+'</b><span class="grow"></span><button class="ico" id="nodeMore" title="节点操作">'+icon('Ellipsis')+'</button></div>'
  main.innerHTML=heading+(a.errorNode===n.id?tip(a.failure,'warn'):'')+
    (this.side==='params'?'<p class="desc">'+esc(s.description)+'</p>'+
      (n.bypass?tip('该节点已旁路，运行时会直接传递上游内容。','warn'):'')+
      (n.type==='repair'?control('locatePatch','从上游预览重新框选','ScanLine','btn full')+(n.config.box||n.config.bind?control('releasePatch','清空选区与定位绑定','RotateCcw','bare full'):''):'')+
      (n.type==='seek'?control('toGuide','检查分镜与搜索词','ListVideo','btn full')+control('linkLocal','接入本机备选素材','Images','bare full'):'')+
      '<div class="fields">'+s.fields.map(f=>this.field(n,f)).join('')+'</div>'+
      (n.type==='arrange'?'<p class="small" id="modelStatus">'+(a.boot.model?'本机画面匹配可用':'当前按标签和画面特征匹配')+'</p>':'')+
      this.inputs(n,s)+
      '<div class="line nextOps">'+control('blockSave','存为模块','Bookmark','bare')+'<span class="grow"></span>'+(bypass?control('skip',n.bypass?'启用':'旁路',n.bypass?'Eye':'EyeOff','bare'):'')+'</div>':
      this.results(n,res))
  $('nodeMore').onclick=()=>a.g.nodeMenu($('nodeMore'),n.id)
  if(this.side==='params'){
   this.fields(n,s)
   $('blockSave').onclick=()=>a.projects.save(true)
   if($('skip'))$('skip').onclick=()=>a.change(g=>g.nodes.find(m=>m.id===n.id).bypass=!n.bypass)
   for(const sel of all('[data-port]',main))sel.onchange=()=>{
    let ok=a.change(g=>{
     g.edges=g.edges.filter(e=>e.to!==n.id||e.port!==sel.dataset.port)
     if(sel.value)g.edges.push({from:sel.value,to:n.id,port:sel.dataset.port})
    })
    if(!ok)this.render()
   }
  }else{
   if($('seeVersion'))$('seeVersion').onclick=()=>a.review.open(res.version)
   if($('seeStory'))$('seeStory').onclick=()=>a.review.story(n.id)
   if($('seeMatches'))$('seeMatches').onclick=()=>res.type==='matches'?a.fx.compare(n.id):a.fx.guide(n.id)
   all('[data-detail]',main).forEach(b=>b.onclick=()=>this.mediaDetail(b.dataset.detail))
  }
  main.scrollTop=scroll
  const out=n.type==='out',plan=s.output==='plan'
  foot.innerHTML=control('runThis',plan||out?'看分镜':'运行到此处',plan||out?'ListVideo':'Play','btn')+
   (plan?control('peekHere','预览到此','Play','btn primary'):out?control('makeFinal','导出成片','Download','btn primary'):'')
  $('runThis').onclick=()=>a.run('plan',n.id,plan||out?()=>a.review.story(n.id):null)
  if(plan)$('peekHere').onclick=()=>a.run('preview',n.id)
  if(out)$('makeFinal').onclick=()=>a.run('export',n.id)
 }
}
