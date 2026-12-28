import {web,$,q,all,esc,icon,clone,api,toast,dialog,tip,tidy,thumb,film,format,bytes} from './ui.js'
const btn=(id,label,symbol,cls='btn')=>'<button id="'+id+'" class="'+cls+'">'+(symbol?icon(symbol,16):'')+esc(label)+'</button>'
const err=e=>toast(e.message||String(e),true)
const two=n=>String(n+1).padStart(2,'0')
const still=(pid,name,cls='')=>'<img class="'+cls+'" loading="lazy" src="'+thumb(pid,name)+'" alt="">'
const safeUrl=u=>{try{const a=new URL(u);return a.protocol==='https:'&&['creativecommons.org','commons.wikimedia.org'].includes(a.hostname)?esc(a.href):''}catch{return ''}}
const link=(target,text)=>safeUrl(target)?'<a target="_blank" rel="noopener noreferrer" href="'+safeUrl(target)+'">'+esc(text)+icon('ExternalLink',12)+'</a>':esc(text)
const opening=(a,id,port)=>a.doc.graph.edges.find(e=>e.to===id&&e.port===port)?.from
const cuts=(a,id,kind)=>a.doc.graph.edges.filter(e=>e.from===id&&a.g.node(e.to)?.type===kind).map(e=>a.g.node(e.to))
const safeJson=(s,d)=>{try{return JSON.parse(s)||d}catch{return d}}
const fixed=s=>Math.round(s*1e6)/1e6
const full=[0,0,1,1]
const clamp=(a,lo=0,hi=1)=>Math.min(hi,Math.max(lo,a))
const choices=(map,val)=>Object.entries(map).map(([key,text])=>'<option value="'+esc(key)+'" '+(key===val?'selected':'')+'>'+esc(text)+'</option>').join('')
export class StudioFX{
 constructor(app){this.a=app}
 imageField(n){
  const imgs=this.a.doc.assets.filter(m=>m.kind==='image'&&!m.missing)
  return '<div class="field"><label>精修图或背景图<select id="patchAsset">'+choices({'':'不使用图片',...Object.fromEntries(imgs.map(m=>[m.id,m.name]))},n.config.image)+'</select></label></div>'+btn('addPatch','添加本机图片','ImagePlus','bare full')
 }
 linkLocal(n){
  const a=this.a,id=opening(a,n.id,'clips')
  if(id){a.focus(id);return}
  const m=a.g.add('media',{x:n.x-278,y:n.y+254},{},{to:n.id,port:'clips'})
  if(m){a.g.fit();a.focus(m);toast('已接入本机备选，选择你想参与比对的素材。')}
 }
 result(res){
  const refs=res.references||res.rows.map(r=>r.ref)
  return btn('seeMatches',res.rows?'逐镜选择相似素材':'查看分镜与搜索词','ListVideo','btn full')+
   refs.slice(0,40).map((r,i)=>'<div class="fxMini">'+still(this.a.doc.id,r.thumb)+'<span><b>'+two(i)+'　'+esc(r.label||'待填检索词')+'</b><small>'+tidy(r.sec)+' 秒 · '+(res.rows?res.rows[i].candidates.length+' 个候选':esc(r.query))+'</small></span></div>').join('')
 }
 guideFrom(n){
  const a=this.a,id=opening(a,n.id,'guide')
  if(!id){toast('请先接入参考视频拆镜节点。',true);return}
  if(a.results[id])this.guide(id,n.id)
  else a.run('plan',id,()=>this.guide(id,n.id))
 }
 guide(id,seekId){
  const a=this.a,r=a.results[id],refs=r.references
  let seek=seekId?a.g.node(seekId):cuts(a,id,'seek')[0]
  const terms=seek?.config.queries.split('\n')||[]
  const d=dialog('参考分镜 · '+refs.length+' 镜',
   '<div class="fxInfo">'+icon('ScanLine',22)+'<div><b>'+r.shape+'　'+tidy(r.seconds)+' 秒　'+tidy(r.fps)+' fps</b><p>场景词由本机模型推测，点词可替换。联网时只发送以下检索词，不发送原片和截图。</p></div></div>'+
   '<div class="guideRows">'+refs.map((f,i)=>'<div class="guideRow"><span>'+two(i)+'</span>'+still(a.doc.id,f.thumb)+
    '<div><b>'+esc(f.label||'填写场景词')+'</b><p>'+format(f.start)+' — '+format(f.end)+'　'+tidy(f.sec)+' 秒</p></div>'+
    '<div><input class="queryEdit" aria-label="第 '+(i+1)+' 镜检索词" value="'+esc(terms[i]||f.query)+'" maxlength="72" placeholder="通用检索词，如 river bridge">'+
    '<div class="fxHints">'+[f.query,...f.alternatives||[]].filter(Boolean).map(s=>'<button type="button" data-hint="'+esc(s)+'">'+esc(s)+'</button>').join('')+'</div></div></div>').join('')+'</div>',
   btn('refCuts','调整切点','Scissors','bare')+'<span class="grow"></span>'+btn('keepTerms','保存检索词')+btn('findStock','查找相似素材','Search','btn primary'),'wide fxView')
  all('[data-hint]',d).forEach(el=>el.onclick=()=>q('input',el.closest('.guideRow')).value=el.dataset.hint)
  $('refCuts').onclick=()=>{d.close();a.focus(id);q('[data-key="cuts"]')?.focus()}
  const apply=run=>{
   const terms=all('.queryEdit',d).map((el,i)=>el.value.trim()===refs[i].query?'':el.value.trim())
   if(!seek){const ref=a.g.node(id),sid=a.g.add('seek',{x:ref.x+278,y:ref.y},{},{from:id,port:'guide'});seek=a.g.node(sid)}
   if(!seek)return
   if(a.config(seek.id,{queries:terms.join('\n').trimEnd()})){
    d.close()
    if(run)a.run('plan',seek.id)
    else a.focus(seek.id)
   }
  }
  $('keepTerms').onclick=()=>apply(false);$('findStock').onclick=()=>apply(true)
 }
 fromConform(n){
  const a=this.a,id=opening(a,n.id,'matches')
  if(!id){toast('请先接入相似素材搜索节点。',true);return}
  if(a.results[id])this.compare(id,n.id)
  else a.run('plan',id,()=>this.compare(id,n.id))
 }
 compare(id,to){
  const a=this.a,r=a.results[id],seek=a.g.node(id)
  let use=to?a.g.node(to):cuts(a,id,'conform')[0]
  const selected=new Map((use?.config.picks||[]).map(p=>[p.ref,p.key]))
  const markup=(row,i)=>{
   const f=row.ref,items=row.candidates
   return '<section class="matchRow" data-row="'+i+'"><div class="matchRef"><b>'+two(i)+'　参考 · '+tidy(f.sec)+' 秒</b>'+still(a.doc.id,f.thumb)+
    '<strong>'+esc(f.label||'无标签')+'</strong><input value="'+esc(row.query)+'" class="matchTerm" maxlength="72" aria-label="第 '+(i+1)+' 镜检索词">'+
    '<button class="link" data-auto="'+i+'">自动选用</button></div>'+
    '<div class="stockRail">'+(items.length?items.map(c=>{
      const t=r.options[c.key]
      const fmt=t.formats?.slice().sort((x,y)=>Math.abs(x.height-(use?.config.resolution||480))-Math.abs(y.height-(use?.config.resolution||480)))[0]
      return '<article class="stockItem"><button class="stockPick" data-key="'+esc(t.key)+'" aria-pressed="false"><div>'+still(a.doc.id,t.thumb)+'<small>'+esc(t.source)+' · '+(t.kind==='image'?'照片':tidy(t.duration)+'s')+'</small><em>'+icon('Check',15)+'</em></div><b title="'+esc(t.title)+'">'+esc(t.title)+'</b><span>匹配分 '+c.rank.toFixed(2)+(fmt?'　约 '+bytes(fmt.bytes):'')+'</span></button>'+
      (t.page?'<div class="stockLinks">'+link(t.page,'来源')+' '+link(t.licenseUrl,t.license)+'</div><small title="'+esc(t.author)+'">'+esc(t.author)+'</small>':'<small>'+t.w+' × '+t.h+'</small>')+'</article>'
    }).join(''):'<div class="stockEmpty">'+icon('Search',22)+'<b>'+esc(row.issue||'还没有合适的画面')+'</b><span>换一个检索词，或接入本机备选。</span></div>')+'</div></section>'
  }
  const d=dialog('逐镜对照 · '+r.summary,
    '<div class="fxInfo">'+icon('GalleryHorizontalEnd',21)+'<div><b>点击候选即可锁定这一镜，其他镜头自动选择</b><p>初筛按缩略图匹配，采用后可在长素材内比较多个取段。匹配分只用于排序。点击来源可核对署名与许可。</p></div></div>'+
    '<div class="matchList">'+r.rows.map(markup).join('')+'</div>',
    btn('localMore','本机备选','Images','bare')+btn('searchAgain','按改词重搜','Search','bare')+'<span id="pickCount"></span><span class="grow"></span>'+btn('saveMatch','保存选择')+btn('useMatch','采用并看分镜','PanelsTopLeft','btn primary'),'wide fxView')
  const mark=()=>{
   let count=0
   all('.matchRow',d).forEach((el,i)=>{
    const key=selected.get(r.rows[i].ref.fingerprint)
    let match=false
    all('.stockPick',el).forEach(b=>{const hit=b.dataset.key===key;b.setAttribute('aria-pressed',String(hit));if(hit)match=true})
    q('[data-auto]',el).classList.toggle('active',!match)
    if(match)count++
   })
   $('pickCount').textContent='已指定 '+count+' 镜'
  }
  all('.stockPick',d).forEach(b=>b.onclick=()=>{
   const row=r.rows[+b.closest('.matchRow').dataset.row],key=row.ref.fingerprint
   if(selected.get(key)===b.dataset.key)selected.delete(key)
   else selected.set(key,b.dataset.key)
   mark()
  })
  all('[data-auto]',d).forEach(b=>b.onclick=()=>{selected.delete(r.rows[+b.dataset.auto].ref.fingerprint);mark()})
  function edited(){return all('.matchTerm',d).map((el,i)=>el.value.trim()!==r.rows[i].query)}
  const save=(skip=[])=>{
   if(!use){const dest=a.g.add('conform',{x:seek.x+278,y:seek.y},{},{from:id,port:'matches'});use=a.g.node(dest)}
   if(!use)return false
   const picks=[]
   for(const [i,row] of r.rows.entries()){
    const ref=row.ref.fingerprint,key=selected.get(ref)
    if(!skip[i]&&key&&row.candidates.some(c=>c.key===key))picks.push({ref,key})
   }
   return a.config(use.id,{picks})
  }
  $('localMore').onclick=()=>{save();d.close();this.linkLocal(seek)}
  $('searchAgain').onclick=()=>{
   const flags=edited()
   if(!save(flags))return
   const terms=all('.matchTerm',d).map((el,i)=>el.value.trim()===r.rows[i].ref.query?'':el.value.trim())
   if(a.config(id,{queries:terms.join('\n').trimEnd()})){d.close();a.run('plan',id,()=>this.compare(id,use.id))}
  }
  const commit=run=>{
   if(edited().some(Boolean)){toast('你改了检索词，请先点击「按改词重搜」。',true);return}
   if(!save())return
   d.close()
   if(run)a.run('plan',use.id,()=>a.review.story(use.id))
   else a.focus(use.id)
  }
  $('saveMatch').onclick=()=>commit(false);$('useMatch').onclick=()=>commit(true)
  mark()
 }
 relocate(n){
  const a=this.a,parent=opening(a,n.id,'plan')
  if(!parent){toast('请先接入时间线。',true);return}
  a.run('preview',parent,async result=>{
   const r=await api('record?pid='+a.doc.id+'&version='+result.version)
   this.moment(r,n.config.at,n.config.instruction,n)
  })
 }
 insert(r,cfg,existing){
  const a=this.a,target=a.g.node(r.target)
  if(existing){
   if(a.config(existing.id,cfg)){a.focus(existing.id);return existing.id}
   return
  }
  if(target?.type==='out'){
   const i=a.doc.graph.edges.findIndex(e=>e.to===target.id&&e.port==='plan')
   if(i>=0)return a.g.insert(i,'repair',cfg)
  }else if(target){
   const edges=a.doc.graph.edges.filter(e=>e.from===target.id)
   if(edges.length===1)return a.g.insert(a.doc.graph.edges.indexOf(edges[0]),'repair',cfg)
   if(!edges.length)return a.g.add('repair',{x:target.x+278,y:target.y},cfg,{from:target.id,port:'plan'})
  }
  toast('这里有多条输出分支，请在目标导出节点生成预览后再精修。',true)
 }
 moment(r,time,brief='',existing=null){
  const a=this.a,pid=a.doc.id,fps=r.summary.fps||25,total=Math.round(fps*r.seconds),version=r.version
  let frame=clamp(Math.floor((time||0)*fps+.001),0,total-1)
  const cfg=clone(existing?.config||a.spec.repair.defaults)
  let box=safeJson(cfg.box,full),strokes=safeJson(cfg.mask,[]),drawing=null,tool='box',view='video',look=null,stamp=0
  let userBox=!!cfg.box,autosize=false
  const file=url=>film(pid,r.tag,url)
  const dims=r.width+' × '+r.height+'　'+fps+' fps'
  const images=a.doc.assets.filter(m=>m.kind==='image'&&!m.missing)
  const d=dialog('精修这一刻 · '+version,
   '<div class="patchLayout"><main class="workframe"><div class="line patchTools">'+btn('boxTool','框选','SquareDashed','bare active')+btn('brushTool','涂抹','Pencil','bare')+
   '<input type="range" min="1" max="20" value="5" id="brushSize" aria-label="画笔直径" hidden>'+btn('undoPaint','撤一笔','Undo2','bare')+btn('allArea','整帧','ScanLine','bare')+
   '<span class="grow"></span><small>'+dims+'</small></div>'+
   '<div class="frameStage"><div id="paintSpace" style="aspect-ratio:'+r.width+'/'+r.height+';--ratio:'+(r.width/r.height)+'"><video muted playsinline preload="auto" id="patchVideo" src="'+file(r.file)+'"></video><img alt="" hidden id="compareFrame">'+
   '<canvas id="mask" aria-label="在此画面框选或涂抹作用区域" width="'+r.width+'" height="'+r.height+'"></canvas></div></div>'+
   '<div class="patchScrub"><input id="playhead" type="range" min="0" max="'+(total-1)+'" value="'+frame+'" aria-label="定位帧">'+
   '<div class="line">'+btn('stepBack','上一帧','ChevronLeft','bare')+'<b id="frameAt"></b>'+btn('stepNext','下一帧','ChevronRight','bare')+
   '<span class="grow"></span>'+btn('showOriginal','原帧',null,'bare')+btn('showFixed','精修后',null,'bare')+'</div></div>'+
   '<p id="frameResult" role="status">拖动框选或涂抹。定位时显示审片画面，对比时使用未叠字幕的底片。</p></main>'+
   '<aside class="patchParams"><label class="field">你想改哪里<textarea rows="3" id="prompt" placeholder="如 去掉框里的路人、让眼睛更清晰、把背景换成浅蓝色">'+esc(brief)+'</textarea></label>'+
   '<label class="field">处理方式<select id="patchMode">'+choices(a.spec.repair.fields[0].options,cfg.action)+'</select></label>'+
   '<div class="line durationTabs">'+btn('oneFrame','只改一帧',null,'bare')+btn('durationMode','一小段',null,'bare')+'</div>'+
   '<div id="patchSpan"><label class="field">持续秒数<input id="duration" type="number" min="0.001" max="3600" step="0.001" value="'+(cfg.duration||.5)+'"></label>'+
   '<label class="follow"><input type="checkbox" id="trackPatch" '+(cfg.track?'checked':'')+'>跟随选框运动</label></div>'+
   '<label class="field">强度 <output id="powerValue">'+Math.round(cfg.power*100)+'%</output><input type="range" id="power" min="1" max="100" value="'+Math.round(cfg.power*100)+'"></label>'+
   '<label class="field">边缘羽化 <output id="softValue">'+Math.round(cfg.soft*100)+'%</output><input type="range" id="soft" min="0" max="45" value="'+Math.round(cfg.soft*100)+'"></label>'+
   '<div id="imageParams"><label class="field">精修图或背景<select id="insertImage">'+choices({'':'使用纯色或不叠图',...Object.fromEntries(images.map(m=>[m.id,m.name]))},cfg.image)+'</select></label>'+
   '<label class="field" id="backColor">纯色背景<input type="color" id="flatColor" value="'+esc(cfg.color)+'"></label></div>'+
   '<p class="small" id="operationHint"></p>'+btn('quickLook','查看选区效果','WandSparkles','btn full')+
   '<details id="reqPanel"><summary>交给 AI 进一步修改</summary><p class="small">保存原帧、选区和描述到本机。可以在对话里让我继续处理。把返回的整帧放回精修单，或在节点里选图回填。</p>'+
   btn('saveRequest','保存本机精修单','FileDown','bare')+'<div id="requests"></div></details></aside></div>',
   btn('returnPreview','回到预览','ChevronLeft','bare')+'<span class="grow"></span>'+btn('applyPatch','保存为节点','Check')+btn('applyAndWatch','应用并预览','Play','btn primary'),'wide fxView patchView')
  const v=$('patchVideo'),surface=$('mask'),ctx=surface.getContext('2d'),w=surface.width,h=surface.height
  const draw=()=>{
   ctx.clearRect(0,0,w,h)
   if(view!=='video')return
   const px=Math.max(2,w/410)
   if(userBox){
    const [x,y,rw,rh]=[box[0]*w,box[1]*h,box[2]*w,box[3]*h]
    ctx.fillStyle='rgba(4,16,24,.38)';ctx.fillRect(0,0,w,h);ctx.clearRect(x,y,rw,rh)
    ctx.strokeStyle='#82ffdb';ctx.lineWidth=px;ctx.strokeRect(x,y,rw,rh)
    ctx.fillStyle='#ecfff9'
    for(const xx of [x,x+rw])for(const yy of [y,y+rh])ctx.fillRect(xx-2*px,yy-2*px,px*4,px*4)
   }
   ctx.lineCap=ctx.lineJoin='round';ctx.strokeStyle='rgba(59,250,192,.52)'
   for(const s of strokes){
    ctx.beginPath();ctx.lineWidth=Math.max(1,s.size*Math.min(w,h))
    ctx.moveTo(s.pts[0][0]*w,s.pts[0][1]*h)
    for(const [x,y] of s.pts)ctx.lineTo(x*w+.01,y*h+.01)
    ctx.stroke()
   }
  }
  const say=(msg,bad=false)=>{const el=$('frameResult');if(el){el.classList.toggle('bad',bad);el.textContent=msg}}
  const show=mode=>{
   view=mode
   $('compareFrame').hidden=mode==='video'
   if(look&&mode!=='video')$('compareFrame').src=look[mode]
   $('showOriginal').disabled=$('showFixed').disabled=!look
   $('showOriginal').classList.toggle('active',mode==='before');$('showFixed').classList.toggle('active',mode==='after')
   draw()
  }
  const invalidate=()=>{stamp++;look=null;show('video')}
  const jump=to=>{
   frame=clamp(to,0,total-1);$('playhead').value=frame
   $('frameAt').textContent=format(frame/fps)+' · 第 '+(frame+1)+' 帧'
   $('stepBack').disabled=frame===0;$('stepNext').disabled=frame===total-1
   if(v.readyState>=1){v.pause();v.currentTime=(frame+.18)/fps}
   invalidate()
   say('画面 '+(frame+1)+' / '+total+'　'+(userBox?'保留当前选区':'可直接拖动框选'))
  }
  v.onloadedmetadata=()=>jump(frame)
  $('playhead').oninput=e=>jump(+e.target.value)
  $('stepBack').onclick=()=>jump(frame-1);$('stepNext').onclick=()=>jump(frame+1)
  function switchTool(mode){
   tool=mode;$('boxTool').classList.toggle('active',tool==='box');$('brushTool').classList.toggle('active',tool==='brush')
   $('brushSize').hidden=mode!=='brush'
   show('video')
  }
  $('boxTool').onclick=()=>switchTool('box')
  $('brushTool').onclick=()=>switchTool('brush')
  $('allArea').onclick=()=>{box=full;userBox=false;strokes=[];invalidate();say('已选择整帧。局部消除需先画出作用区。')}
  $('undoPaint').onclick=()=>{if(strokes.length)strokes.pop();else{box=full;userBox=false}invalidate()}
  function point(e){
   const b=surface.getBoundingClientRect()
   return [fixed(clamp((e.clientX-b.left)/b.width)),fixed(clamp((e.clientY-b.top)/b.height))]
  }
  surface.onpointerdown=e=>{
   if(e.button!==0||drawing)return
   if(view!=='video'){show('video');return}
   surface.setPointerCapture(e.pointerId)
   drawing=point(e)
   if(tool==='brush'){
    if(strokes.length>=120){drawing=null;say('已到笔画上限，请先撤销部分笔画。',true);return}
    strokes.push({size:+$('brushSize').value/100,pts:[drawing]})
   }else{strokes=[];box=[...drawing,0,0];userBox=true}
   invalidate()
  }
  surface.onpointermove=e=>{
   if(!drawing)return
   const [x,y]=point(e)
   if(tool==='box')box=[Math.min(x,drawing[0]),Math.min(y,drawing[1]),fixed(Math.abs(x-drawing[0])),fixed(Math.abs(y-drawing[1]))]
   else{
    const pts=strokes.at(-1).pts,prev=pts.at(-1)
    if(Math.hypot(x-prev[0],y-prev[1])>.003&&strokes.reduce((n,s)=>n+s.pts.length,0)<1600)pts.push([x,y])
   }
   draw()
  }
  surface.onpointerup=surface.onpointercancel=()=>{
   if(!drawing)return
   drawing=null
   if(tool==='box'&&(box[2]*w<3||box[3]*h<3)){box=full;userBox=false}
   draw();say(strokes.length?'已涂抹 '+strokes.length+' 笔，作用范围受选框限制。':userBox?'已框选 '+Math.round(box[2]*w)+' × '+Math.round(box[3]*h)+' 像素':'已选择整帧')
  }
  const changeDuration=range=>{
   autosize=range;$('oneFrame').classList.toggle('active',!range);$('durationMode').classList.toggle('active',range)
   $('patchSpan').hidden=!range;invalidate()
  }
  $('oneFrame').onclick=()=>changeDuration(false);$('durationMode').onclick=()=>changeDuration(true)
  function update(){
   const action=$('patchMode').value
   $('powerValue').textContent=$('power').value+'%';$('softValue').textContent=$('soft').value+'%'
   $('imageParams').hidden=!['background','replace'].includes(action)
   $('backColor').hidden=action!=='background'||!!$('insertImage').value
   $('operationHint').textContent=web?({auto:'支持提亮、压暗、冷暖、锐化或模糊。AI 补全请用桌面版。',detail:'网页使用锐化滤镜。AI 细节增强在桌面版运行。',replace:'选择整帧尺寸的精修图。仅覆盖选区。'}[action]||'按当前选区应用画面调整。'):({auto:'按关键词选择增强、消除、调光等处理。复杂改图可保存精修单。',erase:'框住目标或只涂抹要移除的地方。连续补全可能有闪烁。',background:'自动识别主体。可改成纯色或选择项目素材库里的背景图片。',replace:'请选择与画面同构图的整帧精修图，多帧回填时选区会保持静止。',detail:'用本机超分辨率模型增强细节，输出尺寸保持不变。'})[action]||'只在所选区域和时间内生效。'
   invalidate()
  }
  all('.patchParams input,.patchParams textarea,.patchParams select',d).forEach(el=>el.oninput=update)
  function options(){
   if(autosize&&!(+$('duration').value>0&&+$('duration').value<=3600))throw Error('请填写有效时长。')
   return {...cfg,box:userBox?JSON.stringify(box):'',mask:strokes.length?JSON.stringify(strokes):'',instruction:$('prompt').value.trim(),action:$('patchMode').value,at:fixed(frame/fps),
    duration:autosize?+$('duration').value:0,power:+$('power').value/100,soft:+$('soft').value/100,track:autosize&&$('trackPatch').checked,
    image:['background','replace'].includes($('patchMode').value)?$('insertImage').value:'',color:$('flatColor').value,bind:r.summary.alignment||''}
  }
  if(web)web.patchInfo()
  const post=task=>api('moment',{pid,version,task,frame,config:options()})
  const check=async()=>{
   const token=stamp,b=$('quickLook')
   try{
    b.disabled=true;say('正在本机计算选区效果…')
    const result=await post('look')
    if(token!==stamp||$('mask')!==surface)return false
    look=result;show('after')
    say('第 '+(result.first+1)+' 帧'+(result.stop>result.first+1?'至第 '+result.stop+' 帧':'')+' · '+(result.pixels?result.pixels.toLocaleString()+' 个像素已修改':'没有检测到像素变化')+'　'+result.notes.join(' '))
    return true
   }catch(e){if($('mask')===surface)say(e.message,true);return false}
   finally{b.disabled=false}
  }
  const apply=async run=>{
   if(!look&&!(await check()))return
   if($('mask')!==surface)return
   const config=options(),id=this.insert(r,config,existing)
   if(!id)return
   d.close()
   const target=a.g.node(r.target)?.type==='out'?r.target:id
   if(run)a.run('preview',target,result=>a.review.open(result.version,frame/fps))
   else toast('已保存精修节点。可旁路、拖动或撤销。')
  }
  $('quickLook').onclick=check
  $('showOriginal').onclick=()=>show('before');$('showFixed').onclick=()=>show('after')
  $('applyPatch').onclick=()=>apply(false);$('applyAndWatch').onclick=()=>apply(true)
  $('returnPreview').onclick=()=>a.review.open(version,frame/fps)
  const list=()=>{
   $('requests').innerHTML=(r.requests||[]).map((o,i)=>'<div class="line"><button class="link" data-req="'+i+'">打开精修单 '+(i+1)+'</button><button class="link" data-fill="'+i+'">回填图片</button></div>').join('')
   all('[data-req]',d).forEach(el=>el.onclick=()=>api('folder',{pid,version,request:r.requests[+el.dataset.req].name}).catch(err))
   all('[data-fill]',d).forEach(el=>el.onclick=()=>{
    d.close()
    a.submit('fill',{version,request:r.requests[+el.dataset.fill].name},result=>{
     const id=this.insert(r,result.config,existing)
     if(id){a.focus(id);toast('图片已按精修单的位置和选区回填，预览可检查结果。')}
    })
   })
  }
  $('saveRequest').onclick=async()=>{
   const b=$('saveRequest')
   try{
    b.disabled=true
    const o=await post('request')
    if($('mask')!==surface)return
    r.requests.push(o);list();say('精修单已保存。告诉我“处理这个项目的精修单 '+o.name+'”即可继续。')
   }catch(e){say(e.message,true)}finally{b.disabled=false}
  }
  changeDuration(cfg.duration>0);jump(frame);update();list()
 }
 offer(r){
  const a=this.a
  const d=dialog('在剪映里继续剪',
   '<div class="fxInfo">'+icon('Scissors',22)+'<div><b>'+esc(r.version)+' · '+r.width+' × '+r.height+' · '+r.shots+' 镜</b><p>会从本版重新生成无字幕分镜、独立音轨、字幕文件和剪辑时间线，保留已有成片。</p></div></div>'+
   (r.mode==='preview'?tip('当前是预览分辨率。正式精修建议先导出高清版，再从该版本生成精修包。','warn'):'')+
   '<p>画面保留变速、构图、调色与局部精修，转场从中点拆分。文字可以在剪映里继续调。全程在本机完成。</p>',
   btn('backToFilm','返回预览','ChevronLeft','bare')+'<span class="grow"></span>'+btn('buildPackage','生成精修包','Scissors','btn primary'),'fxView packageBox')
  $('backToFilm').onclick=()=>a.review.open(r.version)
  $('buildPackage').onclick=()=>{d.close();a.submit('handoff',{version:r.version},v=>this.package(r.version,v.handoff,r))}
 }
 async package(version,pkg,r=null){
  const a=this.a,pid=a.doc.id,editor=a.boot.jy||{}
  if(!r)r=await api('record?pid='+pid+'&version='+version)
  const d=dialog('接续编辑 · '+version,
   '<div class="fxInfo">'+icon('CheckCircle2',26)+'<div><b>'+esc(pkg.width+' × '+pkg.height)+'　'+pkg.frames+' 帧</b><p>'+esc(pkg.message)+'</p></div></div>'+
   '<div class="fxCounts">'+[pkg.clips+' 个分镜',pkg.audio+' 条音轨',pkg.text+' 条文字'].map(text=>'<b>'+text+'</b>').join('')+'</div>'+
   '<p class="folderPath">'+esc(pkg.path)+'</p>'+
   '<h3>自己在剪映里改</h3><p>新建副本会引用精修包中的文件，请保留目录。剪映若未识别草稿，可按编号导入分镜，将每条音轨放在零秒位置，再从文本面板导入 SRT。</p>'+
   '<div class="line fxButtons">'+(pkg.draft&&editor.drafts?btn('copyDraft','添加副本到剪映草稿箱','Plus','btn primary'):'')+
   (editor.installed?btn('launchEditor','打开剪映','ExternalLink'):'')+'</div><div role="status" id="editState"></div>'+
   '<h3>交给我继续精修</h3><p>先在审片页标记修改意见，然后把下面的话发回对话。我会按版本处理，保留已有成片和草稿。</p>'+
   '<textarea readonly class="assistText" id="assistText" rows="3">'+esc('请继续精修工作流项目「'+r.name+'」 '+pid+' 的 '+version+'，按最新审片标记和精修单处理，做成可接手的剪映新草稿。'+(r.notes?.length?'已有 '+r.notes.length+' 条标记。':'我的要求是 '))+'</textarea>'+
   '<div class="line fxButtons">'+btn('copyBrief','复制给我的说明','Clipboard','bare')+btn('updateNotes','同步最新标记到精修包','RotateCcw','bare')+'</div>',
   btn('packReview','回审片页','ChevronLeft','bare')+'<span class="grow"></span>'+btn('openPackage','打开精修包','FolderOpen','btn primary'),'fxView packageBox')
  $('packReview').onclick=()=>a.review.open(version)
  $('copyBrief').onclick=async()=>{const ta=$('assistText');ta.select();try{await navigator.clipboard.writeText(ta.value);$('copyBrief').textContent='已复制'}catch{$('copyBrief').textContent='已选中，按 Ctrl+C 复制'}}
  $('openPackage').onclick=()=>api('folder',{pid,version,package:true}).catch(err)
  $('updateNotes').onclick=()=>{d.close();a.submit('handoff',{version},x=>this.package(version,x.handoff))}
  if($('copyDraft'))$('copyDraft').onclick=async()=>{
   const b=$('copyDraft');b.disabled=true
   try{
    const result=await api('editor',{pid,version,action:'add'})
    if($('editState'))$('editState').textContent='已新建「'+result.name+'」。回到剪映首页查看，必要时重新打开剪映。'
    b.textContent='已添加副本'
   }catch(e){b.disabled=false;if($('editState'))$('editState').textContent=e.message}
  }
  if($('launchEditor'))$('launchEditor').onclick=()=>api('editor',{pid,version,action:'open'}).catch(err)
 }
}
