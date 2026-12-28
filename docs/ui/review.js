import {web,$,q,all,esc,icon,api,toast,clone,dialog,tip,download,format,tidy,thumb,film} from './ui.js'
import {trimViewer} from './viewer.js'
const line=(ic,text)=>icon(ic,16)+text
const errors=msgs=>[...new Set(msgs||[])].slice(0,6).map(m=>tip(m,'warn')).join('')
const tstamp=(s)=>format(s.at||0)
const glyph=(tag,desc,op)=>'<button class="ico" title="'+desc+'" data-op="'+op+'">'+icon(tag,16)+'</button>'

export class Review{
 constructor(app){this.a=app}
 story(id){
  const a=this.a,r=a.results[id]
  if(!r?.shots?.length)return toast('请先运行到需要查看的节点。',true)
  let start=0
  const grid=r.shots.map((s,i)=>{
    const at=s.at??(start-s.overlap)
    start=at+s.sec
    return '<article class="shot"><div class="still"><img loading="lazy" src="'+thumb(a.doc.id,s.thumb)+'" alt=""><small>'+String(i+1).padStart(2,'0')+'</small><span>'+tidy(s.sec)+' s</span></div><div><b title="'+esc(s.label)+'">'+esc(s.label)+'</b><p>'+format(at)+' · '+esc(s.src)+'</p><small title="'+esc(s.why)+'">'+esc(s.why)+'</small></div></article>'
  }).join('')
  const d=dialog('分镜 · '+a.name(a.g.node(id)),
    '<div class="storyInfo"><b>'+esc(r.summary)+'</b><span>'+esc(r.shape)+'　'+esc(r.method)+'</span></div>'+errors(r.warnings)+
    (r.cues?.length?'<div class="tags">'+r.cues.map(c=>'<span class="flag ok">'+esc(c)+'</span>').join(icon('ChevronRight',15))+'</div>':'')+
    '<div class="shotsGrid">'+grid+'</div><p class="small">缩略图表示选用的素材。调色、字幕、转场和声音请在运行预览中检查。</p>',
    '<button class="bare" id="saveShots">'+line('FileDown','下载分镜表')+'</button><span class="grow"></span><button class="btn" id="adjust">'+line('ListVideo','微调分镜')+'</button><button class="btn primary" id="seePreview">'+line('Play','运行预览')+'</button>','wide story')
  $('adjust').onclick=()=>{d.close();this.adjust(id)}
  $('seePreview').onclick=()=>{d.close();a.run('preview',id)}
  $('saveShots').onclick=()=>{
   const data=[['序号','镜头','素材编号','源入点秒','源出点秒','播放秒数','选用原因'],...r.shots.map((s,i)=>[i+1,s.label,s.src,s.start,s.end,s.sec,s.why])]
   const csv=data.map(row=>row.map(v=>'"'+String(v).replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')
   download(a.doc.name+'-分镜.csv','\ufeff'+csv,'text/csv;charset=utf-8')
  }
 }
 locate(id){
  const a=this.a,g=a.doc.graph
  let n=a.g.node(id),edge=null
  while(n){
   if(n.type==='edit'){
    const e=g.edges.find(e=>e.to===n.id&&e.port==='plan')
    if(!e)throw Error('请给分镜微调节点接入一条时间线。')
    return {node:n,source:e.from,edge:null}
   }
   if(['arrange','concat','conform'].includes(n.type))break
   const e=g.edges.find(e=>e.to===n.id&&e.port==='plan')
   if(!e)throw Error('请先连接好上游的分镜。')
   edge=e;n=a.g.node(e.from)
  }
  if(!n)throw Error('当前的分镜已变动。')
  if(!edge){
   const after=g.edges.filter(e=>e.from===n.id)
   if(after.length>1)throw Error('有多个后续分支。请从要修改的分支末端打开分镜微调。')
   edge=after[0]
   if(edge&&a.g.node(edge.to).type==='edit')return {node:a.g.node(edge.to),source:n.id,edge:null}
  }
  return {node:null,source:n.id,edge}
 }
 adjust(id,marker=null){
  let route
  try{route=this.locate(id)}catch(e){toast(e.message,true);return}
  if(this.a.results[route.source])this.editor(route,marker)
  else this.a.run('plan',route.source,()=>this.editor(route,marker))
 }
 editor({node,source,edge},marker){
  const a=this.a,r=a.results[source],up=r.shots,cfg=node?.config
  const base=()=>up.map((s,i)=>({index:i,label:s.label,start:s.start,end:s.end,sec:s.sec,original:s.original}))
  const spares=new Map((r.choices||[]).map(c=>[c.key,c]))
  const orig=s=>s.candidate?spares.get(s.candidate):up[s.index]
  const stale=cfg?.edits.length&&(cfg.base!==r.base||cfg.edits.some(s=>!orig(s)))
  let edits=cfg?.edits.length&&!stale?clone(cfg.edits):base()
  const choices=spares.size?'<details class="spares"><summary>'+line('ImagePlus','补入其他候选镜头')+'　'+spares.size+'</summary><div class="candidateGrid">'+
    [...spares.values()].map((s,i)=>'<button data-choice="'+i+'" title="'+esc(s.label)+'"><img loading="lazy" alt="" src="'+thumb(a.doc.id,s.thumb)+'"><b>'+esc(s.label)+'</b><small>'+esc(s.src)+' · '+(s.end?format(s.start):'照片')+'</small><span>'+icon('Plus',15)+'</span></button>').join('')+
    '</div></details>':''
  const d=dialog('微调分镜',tip(stale?'上游分镜已改变。当前显示更新后的内容，应用后会替换此前的微调。':'拖动手柄换顺序，点击视频缩略图选取原片区间。播放时长可单独调整，后续调速和转场另计。',stale?'warn':'')+
    choices+'<div id="editList"></div><div class="warning" id="editError" hidden></div>',
     '<button class="bare" id="resetList">'+line('RotateCcw','恢复上游')+'</button><span id="editStat"></span><span class="grow"></span><button class="btn close">取消</button><button class="btn primary" id="applyEdits">'+line('Check','应用到画布')+'</button>','wide editor')
  const list=$('editList')
  const stat=()=>{$('editStat').textContent=edits.length+' 镜 · '+tidy(edits.reduce((t,s)=>t+s.sec,0))+' 秒'}
  const move=(i,j)=>{
   if(j<0||j>=edits.length||j===i)return
   edits.splice(j,0,edits.splice(i,1)[0]);render()
  }
  function num(key,title,value,max,low=0){
   return '<label>'+title+'<input data-field="'+key+'" aria-label="'+title+'" type="number" step="0.001" min="'+low+'" max="'+max+'" value="'+value+'"></label>'
  }
  function render(){
   list.innerHTML=edits.map((s,i)=>{
    const clip=orig(s),m=a.doc.assets.find(m=>m.id===clip.src),video=m.kind==='video'
    return '<div class="editRow" data-idx="'+i+'"><div class="handle" draggable="true">'+icon('GripVertical',17)+'<b>'+(i+1)+'</b></div>'+(video?'<button class="trimShot" title="看原片并选取区间">':'')+'<img loading="lazy" alt="" src="'+thumb(a.doc.id,clip.thumb)+'">'+(video?icon('CirclePlay',21)+'</button>':'')+'<div class="editLabel"><input maxlength="80" data-field="label" aria-label="镜头名" value="'+esc(s.label)+'"><small title="'+esc(m.name)+'">'+esc(m.name)+(video?' · '+tidy(m.duration)+' s':'')+'</small></div><div class="editTrim">'+(video?num('start','入点',s.start,m.duration)+num('end','出点',s.end,m.duration):'<span class="small">照片</span>')+num('sec','播放时长',s.sec,86400,.04)+'</div><div class="editOps">'+
     (video&&m.acodec?glyph(s.original?'Volume2':'VolumeX',s.original?'关闭原声':'打开原声','sound'):'')+glyph('ArrowUp','上移','up')+glyph('ArrowDown','下移','down')+glyph('Copy','重复使用','duplicate')+glyph('Trash2','移除','remove')+'</div></div>'
   }).join('')
   stat()
   all('.editRow',list).forEach((row,i)=>{
    const s=edits[i]
    const cut=q('.trimShot',row)
    if(cut)cut.onclick=()=>trimViewer(a.doc.id,a.doc.assets.find(m=>m.id===orig(s).src),s,change=>{
     Object.assign(s,change);render()
    })
    q('.handle',row).ondragstart=e=>{e.dataTransfer.setData('application/x-shot',String(i));e.dataTransfer.effectAllowed='move';e.dataTransfer.setDragImage(row,24,24)}
    row.ondragover=e=>{if(e.dataTransfer.types.includes('application/x-shot')){e.preventDefault();row.classList.add('over')}}
    row.ondragleave=e=>{if(!row.contains(e.relatedTarget))row.classList.remove('over')}
    row.ondrop=e=>{e.preventDefault();row.classList.remove('over');const ii=e.dataTransfer.getData('application/x-shot');if(ii!=='')move(+ii,i)}
    for(const input of all('input',row)){
     const key=input.dataset.field
     if(key==='label'){input.oninput=()=>s.label=input.value;continue}
     input.onchange=()=>{
      const oldSpeed=(s.end-s.start)/s.sec
      if(!input.value.trim()){input.value=s[key];return}
      s[key]=+input.value
      if(key!=='sec'&&oldSpeed>0&&s.end>s.start){
       s.sec=Math.max(.04,Math.round(1000*(s.end-s.start)/oldSpeed)/1000)
       q('[data-field="sec"]',row).value=s.sec
      }
      stat()
     }
    }
    for(const b of all('[data-op]',row))b.onclick=()=>{
     switch(b.dataset.op){
      case 'up':move(i,i-1);break
      case 'down':move(i,i+1);break
      case 'sound':s.original=!s.original;render();break
      case 'duplicate':if(edits.length<2500){edits.splice(i+1,0,clone(s));render()}break
      case 'remove':if(edits.length>1){edits.splice(i,1);render()}else warn('至少保留一个镜头。');break
     }
    }
   })
  }
  function warn(msg){$('editError').textContent=msg;$('editError').hidden=false;$('editError').scrollIntoView({block:'nearest'})}
  render()
  if(marker){
   const picked=edits[marker.index],key=marker.shot.key
   const index=picked&&orig(picked)?.key===key?marker.index:edits.findIndex(s=>orig(s)?.key===key)
   if(index<0)warn('这版的分镜与标记不同，未能定位原镜头。请先检查上游。')
   else{
    list.insertAdjacentHTML('beforebegin',tip('第 '+(index+1)+' 镜 · '+format(marker.at)+'　'+marker.text))
    const row=q('[data-idx="'+index+'"]',list)
    row.classList.add('marked');row.scrollIntoView({block:'center'})
    if(marker.split){
     const s=edits[index],m=marker.shot
     const fraction=(marker.at-m.at)/(m.until-m.at)
     const left=Math.round(1e6*s.sec*fraction)/1e6,right=Math.round(1e6*(s.sec-left))/1e6
     if(!(left>=.04&&right>=.04))warn('切点距镜头边缘太近，两侧至少各保留 0.04 秒。')
     else if(edits.length>=2500)warn('时间线镜头数已达上限。')
     else{
      const at=Math.round(1e6*(s.start+(s.end-s.start)*fraction))/1e6
      const a1={...s,sec:left,label:s.label+' · 前段'},a2={...s,sec:right,label:s.label+' · 后段'}
      if(s.end>s.start){a1.end=at;a2.start=at}
      edits.splice(index,1,a1,a2);render()
      for(const i of [index,index+1])q('[data-idx="'+i+'"]',list).classList.add('marked')
      q('[data-idx="'+index+'"]',list).scrollIntoView({block:'center'})
     }
    }
   }
  }
  for(const b of all('[data-choice]',d))b.onclick=()=>{
   if(edits.length>=2500)return warn('单条时间线最多 2500 镜。')
   const s=r.choices[+b.dataset.choice]
   edits.push({candidate:s.key,label:s.label,start:s.start,end:s.end,sec:s.sec,original:s.original})
   render();list.lastElementChild.scrollIntoView({block:'nearest'})
   list.lastElementChild.animate([{background:'#d0f4e3'},{background:'transparent'}],{duration:950})
  }
  $('resetList').onclick=()=>{edits=base();$('editError').hidden=true;render()}
  $('applyEdits').onclick=()=>{
   for(const [i,s] of edits.entries()){
    const m=a.doc.assets.find(x=>x.id===orig(s).src)
    if(s.sec<.04||s.sec>86400)return warn('第 '+(i+1)+' 镜的时长无效。')
    if(m.kind==='video'){
     if(s.start<0||s.end<=s.start||s.end>m.duration+.000001)return warn('第 '+(i+1)+' 镜的入点或出点超出了原片。')
     const speed=(s.end-s.start)/s.sec
     if(speed<.1||speed>16)return warn('第 '+(i+1)+' 镜的播放速度需在 0.1 到 16 倍之间。')
    }
   }
   const config={edits,base:r.base}
   let editId
   if(node){
    editId=node.id
    a.change(g=>{let n=g.nodes.find(x=>x.id===editId);n.config=config;n.bypass=false})
   }else if(edge)editId=a.g.insert(a.doc.graph.edges.indexOf(edge),'edit',config)
   else{
    const from=a.g.node(source),id='n'+crypto.randomUUID().replaceAll('-','').slice(0,13)
    if(a.change(g=>{g.nodes.push({type:'edit',id,x:from.x+280,y:from.y,config});g.edges.push({from:source,to:id,port:'plan'})})){
     editId=id;a.g.fit()
    }
   }
   if(!editId)return warn('无法插入微调节点，请检查画布。')
   d.close();a.focus(editId);toast('分镜调整已保存在节点中。重新预览即可检查结果。')
  }
 }
 history(){
  const rows=this.a.doc.history
  const d=dialog('版本记录',rows.length?'<p class="small">每次预览与导出都会保存独立的影片和画布快照。</p>'+rows.map(r=>'<button class="listRow" data-ver="'+r.version+'">'+icon(r.mode==='preview'?'MonitorPlay':'Film',20)+'<span><b>'+r.version+'　'+(r.mode==='preview'?'预览':'成片')+' · '+esc(r.file)+'</b><small>'+esc(r.time)+'　'+r.width+' × '+r.height+'　'+r.shots+' 镜　'+tidy(r.seconds)+' 秒</small></span>'+icon('ChevronRight')+'</button>').join(''):'<div class="emptyResults">'+icon('History',32)+'<p>完成第一次预览后，可以在这里回看和恢复画布。</p></div>')
  all('[data-ver]',d).forEach(b=>b.onclick=()=>this.open(b.dataset.ver))
 }
 async open(version,at=0){
  const a=this.a,pid=a.doc.id
  const r=await api('record?pid='+pid+'&version='+version)
  const url=name=>film(pid,r.tag,name)
  const d=dialog((r.mode==='preview'?'预览':'成片')+' · '+r.version+'　'+r.name,
    '<div class="playerLayout"><div><div class="playerBox"><video controls id="player" playsinline preload="auto" src="'+url(r.file)+'"></video></div><div class="reviewActions"><button class="ico" title="上一帧" id="reviewPrev">'+icon('ChevronLeft',17)+'</button><button class="ico" title="下一帧" id="reviewNext">'+icon('ChevronRight',17)+'</button><button class="btn cutHere" id="cutHere">'+line('Scissors','切一刀')+'</button><button id="moment" class="btn primary">'+line('WandSparkles','精修这一刻')+'</button><button id="handoff" class="btn">'+line('Scissors',r.handoff?'打开精修包':'剪映接续编辑')+'</button></div><p class="videoInfo">'+r.width+' × '+r.height+'　'+tidy(r.seconds)+' 秒　'+r.shots+' 镜　'+esc(r.time)+'</p><div class="cueStrip">'+
    r.summary.shots.map((s,i)=>'<button title="'+esc(s.label)+'" data-at="'+(s.at||0)+'"><img alt="" loading="lazy" src="'+thumb(pid,s.thumb)+'"><span>'+(i+1)+'</span></button>').join('')+
    '</div></div><div class="noteCol"><div class="line"><h3>修改意见</h3><span class="grow"></span><b class="time" id="stamp">00:00.00</b></div><textarea id="feedback" rows="3" maxlength="1500" placeholder="暂停后记录想改的地方…"></textarea><div class="line"><button class="bare" id="downloadNotes">'+line('FileDown','下载清单')+'</button><span class="grow"></span><button class="btn" id="addNote">'+line('Pin','标记此处')+'</button></div><div id="noteList"></div></div></div>'+errors(r.warnings),
   '<button class="bare" id="restore">'+line('RotateCcw','恢复此版画布')+'</button><span class="grow"></span><a class="bare" download href="'+url('时间线.csv')+'">'+line('FileDown','时间线')+'</a><button class="btn" id="openVersion">'+line('FolderOpen','版本文件夹')+'</button><a class="btn primary" download href="'+url(r.file)+'">'+line('Download',r.mode==='preview'?'下载预览':'下载成片')+'</a>','wide player')
  const v=$('player'),draft=$('feedback'),strip=all('.cueStrip button',d)
  const seek=at=>{v.pause();v.currentTime=at}
  if(at>0)v.addEventListener('loadedmetadata',()=>seek(at),{once:true})
  const stillMatches=()=>{
   const clean=g=>JSON.stringify([g.nodes.map(n=>[n.id,n.type,!!n.bypass,n.config]),g.edges])
   return clean(r.graph)===clean(a.doc.graph)
  }
  $('moment').onclick=()=>{
   v.pause()
   const time=v.currentTime,brief=draft.value.trim()
   const start=()=>a.fx.moment(r,time,brief)
   if(stillMatches())start()
   else restore(start)
  }
  if(web)web.review(d,r)
  $('handoff').onclick=()=>{
   if(web)return web.transfer(r)
   v.pause()
   if(r.handoff)a.fx.package(version,r.handoff,r)
   else a.fx.offer(r)
  }
  const jumpToEdit=(at,text,split=false)=>{
   v.pause()
   const index=Math.max(0,r.summary.shots.findLastIndex(s=>s.at<=at))
   const marker={at,text,index,shot:r.summary.shots[index],split}
   const simplified=g=>JSON.stringify([g.nodes.map(n=>[n.id,n.type,!!n.bypass,n.config]),g.edges])
   const edit=()=>{d.close();this.adjust(r.target,marker)}
   if(simplified(r.graph)===simplified(a.doc.graph))edit()
   else restore(edit)
  }
  const fps=r.summary.fps||25
  const current=()=>Math.floor((v.currentTime+.00001)*fps)
  const nextFrame=delta=>seek((Math.min(Math.round(r.seconds*fps)-1,Math.max(0,current()+delta))+.16)/fps)
  $('reviewPrev').onclick=()=>nextFrame(-1)
  $('reviewNext').onclick=()=>nextFrame(1)
  $('cutHere').onclick=()=>jumpToEdit(current()/fps,'按暂停位置拆分。确认后点「应用到画布」，后面的转场会重新计算。',true)
  strip.forEach(b=>b.onclick=()=>seek(+b.dataset.at))
  v.ontimeupdate=()=>{
   if($('player')!==v)return
   $('stamp').textContent=format(v.currentTime)
   const idx=r.summary.shots.findLastIndex(s=>s.at<=v.currentTime)
   strip.forEach((b,i)=>b.classList.toggle('active',i===idx))
  }
  v.onerror=()=>{if(d.open&&$('player')===v)q('.playerBox',d).insertAdjacentHTML('beforeend',tip(web?'浏览器无法播放该视频。请尝试下载或更换浏览器。':'浏览器无法播放该视频。可打开版本文件夹，用本机播放器查看。','warn'))}
  let notes=r.notes
  const store=async rows=>{
   $('addNote').disabled=true;$('noteList').inert=true
   try{
    notes=await api('notes',{pid,version,notes:rows})
    if(d.open&&$('player')===v)draw()
   }finally{if($('player')===v){$('addNote').disabled=false;$('noteList').inert=false}}
  }
  function draw(){
   $('noteList').innerHTML=notes.length?notes.map((n,i)=>'<div class="note"><button data-jump="'+i+'"><b>'+format(n.at)+'</b><span>'+esc(n.text)+'</span></button><button class="link" data-fix="'+i+'" title="定位到分镜微调">改这镜</button><button class="ico" title="删除标记" data-delete="'+i+'">'+icon('X',14)+'</button></div>').join(''):'<p class="small">时间标记会跟随这个版本保存。点击标记可以跳回画面。</p>'
   all('[data-jump]',d).forEach(b=>b.onclick=()=>seek(notes[+b.dataset.jump].at))
   all('[data-fix]',d).forEach(b=>{b.disabled=a.working;b.onclick=()=>{
    const note=notes[+b.dataset.fix]
    jumpToEdit(note.at,note.text)
   }})
   all('[data-delete]',d).forEach(b=>b.onclick=()=>store(notes.filter((n,i)=>i!==+b.dataset.delete)))
  }
  draw()
  draft.onfocus=()=>v.pause()
  $('addNote').onclick=async()=>{
   const text=draft.value.trim()
   if(!text){draft.focus();return}
   await store([...notes,{at:v.currentTime,text}].sort((x,y)=>x.at-y.at));draft.value=''
  }
  $('downloadNotes').onclick=()=>download(r.name+'-'+version+'-修改清单.txt',r.name+' · '+r.version+'\r\n'+notes.map(n=>format(n.at)+'  '+n.text).join('\r\n'),'text/plain;charset=utf-8')
  $('openVersion').onclick=()=>web?web.reviewFiles(r):api('folder',{pid,version})
  $('restore').disabled=a.working
  $('restore').onclick=()=>restore()
  function restore(then){
   v.pause()
   dialog('恢复 '+version+' 的画布','<p>将恢复此版本的节点、参数、素材选择和连线。现有素材库和其他版本都会保留。可以用撤销返回刚才的画布。</p>',
     '<button class="btn close">取消</button><button class="btn primary" id="confirmRestore">恢复画布</button>')
   $('confirmRestore').onclick=()=>{
    if(a.change(g=>Object.assign(g,clone(r.graph)))){
     d.close();a.g.fit();a.focus(r.target);toast('已恢复 '+version+' 的画布配置。')
     if(then)then()
    }
   }
  }
 }
}
