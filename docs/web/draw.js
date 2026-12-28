import {canvas,clamp,check,place,seek,release,open} from './media.js'
import {source} from './store.js'

export function outputSize(plan,mode,c={}){
 const [w,h]=plan.shape.split(':').map(Number)
 if(!w||!h||!Number.isFinite(w/h))throw Error('请检查画幅。')
 const edge=mode==='preview'?540:Math.min(1080,Number(c.size)||1080)
 const scale=Math.min(edge/Math.min(w,h),(mode==='preview'?960:1920)/Math.max(w,h))
 const even=n=>Math.max(2,2*Math.round(n/2))
 return {width:even(w*scale),height:even(h*scale),fps:!c.fps||c.fps==='auto'?25:Number(c.fps)}
}
export function operation(c){
 if(c.track)throw Error('跟随选框需要桌面版。请在网页取消跟随。')
 let op=c.action
 if(op==='auto'){
  const q=c.instruction
  if(/模糊|虚化|打码/.test(q))op='blur'
  else if(/提亮|变亮|亮一/.test(q))op='light'
  else if(/变暗|压暗|暗一/.test(q))op='dark'
  else if(/暖|温馨/.test(q))op='warm'
  else if(/冷|蓝一点/.test(q))op='cool'
  else if(/锐化|清晰|细节/.test(q))op='detail'
  else throw Error('请选择处理方式。自动识别支持提亮、压暗、冷暖、模糊和锐化，AI 改图可用桌面版。')
 }
 if(['erase','background'].includes(op))throw Error('消除与更换背景需要桌面版的本机 AI 模型。')
 if(op==='replace'&&!c.image)throw Error('请选择已导入的精修图。')
 return op
}
export function span(c,fps,count){
 const first=Math.max(0,Math.round(c.at*fps))
 return {first,stop:Math.min(count,first+Math.max(1,Math.round(c.duration*fps)))}
}
function colorStyle(g){
 const styles={warm:'sepia(.19) saturate(1.13) contrast(1.03)',cool:'hue-rotate(9deg) saturate(1.05) brightness(1.02)',
  soft:'saturate(.8) contrast(.92) brightness(1.06)',bw:'grayscale(1)'}
 const warm=g.warmth||0
 return [styles[g.look],warm>0?'sepia('+warm*.5+')':warm<0?'hue-rotate('+-warm*18+'deg)':'',
  g.sat!==undefined?'saturate('+g.sat+') contrast('+g.contrast+') brightness('+Math.pow(2,g.exposure)+')':''].filter(Boolean).join(' ')
}
function title(ctx,t,at,W,H){
 if(at<t.at||at>=t.until)return
 const alpha=t.fade?clamp(Math.min(at-t.at,t.until-at)/t.fade):1
 const font=Math.max(12,Math.round(t.size*Math.min(W,H)/1080))
 ctx.save()
 ctx.font=(t.face==='bold'?'700 ':'500 ')+font+'px '+(t.face==='serif'?'"Songti SC","SimSun",serif':'"Microsoft YaHei","PingFang SC",sans-serif')
 ctx.textAlign='center';ctx.textBaseline='middle';ctx.globalAlpha=alpha
 ctx.fillStyle=t.color;ctx.shadowColor='rgba(0,0,0,.8)';ctx.shadowBlur=font*.18;ctx.shadowOffsetY=font*.06
 const lines=t.caption.split('\n'),dy=font*1.32
 lines.forEach((line,i)=>ctx.fillText(line,W*.5,H*t.y+dy*(i-(lines.length-1)/2),W*.93))
 ctx.restore()
}
function selection(c,w,h){
 const region=canvas(w,h),ctx=region.getContext('2d')
 const [x,y,rw,rh]=c.box?JSON.parse(c.box):[0,0,1,1],strokes=c.mask?JSON.parse(c.mask):[]
 ctx.beginPath();ctx.rect(x*w,y*h,rw*w,rh*h);ctx.clip()
 ctx.strokeStyle=ctx.fillStyle='#fff';ctx.lineCap=ctx.lineJoin='round'
 if(strokes.length){
  for(const s of strokes){
   if(!s.pts.length)continue
   ctx.lineWidth=Math.max(1,s.size*Math.min(w,h));ctx.beginPath()
   ctx.moveTo(s.pts[0][0]*w,s.pts[0][1]*h)
   for(const [a,b] of s.pts)ctx.lineTo(a*w+.01,b*h+.01)
   ctx.stroke()
  }
 }else ctx.fillRect(0,0,w,h)
 if(c.soft>0&&(c.box||strokes.length)){
  const temp=canvas(w,h),b=temp.getContext('2d')
  b.filter='blur('+Math.min(35,Math.max(1,Math.min(rw*w,rh*h)*c.soft*.4))+'px)'
  b.drawImage(region,0,0)
  ctx.globalCompositeOperation='destination-in';ctx.drawImage(temp,0,0)
 }
 return region
}
function sharpen(ctx,w,h){
 const image=ctx.getImageData(0,0,w,h),data=image.data,src=data.slice(),line=w*4
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++)for(let ch=0;ch<3;ch++){
  const i=y*line+4*x+ch
  data[i]=src[i]*2-(src[i-4]+src[i+4]+src[i+line]+src[i-line])*.25
 }
 ctx.putImageData(image,0,0)
}
export class Composition{
 constructor(pid,plan,size,signal){
  this.pid=pid;this.plan=plan;this.signal=signal
  this.size=size;this.count=Math.max(1,Math.round(plan.seconds*size.fps))
  this.output=canvas(size.width,size.height);this.ctx=this.output.getContext('2d',{alpha:false})
  this.layer=canvas(size.width,size.height);this.bg=this.layer.getContext('2d')
  this.loaded=new Map();this.masks=new Map()
 }
 async media(key,id,kind){
  if(!this.loaded.has(key)){
   const el=await open(source(this.pid,id),kind,this.signal)
   this.loaded.set(key,el)
  }
  return this.loaded.get(key)
 }
 async patch(c){
  const action=operation(c),{width:w,height:h}=this.size,buf=this.bg
  buf.save();buf.clearRect(0,0,w,h)
  const filters={light:'brightness(1.32)',dark:'brightness(.68)',blur:'blur('+Math.max(4,Math.min(w,h)/38)+'px)',
   warm:'sepia(.5) saturate(1.4)',cool:'hue-rotate(15deg) saturate(1.1)'}
  buf.filter=filters[action]||'none'
  const layer=action==='replace'?await this.media('fix'+c.image,c.image,'image'):this.output
  buf.drawImage(layer,0,0,w,h);buf.restore()
  if(action==='detail')sharpen(buf,w,h)
  if(action==='cool'||action==='warm'||action==='light'){
   buf.save();buf.fillStyle=action==='warm'?'rgba(255,133,37,.12)':action==='cool'?'rgba(41,118,254,.18)':'rgba(255,255,255,.06)'
   buf.fillRect(0,0,w,h);buf.restore()
  }
  if(!this.masks.has(c)){
   if(this.masks.size>4)this.masks.clear()
   this.masks.set(c,selection(c,w,h))
  }
  buf.save();buf.globalCompositeOperation='destination-in';buf.drawImage(this.masks.get(c),0,0);buf.restore()
  this.ctx.save();this.ctx.globalAlpha=c.power;this.ctx.drawImage(this.layer,0,0);this.ctx.restore()
 }
 async draw(frame,skipTitles=false){
  const {width:W,height:H,fps}=this.size,plan=this.plan,ctx=this.ctx,b=this.bg
  check(this.signal)
  const at=Math.min(plan.seconds-1e-6,frame/fps)
  ctx.fillStyle='black';ctx.fillRect(0,0,W,H)
  const live=new Set()
  for(const [i,s] of plan.shots.entries()){
   if(s.at>at+1e-8||s.until<=at+1e-8)continue
   const key='s'+i;live.add(key)
   const el=await this.media(key,s.src,s.kind)
   if(s.kind==='video')await seek(el,s.start+(s.end-s.start)*clamp((at-s.at)/s.sec),this.signal)
   b.save();b.fillStyle='black';b.fillRect(0,0,W,H)
   b.filter=(s.grades||[]).map(colorStyle).filter(Boolean).join(' ')||'none'
   place(b,el,s.framing);b.restore()
   ctx.save()
   ctx.globalAlpha=s.overlap?clamp((at-s.at)/s.overlap):1
   ctx.drawImage(this.layer,0,0);ctx.restore()
  }
  for(const [key,v] of this.loaded)if(key.startsWith('s')&&!live.has(key)){release(v);this.loaded.delete(key)}
  if(plan.fadeIn||plan.fadeOut){
   const gain=Math.min(plan.fadeIn?clamp(at/plan.fadeIn):1,plan.fadeOut?clamp((plan.seconds-at)/plan.fadeOut):1)
   ctx.fillStyle='rgba(0,0,0,'+(1-gain)+')';ctx.fillRect(0,0,W,H)
  }
  for(const c of plan.repairs){
   const {first,stop}=span(c,fps,this.count)
   if(frame>=first&&frame<stop)await this.patch(c)
  }
  if(!skipTitles)for(const t of plan.texts)title(ctx,t,at,W,H)
  return this.output
 }
 close(){for(const v of this.loaded.values())release(v);this.loaded.clear();this.masks.clear()}
}
export async function localLook(pid,r,frame,config){
 const player=new Composition(pid,r.summary,{width:r.width,height:r.height,fps:r.summary.fps})
 try{
  await player.draw(frame,true)
  const {width:w,height:h}=player.size,ctx=player.ctx,before=player.output.toDataURL('image/png')
  const src=ctx.getImageData(0,0,w,h).data
  await player.patch(config)
  const data=ctx.getImageData(0,0,w,h).data
  let pixels=0
  for(let j=0;j<data.length;j+=4)if(src[j]!==data[j]||src[j+1]!==data[j+1]||src[j+2]!==data[j+2])pixels++
  return {...span(config,r.summary.fps,player.count),pixels,before,after:player.output.toDataURL('image/png'),notes:[]}
 }finally{player.close()}
}
