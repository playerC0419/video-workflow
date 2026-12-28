import {get,commit,expose,source,checkRev,stamp} from './store.js'

export const clamp=(x,l=0,h=1)=>Math.min(h,Math.max(l,x))
export const sec=x=>Math.round(x*1e6)/1e6
export function canvas(w,h){
 const el=document.createElement('canvas')
 el.width=w;el.height=h
 return el
}
export function check(signal){if(signal?.aborted)throw new DOMException('已经停止','AbortError')}
export function when(el,event,signal,ms=24000){
 return new Promise((ok,no)=>{
  const done=err=>{
   clearTimeout(timer);el.removeEventListener(event,yes);el.removeEventListener('error',fail)
   signal?.removeEventListener('abort',cancel)
   if(err)no(err);else ok()
  }
  const yes=()=>done(),fail=()=>done(Error('浏览器无法读取这种媒体格式。可转为常见 MP4、PNG 或 WAV，或用桌面版打开。'))
  const cancel=()=>done(new DOMException('已经停止','AbortError'))
  const timer=setTimeout(()=>done(Error('解码超时，请用桌面版尝试此文件。')),ms)
  el.addEventListener(event,yes,{once:true});el.addEventListener('error',fail,{once:true})
  signal?.addEventListener('abort',cancel,{once:true})
 })
}
export async function open(url,kind,signal){
 check(signal)
 if(!url)throw Error('素材已不可用，请重新导入。')
 if(kind==='image'){const img=new Image();img.src=url;await img.decode();return img}
 const player=document.createElement(kind)
 player.playsInline=true;player.preload='auto';player.muted=true
 const ready=when(player,kind==='video'?'loadeddata':'loadedmetadata',signal)
 player.src=url;await ready
 if(!Number.isFinite(player.duration)||player.duration<=0)throw Error('读不到素材时长，请换用有完整时间码的文件。')
 return player
}
export function release(el){if(el instanceof HTMLMediaElement){el.pause();el.removeAttribute('src');el.load()}}
export async function seek(el,at,signal){
 check(signal)
 if(!(el instanceof HTMLVideoElement))return
 const target=clamp(at,0,Math.max(el.duration-.001,0))
 if(Math.abs(el.currentTime-target)<.00001&&el.readyState>=2&&!el.seeking)return
 const wait=when(el,'seeked',signal)
 el.currentTime=target;await wait
}
function dimensions(el){return [el.videoWidth||el.naturalWidth||0,el.videoHeight||el.naturalHeight||0]}
export function place(ctx,el,opt={}){
 const [w,h]=dimensions(el),W=ctx.canvas.width,H=ctx.canvas.height
 if(!w||!h)throw Error('镜头画面为空，请换用其他素材。')
 const scale=opt.fit==='cover'?Math.max(W/w,H/h):Math.min(W/w,H/h)
 ctx.drawImage(el,(W-w*scale)*(opt.x??.5),(H-h*scale)*(opt.y??.5),w*scale,h*scale)
}
export function signature(el){
 const c=canvas(8,6),ctx=c.getContext('2d',{willReadFrequently:true})
 ctx.drawImage(el,0,0,8,6)
 const a=ctx.getImageData(0,0,8,6).data
 const vec=[];let r=0,g=0,b=0,edges=0,lum=0
 for(let i=0;i<a.length;i+=4){
  vec.push(a[i],a[i+1],a[i+2]);r+=a[i];g+=a[i+1];b+=a[i+2]
  const l=.299*a[i]+.587*a[i+1]+.114*a[i+2]
  if(i%32)edges+=Math.abs(l-lum)
  lum=l
 }
 r/=48;g/=48;b/=48
 return {vec,light:Math.round(.299*r+.587*g+.114*b),contrast:edges/42,r,g,b}
}
export function distance(a,b){
 if(!a?.vec||!b?.vec)return 1
 let d=0
 for(let j=0;j<a.vec.length;j++)d+=Math.abs(a.vec[j]-b.vec[j])
 return d/(a.vec.length*255)
}
export function capture(el){
 const [w,h]=dimensions(el),s=Math.min(320/w,220/h,1),c=canvas(Math.max(1,w*s),Math.max(1,h*s))
 c.getContext('2d').drawImage(el,0,0,c.width,c.height)
 return {thumb:c.toDataURL('image/jpeg',.78),...signature(c)}
}
function kindOf(file){
 const t=file.type.toLowerCase(),n=file.name.toLowerCase()
 if(/^image\/(jpeg|jpg|png|gif|avif|webp|bmp)$/.test(t)||/\.(jpe?g|png|webp|gif|avif|bmp)$/.test(n))return 'image'
 if(t.startsWith('video/')||/\.(m4v|mp4|webm|mov|ogv|mkv)$/.test(n))return 'video'
 if(t.startsWith('audio/')||/\.(mp3|wav|m4a|ogg|opus|flac|aac)$/.test(n))return 'audio'
 throw Error('文件不是可处理的视频、音频或照片。')
}
export async function inspect(file,signal){
 const kind=kindOf(file),url=URL.createObjectURL(file)
 let el
 try{
  el=await open(url,kind,signal)
  const [width,height]=dimensions(el),duration=kind==='image'?0:sec(el.duration)
  if(kind==='video')await seek(el,Math.min(.24,duration*.24),signal)
  const audio=kind==='audio'||(kind==='video'&&(
   el.audioTracks?el.audioTracks.length>0:el.mozHasAudio!==undefined?el.mozHasAudio:
   el.webkitAudioDecodedByteCount!==undefined?el.webkitAudioDecodedByteCount>0:true))
  return {kind,name:file.name.slice(0,210),bytes:file.size,duration,width,height,acodec:audio?'browser':null,
   tags:'',fps:kind==='video'?25:0,...(kind==='audio'?{}:capture(el))}
 }finally{release(el);URL.revokeObjectURL(url)}
}
export async function accept(doc,file,signal,credit){
 if(!file.size)throw Error('文件为空。')
 if(file.size>1024**3)throw Error('浏览器单文件建议小于 1 GB。大素材请用桌面版。')
 const info=await inspect(file,signal)
 if(credit){info.credit=credit;info.acodec=null}
 const pid=doc.id
 check(signal)
 const m=await commit(pid,['files'],(curr,store)=>{
  checkRev(curr,doc.rev)
  const id='M'+String(curr.assets.length+1).padStart(3,'0')
  const item={id,...info}
  store('files').put(file,pid+'/'+id)
  curr.assets.push(item);curr.modified=stamp()
  return item
 })
 expose(pid+'/'+m.id,file)
 doc.assets.push(m)
 return m
}
export async function ingest(doc,files,job){
 const ids=[],issues=[]
 if(files.length>500)throw Error('请每次导入不超过 500 个文件。')
 for(let i=0;i<files.length;i++){
  const f=files[i];check(job.signal);job.update('读取 '+f.name,i/files.length)
  try{const m=await accept(doc,f,job.signal);ids.push(m.id)}
  catch(e){check(job.signal);issues.push({file:f.name,error:e.message})}
 }
 return {ids,issues,assets:doc.assets,relinked:[]}
}
export function candidate(m,start=0,end=m.duration){
 return {...m,src:m.id,start,end,key:m.id+'_'+Math.round(start*1e6)+'_'+Math.round(end*1e6),
  why:'素材区间',label:m.name.replace(/\.[^.]+$/,''),name:m.name,sec:sec(end-start),original:!!m.acodec}
}
// Bounded sampling keeps very long files usable. Manual cuts always take precedence.
export async function cuts(player,a,b,cfg,signal,tick){
 const min=cfg.minimum??.45,marks=[a],manual=cfg.cuts?.trim()
 if(manual){
  const times=manual.split(/[\s,，;；、]+/).filter(Boolean).map(Number)
  if(times.some((t,i)=>!Number.isFinite(t)||t<=a||t>=b||(i&&t<=times[i-1])))throw Error('请按升序填写参考区间内的切点。')
  marks.push(...times)
 }else if(cfg.detect!==false){
  const step=Math.max(.12,Math.min(.32,min*.45),(b-a)/420)
  let prev
  for(let at=a;at<b-.01;at+=step){
   tick?.((at-a)/(b-a))
   await seek(player,at,signal)
   const now=signature(player)
   if(prev&&distance(prev,now)>cfg.threshold/100+.055&&at-marks.at(-1)>=min&&b-at>=min){
    let l=at-step,r=at
    for(let j=0;j<4;j++){
     const mid=(l+r)/2
     await seek(player,mid,signal)
     const p=signature(player)
     if(distance(p,prev)<distance(p,now))l=mid;else r=mid
    }
    if(r-marks.at(-1)>=min-.02&&b-r>=min-.02)marks.push(sec(r))
   }
   prev=now
  }
 }
 marks.push(b)
 const limit=cfg.limit||600
 while(marks.length>limit+1){
  let shortest=1
  for(let i=2;i<marks.length-1;i++)if(marks[i+1]-marks[i-1]<marks[shortest+1]-marks[shortest-1])shortest=i
  marks.splice(shortest,1)
 }
 return marks
}
export async function split(doc,clips,cfg,job){
 const out=[]
 for(const [index,m] of clips.entries()){
  check(job.signal)
  if(m.kind==='image'){out.push(m);continue}
  const player=await open(source(doc.id,m.id),'video',job.signal)
  try{
   const marks=await cuts(player,m.start,m.end,cfg,job.signal,p=>job.update('检查镜头切点',(index+p)/clips.length))
   for(let i=1;i<marks.length;i++){
    const a=marks[i-1],b=marks[i],parts=cfg.span?Math.ceil((b-a)/cfg.span):1
    if(parts>1000||out.length+parts>2000)throw Error('候选片段过多，请增加长镜头分段上限。')
    for(let j=0;j<parts;j++){
     const start=sec(a+(b-a)*j/parts),end=sec(a+(b-a)*(j+1)/parts)
     if(end-start<cfg.minimum)continue
     await seek(player,(start+end)/2,job.signal)
     const measure=capture(player)
     if(cfg.skipBlack&&measure.light<=5)continue
     out.push({...candidate(m,start,end),...measure})
    }
   }
  }finally{release(player)}
 }
 return out
}
export async function fileFor(pid,id){return get('files',pid+'/'+id)}
