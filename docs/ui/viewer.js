import {web,q,all,esc,icon,api,thumb,format,tidy} from './ui.js'

export function sourceHTML(pid,m){
 const attrs='controls preload="metadata" class="sourcePlayer"'
 return '<div class="sourceView">'+(m.kind==='audio'?'<audio '+attrs+'></audio>':'<video playsinline '+attrs+' poster="'+thumb(pid,m.thumb)+'"></video>')+'</div>'+
  '<div class="sourceClock"><b class="srcNow">00:00.00</b><input type="range" class="srcRail" value="0" min="0" max="'+m.duration+'" step=".01" aria-label="原片位置"><span>'+format(m.duration)+'</span></div>'+
  '<div class="sourceStatus"></div>'
}

export function mount(container,pid,m,start=0){
 const player=q('.sourcePlayer',container),rail=q('.srcRail',container),stamp=q('.srcNow',container),status=q('.sourceStatus',container)
 const native=web||/\.(mp4|m4v|mov|webm|wav|opus|flac|ogg|aac|mp3|m4a)$/i.test(m.name)
 const length=m.duration
 let from=0,to=length,usingProxy=!native,dragging=false,request=0,loadAt=start,loading=false,scrub=start
 const current=()=>Math.max(0,Math.min(length,from+player.currentTime))
 const display=()=>{if(!dragging&&!loading){scrub=current();rail.value=scrub;stamp.textContent=format(scrub)}}
 const alive=()=>player.isConnected&&container.closest('dialog')?.open
 const reset=()=>{player.onerror=null;player.onloadedmetadata=null;player.pause();player.removeAttribute('src');player.load()}
 const message=(text,err=false)=>{status.textContent=text;status.classList.toggle('danger',err)}
 const jump=at=>{
  at=Math.min(length,Math.max(0,at))
  scrub=at;rail.value=at;stamp.textContent=format(at)
  if(loading||at<from||at>to||!player.src)return load(at)
  player.pause();player.currentTime=Math.min(at-from,Math.max(0,player.duration-.001))
 }
 async function load(at){
  reset();loadAt=at;loading=true
  const task=++request
  message(usingProxy?'正在生成本机兼容预览…':'正在打开原片…')
  let url=web?web.source(pid,m.id):'/source/'+pid+'/'+m.id
  try{
   if(usingProxy){
    const part=await api('sample',{pid,id:m.id,at})
    if(task!==request||!alive())return
    from=part.start;to=part.end
    url='/proxy/'+pid+'/'+encodeURIComponent(part.name)
   }
   player.onloadedmetadata=()=>{
    if(task!==request||!alive())return
    player.currentTime=Math.max(0,Math.min(at-from,player.duration-.001))
    loading=false
    message(usingProxy?(to-from<length-.01?'兼容预览区间 '+format(from)+' – '+format(to)+' · 拖动上方时间条可查看整段原片。':'本机兼容预览 · 导出使用原片。'):'')
    display()
   }
   player.onerror=()=>{
    if(!alive()||task!==request)return
    if(!usingProxy){usingProxy=true;load(loadAt)}
    else{message('当前浏览器无法播放这段素材。仍可按秒填写剪点。',true);loading=false}
   }
   player.src=url;player.load()
  }catch(e){if(task===request&&alive()){message(e.message,true);loading=false}}
 }
 player.ontimeupdate=display
 rail.oninput=()=>{dragging=true;player.pause();stamp.textContent=format(+rail.value)}
 rail.onchange=()=>{dragging=false;jump(+rail.value)}
 container.closest('dialog').addEventListener('close',()=>{if(!alive()){request++;reset()}},{once:true})
 load(start)
 return {jump,player,now:()=>loading?scrub:current(),pause:()=>player.pause()}
}

export function trimViewer(pid,m,row,apply){
 const win=document.createElement('dialog')
 win.className='clipDialog'
 const act=(key,ic,body)=>'<button class="btn" data-do="'+key+'">'+icon(ic,15)+body+'</button>'
 win.innerHTML='<div class="dialogHeader"><h2>选取原片区间</h2><span class="grow"></span><button class="ico cancel" aria-label="关闭">'+icon('X')+'</button></div>'+
  '<div class="dialogBody">'+sourceHTML(pid,m)+'<div class="line clipSteps">'+act('back','ChevronLeft','前移 0.1 秒')+act('next','ChevronRight','后移 0.1 秒')+'<span class="grow"></span><span class="small clipName">'+esc(m.name)+'</span></div>'+
  '<div class="trimButtons"><div>'+act('setIn','MapPin','设为入点')+'<input type="number" class="trimIn" step=".01" min="0" value="'+row.start+'" max="'+m.duration+'" aria-label="源入点"><span>秒</span></div><div>'+act('setOut','MapPin','设为出点')+'<input type="number" class="trimOut" step=".01" min="0" value="'+row.end+'" max="'+m.duration+'" aria-label="源出点"><span>秒</span></div></div>'+
  '<div class="noteDuration small"></div></div><div class="dialogFooter">'+act('play','Play','播放所选区间')+'<span class="grow"></span><button class="btn cancel">取消</button><button class="btn primary applyTrim">使用这段</button></div>'
 document.body.append(win);win.showModal()
 const p=mount(win,pid,m,row.start)
 const a=q('.trimIn',win),b=q('.trimOut',win),note=q('.noteDuration',win)
 const oldSpeed=(row.end-row.start)/row.sec||1
 const duration=()=>Math.max(.04,Math.round((+b.value- +a.value)*1000/oldSpeed)/1000)
 const valid=()=>{
  const ok=a.value!==''&&b.value!==''&&+a.value>=0&&+b.value- +a.value>=.039999&&+b.value<=m.duration+.000001
  note.textContent=ok?'原片 '+tidy(+b.value- +a.value)+' 秒　·　按当前速度播放 '+tidy(duration())+' 秒':'请在原片范围内选取至少 0.04 秒。'
  note.classList.toggle('danger',!ok);q('.applyTrim',win).disabled=!ok
  return ok
 }
 valid()
 a.oninput=b.oninput=valid
 a.onchange=()=>p.jump(+a.value);b.onchange=()=>p.jump(+b.value)
 const keys=key=>q('[data-do="'+key+'"]',win)
 keys('setIn').onclick=()=>{p.pause();a.value=Number(p.now().toFixed(3));valid()}
 keys('setOut').onclick=()=>{p.pause();b.value=Math.min(m.duration,Number(p.now().toFixed(3)));valid()}
 keys('back').onclick=()=>p.jump(p.now()-.1)
 keys('next').onclick=()=>p.jump(p.now()+.1)
 let playing=false
 p.player.addEventListener('timeupdate',()=>{if(playing&&p.now()>=+b.value){p.pause();playing=false}})
 p.player.addEventListener('pause',()=>{playing=false})
 keys('play').onclick=async()=>{
  if(!valid())return
  if(!p.player.paused){p.pause();return}
  p.jump(+a.value)
  try{
   if(p.player.readyState<1)await new Promise((ok,fail)=>{
    const timer=setTimeout(fail,30000)
    p.player.addEventListener('loadedmetadata',()=>{clearTimeout(timer);ok()},{once:true})
   })
   if(win.open){await p.player.play();playing=true}
  }catch{note.textContent='暂时无法播放，请等待预览载入。'}
 }
 q('.applyTrim',win).onclick=()=>{if(valid()){apply({start:+a.value,end:+b.value,sec:duration()});win.close()}}
 all('.cancel',win).forEach(x=>x.onclick=()=>win.close())
 win.addEventListener('close',()=>win.remove())
}
