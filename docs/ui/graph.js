import {web,$,q,all,esc,icon,clone,menu,closePopup,toast,thumb,portColor,tidy} from './ui.js'
const W=218,H=169
const newid=()=> 'n'+crypto.randomUUID().replaceAll('-','').slice(0,13)
const clamp=(n,a,b)=>Math.max(a,Math.min(n,b))
const word=(a,b)=>a==null?b:a
const iconTag=(name,color)=>'<span class="iconTag" style="--tone:'+color+'">'+icon(name,17)+'</span>'
const py=(i,total)=>total===1?91:77+i*42
export class Graph {
 constructor(ctx){
  this.ctx=ctx;this.board=$('canvas');this.world=$('world');this.nodes=$('cards');this.wires=$('wires')
  this.offset={x:15,y:15};this.k=1;this.fitMode=true;this.pick=new Set();this.pan=false;this.space=false
  this.pos=null;this.cable=null;this.edge=-1
  const el=this.board
  el.addEventListener('pointerdown',e=>this.down(e))
  window.addEventListener('pointermove',e=>this.move(e))
  window.addEventListener('pointerup',e=>this.up(e))
  window.addEventListener('pointercancel',()=>this.resetDrag())
  el.addEventListener('wheel',e=>{
    if(e.target.closest('#overview'))return
    e.preventDefault()
    const p=this.here(e)
    if(e.shiftKey){this.offset.x-=e.deltaY;this.fitMode=false;this.paint()}
    else this.zoom(this.k*Math.exp(-e.deltaY*.0015),p)
  },{passive:false})
  el.addEventListener('dblclick',e=>{
    if(e.target.closest('.node,.corner,#overview,.wirehit,.port'))return
    this.choices(e)
  })
  el.addEventListener('contextmenu',e=>{
    e.preventDefault()
    const n=e.target.closest('.node'),w=e.target.closest('[data-edge]'),p=e.target.closest('.port')
    if(p&&p.dataset.side==='input')return this.inputMenu(e,p)
    if(n)return this.nodeMenu(e,n.dataset.id)
    if(w)return this.edgeMenu(e,+w.dataset.edge)
    this.choices(e)
  })
  el.addEventListener('click',e=>{
    let b=e.target.closest('button[data-act]')
    if(!b)return
    e.stopPropagation()
    const {act}=b.dataset,id=b.closest('.node').dataset.id
    if(act==='menu')this.nodeMenu(b,id)
    else if(act==='exec')this.ctx.run('plan',id)
    else if(act==='add')this.ctx.addFiles(id)
    else if(act==='edit'){this.select(id);this.ctx.edit(id)}
  })
  el.addEventListener('dragover',e=>{
    if(!e.dataTransfer.types.some(x=>['application/x-node','application/x-media','application/x-block','Files'].includes(x)))return
    e.preventDefault();e.dataTransfer.dropEffect='copy'
    const hover=e.target.closest('[data-edge]')
    if(this.highlighted!==hover){
     this.highlighted?.classList.remove('target');this.highlighted=hover
     hover?.classList.add('target')
    }
    if(e.dataTransfer.types.includes('Files'))$('dropzone').hidden=false
  })
  const clear=()=>{this.highlighted?.classList.remove('target');this.highlighted=null;$('dropzone').hidden=true}
  el.addEventListener('dragleave',e=>{if(!el.contains(e.relatedTarget))clear()})
  document.addEventListener('dragend',clear)
  el.addEventListener('drop',e=>{
    e.preventDefault();clear()
    const key=e.dataTransfer.getData('application/x-node'),mid=e.dataTransfer.getData('application/x-media')
    const p=this.point(e);p.x-=W/2;p.y-=26
    let id=e.target.closest('.node')?.dataset.id
    const tid=e.dataTransfer.getData('application/x-block'),wire=e.target.closest('[data-edge]')
    if(tid)this.ctx.block(tid,p,wire?+wire.dataset.edge:-1)
    else if(key&&Object.hasOwn(this.spec,key)){
      if(wire){
       const i=+wire.dataset.edge,t=this.spec[key],out=this.spec[this.node(this.g.edges[i].from).type].output
       if(t.output===out&&t.inputs[0]?.type===out&&t.inputs.filter(x=>!x.optional).length===1)return this.insert(i,key)
      }
      this.add(key,p)
    }
    else if(mid)this.ctx.attach([mid],id,p)
    else if(e.dataTransfer.files?.length)this.ctx.drop([...e.dataTransfer.files],id,p)
  })
  $('fit').onclick=()=>this.fit()
  $('more').onclick=()=>this.zoom(this.k*1.2)
  $('less').onclick=()=>this.zoom(this.k/1.2)
  $('percent').onclick=()=>this.zoom(1)
  $('layout').onclick=()=>this.layout()
  $('pan').onclick=()=>this.togglePan(true)
  $('moveNodes').onclick=()=>this.togglePan(false)
  $('overview').onpointerdown=e=>{e.stopPropagation();this.seekMap(e);this.pos={mode:'mini'}}
  this.resize=new ResizeObserver(()=>{if(this.fitMode)this.fit();else this.paint()});this.resize.observe(el)
 }
 get g(){return this.ctx.graph()}
 get spec(){return this.ctx.spec}
 node(id){return this.g.nodes.find(n=>n.id===id)}
 togglePan(on){this.pan=on;$('pan').classList.toggle('chosen',on);$('moveNodes').classList.toggle('chosen',!on);this.board.classList.toggle('hand',on||this.space)}
 here(e){const r=this.board.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
 local(p){return {x:(p.x-this.offset.x)/this.k,y:(p.y-this.offset.y)/this.k}}
 point(e){return this.local(this.here(e))}
 viewport(){return {w:this.board.clientWidth,h:this.board.clientHeight}}
 bounds(){
  const a=this.g.nodes
  return !a.length?{x:0,y:0,w:W,h:H}:{x:Math.min(...a.map(n=>n.x)),y:Math.min(...a.map(n=>n.y)),
     w:Math.max(...a.map(n=>n.x))-Math.min(...a.map(n=>n.x))+W,h:Math.max(...a.map(n=>n.y))-Math.min(...a.map(n=>n.y))+H}
 }
 fit(){
  const size=this.viewport(),b=this.bounds()
  if(!size.w||!size.h)return
  this.fitMode=true
  this.k=clamp(Math.min((size.w-70)/b.w,(size.h-162)/b.h),.16,1.16)
  this.offset={x:(size.w-b.w*this.k)/2-b.x*this.k,y:(size.h-b.h*this.k)/2-b.y*this.k-8}
  this.paint()
 }
 zoom(f,to){
  const {w,h}=this.viewport(),o=to||{x:w/2,y:h/2},pt=this.local(o)
  this.k=clamp(f,.16,2.05);this.offset={x:o.x-pt.x*this.k,y:o.y-pt.y*this.k}
  this.fitMode=false;this.paint()
 }
 paint(){
  const {x,y}=this.offset,k=this.k
  this.world.style.transform='translate('+x+'px,'+y+'px) scale('+k+')'
  this.board.style.backgroundPosition=x+'px '+y+'px'
  this.board.style.backgroundSize=(k<.6?44*k:22*k)+'px '+(k<.6?44*k:22*k)+'px'
  $('percent').textContent=Math.round(k*100)+'%'
  this.map()
 }
 map(){
  const {x,y,w,h}=this.bounds()
  let k=Math.min(132/w,68/h),ox=(150-w*k)/2-x*k,oy=(88-h*k)/2-y*k
  this.mini={k,ox,oy}
  const p=n=>({x:n.x*k+ox,y:n.y*k+oy})
  const edges=this.g.edges.map(e=>{
    const a=p(this.node(e.from)),b=p(this.node(e.to))
    return '<path stroke="#b2bbb7" d="M'+(a.x+W*k)+' '+(a.y+H*k/2)+'L'+b.x+' '+(b.y+H*k/2)+'"/>'
  }).join('')
  const cards=this.g.nodes.map(n=>'<rect x="'+p(n).x+'" y="'+p(n).y+'" width="'+k*W+'" height="'+k*H+'" rx="2" fill="'+portColor(this.spec[n.type].output)+'" opacity="'+(this.pick.has(n.id)?1:.48)+'"/>').join('')
  const view=this.viewport()
  $('mini').innerHTML=edges+cards+'<rect x="'+(ox-this.offset.x*k/this.k)+'" y="'+(oy-this.offset.y*k/this.k)+'" width="'+(view.w*k/this.k)+'" height="'+(view.h*k/this.k)+'" rx="3" stroke="#116954" fill="#1788660b"/>'
 }
 seekMap(e){
  const r=$('mini').getBoundingClientRect(),v=this.viewport(),{ox,oy,k}=this.mini
  this.fitMode=false
  this.offset={x:v.w/2-((e.clientX-r.left)*150/r.width-ox)*this.k/k,y:v.h/2-((e.clientY-r.top)*88/r.height-oy)*this.k/k}
  this.paint()
 }
 zoomTo(id){
  const n=this.node(id);if(!n)return
  const size=this.viewport(),{x,y}=this.offset
  if(this.k<.55||size.w<W*this.k+40||size.h<H*this.k+80){
    this.k=Math.max(this.k,.86)
    this.offset={x:size.w/2-(n.x+W/2)*this.k,y:size.h/2-(n.y+H/2)*this.k};this.fitMode=false;this.paint()
  }else{
    const nx=clamp(x,20-n.x*this.k,size.w-20-(n.x+W)*this.k)
    const ny=clamp(y,36-n.y*this.k,size.h-40-(n.y+H)*this.k)
    if(nx!==x||ny!==y){this.offset={x:nx,y:ny};this.fitMode=false;this.paint()}
  }
 }
 select(id,toggle=false){
  this.edge=-1
  if(!toggle)this.pick.clear()
  if(id){if(toggle&&this.pick.has(id))this.pick.delete(id);else this.pick.add(id)}
  this.mark();this.ctx.select([...this.pick].at(-1)||null)
 }
 mark(){
  all('.node',this.nodes).forEach(c=>c.classList.toggle('selected',this.pick.has(c.dataset.id)))
  all('.lineGroup',this.wires).forEach((g,i)=>g.classList.toggle('active',i===this.edge))
  this.map()
 }
 badge(n){
  const data=this.ctx.results()[n.id]
  if(n.bypass)return ['旁路','skipped']
  if(this.ctx.error()===n.id)return ['待修正','bad']
  if(this.ctx.busyNode()===n.id)return ['运行中','doing']
  if(data)return ['已运行','done']
  return ['','']
 }
 card(n){
  const type=n.type,info=this.spec[type],cfg=n.config
  const [state,cls]=this.badge(n),tone=portColor(info.output)
  const images=this.ctx.assets(),result=this.ctx.results()[n.id]
  let content='',foot='',btn=''
  if(type==='media'){
    const assets=cfg.ids.map(id=>images.find(i=>i.id===id)).filter(Boolean)
    content=assets.length?'<div class="nodeThumbs">'+assets.slice(0,3).map(v=>'<img alt="" src="'+thumb(this.ctx.pid(),v.thumb)+'">').join('')+'</div>':
      '<button class="nodeDrop" data-act="add">'+icon('ImagePlus',22)+'<span>添加视频或照片</span></button>'
    foot=assets.length?assets.length+' 份素材':'等待导入'
  }else if(type==='reference'){
    const video=images.find(m=>m.id===cfg.id)
    content=video?'<div class="nodeThumbs"><img src="'+thumb(this.ctx.pid(),video.thumb)+'" alt=""></div>':'<button class="nodeDrop" data-act="add">'+icon('Aperture',21)+'<span>放入一条参考视频</span></button>'
    foot=video?tidy(video.duration)+' 秒 · '+video.name:'只分析画面与节奏'
  }else if(type==='sound'){
    const m=images.find(v=>v.id===cfg.id)
    content='<button class="nodeDrop" data-act="add">'+icon('AudioLines',21)+'<span>'+esc(m?.name||'添加音频')+'</span></button>';foot=m?tidy(m.duration)+' 秒':'等待导入'
  }else if(type==='idea'){
    content='<button class="cardText '+(cfg.brief?'':'dim')+'" data-act="edit">'+esc(cfg.brief||'写下你想要的画面、顺序与节奏…')+'</button>'
    foot=(cfg.duration?cfg.duration+' 秒':'自动时长')+' · '+({auto:'跟随描述',fast:'明快',normal:'自然',slow:'舒缓'}[cfg.mood])
  }else if(type==='split'){
    content='<div class="nodeInfo"><b>'+ (cfg.detect?'场景切分':'按长度分段')+'</b><p>'+(cfg.span?'每段最长 '+cfg.span+' 秒':'保留长镜头')+'</p></div>'
    foot='阈值 '+cfg.threshold+' · '+(cfg.skipBlack?'过滤近黑':'保留暗场')
  }else if(type==='arrange'){
    content='<div class="nodeInfo"><b>'+({brief:'按创作想法编排',source:'按输入顺序',quality:'画面质量优先',day:'从明亮到夜色'}[cfg.mode])+'</b><p>'+(cfg.seconds?cfg.seconds+' 秒 / 镜':'自动选择镜头长度')+'</p></div>'
    foot=cfg.keep?'保留原声':'关闭原声'
  }else if(type==='out'){
    content='<div class="nodeInfo outputInfo"><b>'+cfg.size+'p <em>·</em> '+(cfg.fps==='auto'?(web?'25 fps':'跟随帧率'):cfg.fps+' fps')+'</b><p>'+(web?'MP4 或 WebM':'MP4 <em>·</em> H.264')+'</p></div>'
    foot=cfg.title||'跟随项目名称'
  }else{
    const lines={select:[cfg.match||'按条件过滤',cfg.omit?'排除 '+cfg.omit:'时长 ≥ '+cfg.minSec+' 秒'],pool:['素材 A + 素材 B',cfg.unique?'区间去重':'全部保留'],
      edit:[cfg.edits?.length?cfg.edits.length+' 个手动镜头':'使用上游分镜','调整区间和顺序'],pace:[cfg.speed+'× 播放',cfg.overlap?'叠化 '+cfg.overlap+' 秒':'直接切换'],
      concat:[cfg.order==='ab'?'段落 A → B':'段落 B → A','拼接两条时间线'],grade:[info.fields[0].options?.[cfg.look]||'调色','饱和度 '+cfg.sat+'  ·  冷暖 '+cfg.warmth],
      frame:[cfg.ratio==='auto'?'跟随画幅':cfg.ratio,cfg.fit==='cover'?'裁切填满':'完整保留'],mix:[cfg.mute?'关闭原声':'原声 '+cfg.original+' dB','外接音量 '+cfg.gain+' dB'],
      seek:[cfg.scope==='local'?'本机素材比对':cfg.scope==='prefer'?'本机优先':'联网检索相似画面',cfg.cacheOnly?'已离线 · 只读缓存':(cfg.photos?'视频和照片':'无声视频')+' · 每镜 '+cfg.take+' 个'],
      conform:[cfg.picks?.length?'已指定 '+cfg.picks.length+' 镜':'自动选用相似素材','沿用参考节奏 · '+cfg.resolution+'p'],
      repair:[(cfg.action==='auto'&&cfg.instruction)||info.fields[0].options?.[cfg.action]||'精修','第 '+tidy(cfg.at)+' 秒 · '+(cfg.duration?tidy(cfg.duration)+' 秒':'单帧')+(cfg.box||cfg.mask?' · 局部':'')],
      words:[info.fields[0].options?.[cfg.kind]||'文字',cfg.caption||'等待填写']}[type]||[info.name,'']
    content='<div class="nodeInfo"><b>'+esc(lines[0])+'</b><p>'+esc(lines[1])+'</p></div>';foot=info.description.split('。')[0]
  }
  if(result?.summary&&!n.bypass)foot=result.summary
  const ports=info.inputs.map((p,i)=>'<button class="port in '+(this.g.edges.some(e=>e.to===n.id&&e.port===p.id)?'has':'')+'" title="'+p.label+(p.optional?'（可选）':'')+' · 输入" aria-label="'+info.name+' '+p.label+' 输入" data-side="input" data-port="'+p.id+'" data-type="'+p.type+'" style="top:'+py(i,info.inputs.length)+'px;--port:'+portColor(p.type)+'"><span>'+p.label+'</span></button>').join('')+
    (type==='out'?'':'<button aria-label="'+info.name+' 输出" class="port out '+(this.g.edges.some(e=>e.from===n.id)?'has':'')+'" data-type="'+info.output+'" data-side="output" title="'+this.ctx.ports[info.output]+' · 输出" style="top:91px;--port:'+tone+'"><span>'+this.ctx.ports[info.output]+'</span></button>')
  return '<article class="node '+cls+(this.pick.has(n.id)?' selected':'')+'" data-id="'+n.id+'" data-kind="'+type+'" style="left:'+n.x+'px;top:'+n.y+'px;--tone:'+tone+'">'+
    '<div class="nodeTitle">'+iconTag(info.icon,tone)+'<strong>'+esc(n.label||info.name)+'</strong><button class="ico" data-act="menu" title="节点操作">'+icon('Ellipsis',16)+'</button></div>'+
    '<div class="nodeBody">'+content+'</div><div class="nodeFoot"><span>'+esc(foot)+'</span>'+(state?'<small>'+esc(state)+'</small>':'<button data-act="exec" title="运行到此节点" class="ico">'+icon('Play',14)+'</button>')+'</div>'+ports+'</article>'
 }
 render(){
  this.nodes.innerHTML=this.g.nodes.map(n=>this.card(n)).join('')
  $('emptyGraph').hidden=!!this.g.nodes.length
  $('overview').hidden=!this.g.nodes.length
  $('stats').textContent=this.g.nodes.length+' 个节点  ·  '+this.g.edges.length+' 条连接'
  this.draw();this.paint()
 }
 anchor(id,port=null){
  const n=this.node(id),spec=this.spec[n.type],p=this.pos?.coords?.get(id)||n
  if(!port)return {x:p.x+W,y:p.y+91}
  return {x:p.x,y:p.y+py(spec.inputs.findIndex(v=>v.id===port),spec.inputs.length)}
 }
 curve(a,b){
  const x=b.x-a.x,y=b.y-a.y
  if(x>=20){
   let m=Math.max(36,x*.48)
   return 'M'+a.x+' '+a.y+' C'+(a.x+m)+' '+a.y+' '+(b.x-m)+' '+b.y+' '+b.x+' '+b.y
  }
  const h=Math.abs(y)>195?(a.y+b.y)/2:Math.max(a.y,b.y)+115
  return 'M'+a.x+' '+a.y+' C'+(a.x+70)+' '+a.y+' '+(a.x+60)+' '+h+' '+a.x+' '+h+' L'+b.x+' '+h+' C'+(b.x-60)+' '+h+' '+(b.x-70)+' '+b.y+' '+b.x+' '+b.y
 }
 draw(){
  let html=''
  this.g.edges.forEach((e,i)=>{
    const d=this.curve(this.anchor(e.from),this.anchor(e.to,e.port))
    const color=portColor(this.spec[this.node(e.from).type].output)
    html+='<g class="lineGroup '+(this.edge===i?'active ':'')+(this.ctx.busyNode()===e.to?'runningEdge':'')+'" data-edge="'+i+'" style="--edge:'+color+'"><path class="wire" d="'+d+'"/><path class="wirehit" d="'+d+'"><title>点击插入节点或断开连接</title></path></g>'
  })
  if(this.cable){
   const c=this.cable,a=this.anchor(c.id,c.port)
   html+='<path class="wire pending" style="--edge:'+portColor(c.kind)+'" d="'+(c.side==='output'?this.curve(a,c.point):this.curve(c.point,a))+'"/>'
  }
  this.wires.innerHTML=html
 }
 resetDrag(){this.pos=null;this.board.classList.remove('grabbing');this.stopCable()}
 stopCable(){this.cable=null;this.board.classList.remove('linking');all('.port.hot',this.nodes).forEach(n=>n.classList.remove('hot'));$('hint').textContent='';this.draw()}
 startCable(b,e){
  this.cable={id:b.closest('.node').dataset.id,side:b.dataset.side,port:b.dataset.port||null,kind:b.dataset.type,point:this.point(e),x:e.clientX,y:e.clientY}
  this.board.classList.add('linking')
  all('.port',this.nodes).filter(p=>p.dataset.side!==b.dataset.side&&p.dataset.type===b.dataset.type&&p.closest('.node')!==b.closest('.node')).forEach(p=>p.classList.add('hot'))
  $('hint').textContent='连接到高亮的'+(b.dataset.side==='output'?'输入':'输出')+'端口 · Esc 取消'
  this.draw()
 }
 down(e){
  if(e.button===2||this.ctx.busy())return
  if(e.target.closest('.corner,#overview,#running,#emptyGraph'))return
  const port=e.target.closest('.port'),card=e.target.closest('.node'),edge=e.target.closest('[data-edge]')
  if(e.target.closest('button:not(.port),input,textarea'))return
  document.activeElement?.blur()
  if(this.pan||this.space||e.button===1){
    e.preventDefault();this.pos={mode:'pan',x:e.clientX,y:e.clientY,origin:{...this.offset}};this.board.classList.add('grabbing');return
  }
  if(port){
    e.preventDefault();if(this.cable){this.finishCable(port);return}
    this.startCable(port,e);return
  }
  if(this.cable){this.stopCable();return}
  if(edge){this.edgeMenu(e,+edge.dataset.edge);return}
  if(card){
    e.preventDefault()
    const id=card.dataset.id
    if(e.shiftKey||e.metaKey||e.ctrlKey)this.select(id,true)
    else if(!this.pick.has(id)||this.pick.size===1)this.select(id)
    if(!this.pick.has(id))return
    const origins=new Map([...this.pick].map(x=>[x,{x:this.node(x).x,y:this.node(x).y}]))
    this.pos={mode:'node',coords:new Map(origins),origins,x:e.clientX,y:e.clientY}
  }else{
    if(!e.shiftKey)this.select(null)
    this.pos={mode:'pan',x:e.clientX,y:e.clientY,origin:{...this.offset}};this.board.classList.add('grabbing')
  }
 }
 move(e){
  if(this.cable){this.cable.point=this.point(e);this.draw();return}
  const p=this.pos;if(!p)return
  if(p.mode==='mini'){this.seekMap(e);return}
  const dx=e.clientX-p.x,dy=e.clientY-p.y
  if(Math.abs(dx)+Math.abs(dy)<3&&!p.moved)return
  p.moved=true
  if(p.mode==='pan'){this.fitMode=false;this.offset={x:p.origin.x+dx,y:p.origin.y+dy};this.paint();return}
  for(const [id,n] of p.origins){
    const a={x:Math.round(n.x+dx/this.k),y:Math.round(n.y+dy/this.k)}
    p.coords.set(id,a)
    const el=q('[data-id="'+id+'"]',this.nodes)
    if(el){el.style.left=a.x+'px';el.style.top=a.y+'px'}
  }
  this.draw()
 }
 up(e){
  if(this.cable){
    if(Math.hypot(e.clientX-this.cable.x,e.clientY-this.cable.y)<5)return
    const under=document.elementFromPoint(e.clientX,e.clientY),port=under?.closest('.port')
    if(port)this.finishCable(port)
    else if(under?.closest('#canvas')&&!under.closest('.node,.corner,#overview,#running'))this.extend(e)
    else this.stopCable()
    return
  }
  const p=this.pos
  this.pos=null;this.board.classList.remove('grabbing')
  if(!p||!p.moved||p.mode!=='node')return
  this.fitMode=false
  this.ctx.change(g=>g.nodes.forEach(n=>{if(p.coords.has(n.id))Object.assign(n,p.coords.get(n.id))}),{positions:true})
 }
 finishCable(port){
  const c=this.cable,other=port.closest('.node').dataset.id
  this.stopCable()
  if(other===c.id)return
  if(c.kind!==port.dataset.type||c.side===port.dataset.side){toast('只能连接同类数据的输入端和输出端。',true);return}
  const link=c.side==='output'?{from:c.id,to:other,port:port.dataset.port}:{from:other,to:c.id,port:c.port}
  this.ctx.change(g=>{g.edges=g.edges.filter(e=>!(e.to===link.to&&e.port===link.port));g.edges.push(link)})
 }
 extend(e){
  const c=this.cable,p=this.point(e),rows=[]
  this.stopCable()
  const right=c.side==='output'
  for(const t of Object.values(this.spec)){
   if(right){
    const ins=t.inputs.filter(i=>i.type===c.kind)
    for(const i of ins)rows.push([t.icon,t.name+(ins.length>1?' · '+i.label:''),()=>{
      const y=p.y-py(t.inputs.indexOf(i),t.inputs.length)
      this.add(t.key,{x:p.x,y},{},{from:c.id,port:i.id})
    }])
   }else if(t.output===c.kind){
    rows.push([t.icon,t.name,()=>this.add(t.key,{x:p.x-W,y:p.y-91},{},{to:c.id,port:c.port})])
   }
  }
  if(rows.length)menu(e,rows)
 }
 inputMenu(e,p){
  const i=this.g.edges.findIndex(a=>a.to===p.closest('.node').dataset.id&&a.port===p.dataset.port)
  if(i>=0)this.edgeMenu(e,i)
 }
 edgeMenu(e,i){
  this.edge=i;this.mark()
  const edge=this.g.edges[i],type=this.spec[this.node(edge.from).type].output
  const actions=Object.values(this.spec).filter(t=>t.output===type&&t.inputs.some(p=>p.type===type)&&t.inputs.filter(p=>!p.optional).length===1)
  const modules=this.ctx.blocks(type).map(t=>['Layers','模块 · '+t.name,()=>this.ctx.block(t.id,null,i)])
  menu(e,[...actions.map(t=>[t.icon,'插入'+t.name,()=>this.insert(i,t.key)]),...(modules.length?[null,...modules]:[]),...(actions.length?[null]:[]),['Unlink','断开连接',()=>this.removeEdge(i)]])
 }
 nodeMenu(e,id){
  const n=this.node(id),info=this.spec[n.type],bypass=info.inputs[0]?.type===info.output&&info.inputs.filter(p=>!p.optional).length===1
  this.select(id)
  menu(e,[['Play','运行到此处',()=>this.ctx.run('plan',id)],['Pencil','重命名节点',()=>this.ctx.renameNode(id)],['Bookmark','存为模块',()=>this.ctx.saveBlock()],
    ['Copy','复制节点',()=>this.duplicate()],...(bypass?[[n.bypass?'Eye':'EyeOff',n.bypass?'恢复节点':'旁路此节点',()=>this.ctx.change(g=>{g.nodes.find(v=>v.id===id).bypass=!n.bypass})]]:[]),
    null,['Trash2','移除节点',()=>this.remove()]])
 }
 choices(e){
  const p=this.point(e)
  menu(e,Object.values(this.spec).map(t=>[t.icon,t.name,()=>this.add(t.key,p)]))
 }
 add(kind,p,config={},link=null){
  if(!this.spec[kind]||this.ctx.busy())return
  if(p)this.fitMode=false
  const sz=this.viewport(),c=this.local({x:sz.w/2,y:sz.h/2})
  if(!p){
   const n=this.node([...this.pick].at(-1))
   p=n?{x:n.x+W+70,y:n.y}:{x:c.x-W/2,y:c.y-H/2}
   while(this.g.nodes.some(v=>Math.abs(v.x-p.x)<W+8&&Math.abs(v.y-p.y)<H+14))p.y+=H+32
  }
  const id=newid()
  const node={id,type:kind,x:Math.round(p.x),y:Math.round(p.y),config:{...clone(this.spec[kind].defaults),...config}}
  if(this.ctx.change(g=>{
    g.nodes.push(node)
    if(link){
      const edge={from:link.from||id,to:link.to||id,port:link.port}
      g.edges=g.edges.filter(e=>e.to!==edge.to||e.port!==edge.port)
      g.edges.push(edge)
    }
  })){this.select(id);this.zoomTo(id);return id}
 }
 insert(index,kind,overrides={}){
  const e=this.g.edges[index],src=this.node(e.from),dest=this.node(e.to),info=this.spec[kind],id=newid()
  const x=src.x+W+60,y=(src.y+dest.y)/2
  this.edge=-1
  const ok=this.ctx.change(g=>{
    const shift=Math.max(0,x+W+60-dest.x)
    if(dest.x>src.x&&shift)g.nodes.forEach(n=>{if(n.x>=dest.x)n.x+=shift})
    g.nodes.push({id,type:kind,x,y,config:{...clone(info.defaults),...overrides}})
    g.edges.splice(index,1,{from:src.id,to:id,port:info.inputs[0].id},{from:id,to:dest.id,port:e.port})
  })
  if(ok){this.select(id);this.fit();return id}
 }
 removeEdge(i){this.edge=-1;this.ctx.change(g=>g.edges.splice(i,1))}
 remove(){
  if(this.ctx.busy())return
  if(this.edge>=0){this.removeEdge(this.edge);return}
  if(!this.pick.size)return
  const ids=new Set(this.pick)
  this.pick.clear()
  this.ctx.change(g=>{g.nodes=g.nodes.filter(n=>!ids.has(n.id));g.edges=g.edges.filter(e=>!ids.has(e.from)&&!ids.has(e.to))})
  this.select(null)
 }
 duplicate(){
  if(!this.pick.size||this.ctx.busy())return
  const ids=new Map([...this.pick].map(id=>[id,newid()]))
  const ok=this.ctx.change(g=>{
   g.nodes.push(...g.nodes.filter(n=>ids.has(n.id)).map(n=>({...clone(n),id:ids.get(n.id),x:n.x+30,y:n.y+H+30})))
   g.edges.push(...g.edges.filter(e=>ids.has(e.from)&&ids.has(e.to)).map(e=>({from:ids.get(e.from),to:ids.get(e.to),port:e.port})))
  })
  if(ok){this.pick=new Set(ids.values());this.mark();this.ctx.select([...this.pick].at(-1));this.zoomTo([...this.pick][0])}
 }
 layout(){
  if(this.ctx.busy()||!this.g.nodes.length)return
  this.ctx.change(g=>{
    const depth=new Map()
    const place=id=>{
      if(depth.has(id))return depth.get(id)
      const outs=g.edges.filter(e=>e.from===id)
      const d=outs.length?1+Math.max(...outs.map(a=>place(a.to))):0
      depth.set(id,d);return d
    }
    g.nodes.forEach(n=>place(n.id))
    const last=Math.max(...depth.values())
    const cols=Array.from({length:last+1},()=>[])
    g.nodes.forEach(n=>cols[last-depth.get(n.id)].push(n))
    const high=Math.max(...cols.map(c=>c.length))
    cols.forEach((col,j)=>col.sort((a,b)=>a.y-b.y).forEach((n,i)=>{n.x=288*j;n.y=(i+(high-col.length)/2)*231}))
  },{positions:true})
  this.fit()
 }
}
