import schema from './spec.js'
import {clamp,sec} from './media.js'
const {spec}=schema
export const copy=structuredClone
function fault(message,id){throw Object.assign(new Error(message),{node:id})}
export function clean(raw,portable=false,retain=false){
 if(raw?.schema!==1||!Array.isArray(raw.nodes)||!Array.isArray(raw.edges)||raw.nodes.length>120||raw.edges.length>360)throw Error('请选择兼容的工作流 JSON 文件。')
 const known=new Map(),ports=new Set()
 const nodes=raw.nodes.map(n=>{
  const {id,type,x=0,y=0}=n
  if(typeof id!=='string'||!/^[a-zA-Z][\w-]{0,48}$/.test(id)||id in Object.prototype||known.has(id)||!Object.hasOwn(spec,type))throw Error('有未识别的节点或节点编号重复。')
  if(![x,y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e5))fault('请检查画布位置。',id)
  const config={},t=spec[type]
  for(const f of t.fields){
   const k=f.key
   const v=portable&&f.private&&!(retain&&['brief','sequence','caption'].includes(k))?f.default:n.config?.[k]??f.default
   let ok
   switch(f.kind){
    case 'number':case 'range':ok=Number.isFinite(v)&&v>=f.min&&v<=f.max&&(f.step!==1||Number.isInteger(v));break
    case 'select':ok=typeof v==='string'&&Object.hasOwn(f.options,v);break
    case 'switch':ok=typeof v==='boolean';break
    case 'color':ok=typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);break
    case 'media':ok=Array.isArray(v)&&v.length<=5000&&v.every(s=>/^M\d{3,8}$/.test(s));break
    case 'shots':ok=Array.isArray(v)&&v.length<=2500&&v.every(s=>s&&typeof s==='object'&&!Array.isArray(s));break
    case 'video':case 'audio':case 'image':ok=typeof v==='string'&&(!v||/^M\d{3,8}$/.test(v));break
    default:ok=typeof v==='string'&&v.length<=50000
   }
   if(!ok)fault('请检查「'+t.name+'」的「'+f.label+'」。',id)
   config[k]=copy(v)
  }
  const out={id,type,x,y,config}
  if(n.label)out.label=String(n.label).slice(0,42)
  if(n.bypass===true){
   if(t.inputs[0]?.type!==t.output||t.inputs.filter(i=>!i.optional).length!==1)fault('此节点无法旁路。',id)
   out.bypass=true
  }
  known.set(id,t)
  return out
 })
 const edges=raw.edges.map(({from,to,port})=>{
  const p=known.get(to)?.inputs.find(i=>i.id===port)
  if(!p||from===to||known.get(from)?.output!==p.type||ports.has(to+':'+port))throw Error('连线重复或端口类型不匹配。')
  ports.add(to+':'+port)
  return {from,to,port}
 })
 const graph={schema:1,nodes,edges}
 order(graph)
 return graph
}
export function order(graph,target){
 const rows=[],done=new Set(),seen=new Set()
 function visit(id){
  if(seen.has(id))fault('连线形成循环，请检查上游。',id)
  if(done.has(id))return
  const n=graph.nodes.find(n=>n.id===id)
  if(!n)throw Error('找不到运行终点。')
  const t=spec[n.type],ins={}
  seen.add(id)
  for(const p of n.bypass&&target?t.inputs.slice(0,1):t.inputs){
   const parent=graph.edges.find(e=>e.to===id&&e.port===p.id)?.from
   if(parent){visit(parent);ins[p.id]=parent}
   else if(target&&!p.optional)fault('「'+(n.label||t.name)+'」需要连接「'+p.label+'」。',id)
  }
  seen.delete(id);done.add(id);rows.push({n,ins})
 }
 if(target)visit(target);else for(const n of graph.nodes)visit(n.id)
 return rows
}
export function planKey(shots){
 let h=2166136261
 for(const s of shots)for(const c of [s.key,s.start,s.end,s.sec,s.original].join('/'))h=Math.imul(h^c.charCodeAt(0),16777619)
 return 'web'+(h>>>0).toString(36)
}
function lines(s){return s.split(/[\n，、,；;]+/).map(x=>x.trim().toLowerCase()).filter(Boolean)}
const desc=m=>[m.tags,m.name,m.label].join(' ').toLowerCase()
export function filterClips(clips,c){
 const include=lines(c.match),exclude=lines(c.omit)
 const out=clips.filter(m=>(c.kind==='all'||c.kind===m.kind)&&(m.kind==='image'||m.sec>=c.minSec)&&(!include.length||include.some(q=>desc(m).includes(q)))&&!exclude.some(q=>desc(m).includes(q)))
 if(c.sort==='name')out.sort((a,b)=>a.name.localeCompare(b.name,'zh-Hans-CN',{numeric:true}))
 if(c.sort==='reverse')out.reverse()
 if(c.sort==='long')out.sort((a,b)=>b.sec-a.sec)
 if(c.sort==='bright')out.sort((a,b)=>b.light-a.light)
 return c.take?out.slice(0,c.take):out
}
export function intent(c){
 const brief=c.brief||'',raw=brief.match(/(?:从|先(?:看见?|是)?)(.+?)(?:到|，?再(?:看[到见]?|是)?)(.+?)(?:[，。,.]|$)/)
 let cues=lines(c.sequence)
 if(!cues.length&&raw)cues=[raw[1],raw[2]]
 const tail=brief.match(/最后(?:留下|是|看[到见]?|用)?(.+?)(?:[，。,.]|$)/)?.[1]
 if(!c.sequence&&tail)cues.push(tail)
 const duration=c.duration||Number(brief.match(/([\d.]+)\s*秒/)?.[1]||0)+60*Number(brief.match(/([\d.]+)\s*分(?:钟)?/)?.[1]||0)||(/一分半/.test(brief)?90:0)
 const mood=c.mood!=='auto'?c.mood:/明快|快节奏|动感|燃/.test(brief)?'fast':/慢|舒缓|克制|回望/.test(brief)?'slow':'normal'
 const shape=c.shape!=='auto'?c.shape:/竖屏|竖版|9[:∶]16/.test(brief)?'9:16':/横屏|横版|16[:∶]9/.test(brief)?'16:9':/方形/.test(brief)?'1:1':''
 const look=/温暖|暖调|暖色/.test(brief)?'warm':/冷调|清冷/.test(brief)?'cool':/黑白/.test(brief)?'bw':'natural'
 return {mood,duration,shape,cues:cues.slice(0,16),day:/从(晨|白天|清晨|天亮|日出).*(夜|黄昏|日落)/.test(brief),mute:/静音|不要原声|去掉原声/.test(brief),look}
}
function cueScore(m,cue){
 const title=desc(m)
 if(title.includes(cue.toLowerCase()))return 2
 const hits=[...cue].filter(x=>title.includes(x)).length/Math.max(1,cue.length)
 if(hits>.4)return .7+hits
 if(/夜|暗|黑/.test(cue))return (255-m.light)/300
 if(/晨|亮|日出/.test(cue))return m.light/300
 if(/晚霞|夕阳|日落/.test(cue))return clamp((m.r-m.b)/120)
 return 0
}
export function ratio(m){
 const a=m.width/m.height
 return ['16:9','9:16','4:3','1:1','4:5'].find(s=>{const [w,h]=s.split(':');return Math.abs(w/h-a)<.015})||m.width+':'+m.height
}
export function recalc(plan){
 let time=0
 for(let i=0;i<plan.shots.length;i++){
  const s=plan.shots[i]
  s.overlap=sec(i?Math.min(s.overlap||0,s.sec*.48,plan.shots[i-1].sec*.48):0)
  s.at=sec(time-s.overlap);time=s.until=sec(s.at+s.sec)
 }
 plan.seconds=time;plan.base=planKey(plan.shots)
 plan.summary=plan.shots.length+' 镜 · '+(+time.toFixed(2))+' 秒'
 return plan
}
export function makePlan(shots,shape,method,choices=[],cues=[]){
 return recalc({type:'plan',shots,shape,method,choices,cues,fps:25,texts:[],audio:[],repairs:[],fadeIn:0,fadeOut:0})
}
export function arrange(clips,c,idea,warnings){
 const {cues=[],mood,day,look,duration,mute,shape}=idea||{}
 let items=[...clips],chosen=[],method='按输入顺序'
 if(c.mode==='day'||(c.mode==='brief'&&day)){
  items.sort((a,b)=>b.light-a.light);method='按画面明暗'
 }else if(c.mode==='quality'){
  items.sort((a,b)=>b.contrast-a.contrast);method='按画面对比度'
 }
 if(c.mode==='brief'&&cues.length){
  method='按标签、文件名和画面特征'
  for(const cue of cues){
   const scores=items.map(m=>cueScore(m,cue)),max=Math.max(0,...scores)
   if(max>0)chosen.push({...items.splice(scores.indexOf(max),1)[0],why:'匹配「'+cue+'」'})
   else warnings.push('没有明确匹配「'+cue+'」的镜头。可在素材面板加标签。')
  }
  if(!c.matched&&items.length&&chosen.length>1&&chosen.at(-1).why==='匹配「'+cues.at(-1)+'」'){
   const last=chosen.pop();chosen.push(...items,last);items=[]
  }
 }
 const order=chosen.concat(c.mode==='brief'&&c.matched?[]:items).slice(0,c.limit||2000)
 if(!order.length)throw Error('没有匹配的镜头，请调整条件或给素材添加标签。')
 const secPer=c.seconds||(mood==='slow'?4:mood==='fast'?1.5:2.8)
 const choices=clips.map(m=>({...m,sec:m.kind==='image'?secPer:m.sec,original:c.keep&&!!m.acodec&&!mute}))
 let shots=order.map(m=>{
  const len=m.kind==='image'?secPer:(!c.seconds&&c.mode==='source'?m.sec:Math.min(m.sec,secPer))
  return {...m,sec:len,end:m.kind==='image'?0:sec(m.start+len),why:m.why||method,original:c.keep&&!!m.acodec&&!mute,grades:look&&look!=='natural'?[{look}]:[]}
 })
 if(duration){
  const total=shots.reduce((a,s)=>a+s.sec,0)
  if(total>duration&&duration<shots.length*.4)shots=shots.slice(0,Math.max(1,Math.floor(duration/.4)))
  let left=duration
  for(let i=0;i<shots.length;i++){
   const s=shots[i],m=clips.find(x=>x.key===s.key),cap=m.kind==='image'?600:m.end-m.start
   let length=Math.min(cap,left/(shots.length-i))
   if(i===shots.length-1)length=Math.min(cap,left)
   left-=length;s.sec=sec(length);if(s.kind==='video')s.end=sec(s.start+length)
  }
  if(left>.001)for(const s of shots){
   const m=clips.find(x=>x.key===s.key),extra=Math.min(left,Math.max(0,(m.kind==='image'?600:m.end-m.start)-s.sec))
   left-=extra;s.sec=sec(s.sec+extra);if(s.kind==='video')s.end=sec(s.start+s.sec)
  }
  if(left>.05)warnings.push('素材不足，时长比目标少 '+left.toFixed(2)+' 秒。')
 }
 return makePlan(shots,c.sourceShape?ratio(shots[0]):shape||ratio(shots[0]),method,choices,cues)
}
export function edit(plan,c){
 if(!c.edits.length)return plan
 if(c.base!==plan.base)throw Error('上游镜头已变化。请重新打开「分镜微调」确认选段。')
 plan.shots=c.edits.map(e=>{
  const m=e.candidate?plan.choices.find(x=>x.key===e.candidate):plan.shots[e.index]
  if(!m||!Number.isFinite(e.sec)||e.sec<.02||e.sec>86400)throw Error('请检查各镜头的播放时长。')
  if(m.kind==='video'&&(!(e.start>=0)||e.end>m.duration+.001||!(e.end>e.start)))throw Error('源入点或出点超出原片。')
  return {...m,start:e.start,end:e.end,sec:e.sec,original:!!e.original,label:String(e.label||m.label).slice(0,160)}
 })
 return recalc(plan)
}
function parseSrt(text){
 const seconds=t=>{const [h,m,s]=t.replace(',','.').split(':').map(Number);return h*3600+m*60+s}
 const rows=[]
 for(const block of text.replace(/\r/g,'').trim().split(/\n\s*\n/)){
  const m=block.match(/(\d+:\d\d:\d\d[,.]\d+)\s*-->\s*(\d+:\d\d:\d\d[,.]\d+)[^\n]*\n([\s\S]+)/)
  if(m&&seconds(m[2])>seconds(m[1]))rows.push({at:seconds(m[1]),until:seconds(m[2]),caption:m[3].trim()})
 }
 if(!rows.length)throw Error('请填入带时间码的 SRT 字幕。')
 return rows
}
export function apply(plan,kind,c,music,warnings){
 if(kind==='edit')return edit(plan,c)
 if(kind==='grade')for(const s of plan.shots)s.grades=[...s.grades||[],c]
 if(kind==='frame'){
  if(c.ratio!=='auto')plan.shape=c.ratio
  for(const s of plan.shots)s.framing=c
 }
 if(kind==='words'&&c.caption.trim()){
  const at=c.kind==='outro'?Math.max(0,plan.seconds-c.duration):c.kind==='intro'?0:c.at
  if(c.kind==='srt')plan.texts.push(...parseSrt(c.caption).map(m=>({...c,...m})))
  else plan.texts.push({...c,at,until:Math.min(at+c.duration,plan.seconds)})
 }
 if(kind==='mix'){
  for(const s of plan.shots){if(c.mute)s.original=false;s.gain=c.original}
  if(music)plan.audio.push({src:music.id,start:music.start,at:c.delay,gain:c.gain,fade:c.fade})
 }
 if(kind==='repair'){
  if(c.at>=plan.seconds)throw Error('精修时刻超出片尾，请重新定位。')
  if(c.track)throw Error('运动跟踪需要桌面版。网页上请取消跟随选框。')
  plan.repairs.push(c)
 }
 if(kind==='pace'){
  const oldDuration=plan.seconds
  for(const s of plan.shots){s.sec=sec(s.sec/c.speed);s.overlap=c.overlap}
  recalc(plan)
  if(c.motion!=='nearest')warnings.push('网页按原帧取样。光流和混合补帧请用桌面版。')
  const scale=plan.seconds/oldDuration
  for(const t of plan.texts){t.at*=scale;t.until*=scale}
  for(const t of plan.audio)t.at*=scale
  for(const r of plan.repairs){r.at*=scale;r.duration*=scale}
  plan.fadeIn=c.fadeIn;plan.fadeOut=c.fadeOut
 }
 return recalc(plan)
}
export function concat(a,b,c,warnings){
 if(c.order==='ba')[a,b]=[b,a]
 if(a.shape!==b.shape)warnings.push('两个段落画幅不同，沿用前段画幅。')
 for(const r of [...b.texts,...b.audio,...b.repairs]){r.at+=a.seconds;if(r.until!=null)r.until+=a.seconds}
 for(const k of ['shots','choices','texts','repairs','audio','cues'])a[k].push(...b[k])
 a.fadeOut=b.fadeOut;a.method='分段拼接'
 return recalc(a)
}
