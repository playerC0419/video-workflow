import {fileFor,clamp,check,sec} from './media.js'
import {Composition,outputSize,operation} from './draw.js'
import {asFileName,commit,stamp,checkRev,safeCSV} from './store.js'

const sampleRate=48000,numberOfChannels=2,us=s=>Math.round(1e6*s)
async function mixAudio(pid,plan,seconds,job,warnings){
 const original=plan.shots.filter(s=>s.kind==='video'&&s.original)
 if(!original.length&&!plan.audio.length)return null
 const length=Math.round(sampleRate*seconds),ctx=new OfflineAudioContext(2,length,sampleRate)
 const cache=new Map()
 let scheduled=0
 async function decode(id){
  if(!cache.has(id)){
   check(job.signal)
   const f=await fileFor(pid,id)
   if(!f||f.size>280*1024**2)throw Error('音源过大或不可读。长视频请用桌面版混音。')
   try{cache.set(id,await ctx.decodeAudioData(await f.arrayBuffer()))}
   catch{cache.set(id,null)}
  }
  return cache.get(id)
 }
 async function schedule(id,at,start,duration,speed,gain=0,fade=0,fadeIn=0){
  const buffer=await decode(id)
  if(!buffer){
   if(plan.audio.some(a=>a.src===id))throw Error('浏览器无法解码所选外接音源，请换用 WAV、MP3 或桌面版。')
   warnings.push('浏览器未读到 '+id+' 的原声。如需该音轨，请改用其他封装或桌面版。');return
  }
  const len=Math.min(duration,seconds-at,(buffer.duration-start)/speed)
  if(!(len>0))return
  const input=ctx.createBufferSource(),volume=ctx.createGain(),v=Math.pow(10,gain/20)
  input.buffer=buffer;input.playbackRate.value=speed
  input.connect(volume);volume.connect(ctx.destination)
  volume.gain.setValueAtTime(fadeIn?0:v,at)
  if(fadeIn)volume.gain.linearRampToValueAtTime(v,at+Math.min(fadeIn,len*.5))
  if(fade>0){
   volume.gain.setValueAtTime(v,at+len-Math.min(fade,len*.5))
   volume.gain.linearRampToValueAtTime(0,at+len)
  }
  input.start(at,start);input.stop(at+len);scheduled++
 }
 for(const [j,s] of original.entries()){
  job.update('整理原声 '+(j+1)+' / '+original.length,.03)
  const rate=(s.end-s.start)/s.sec
  if(rate<.06||rate>16){warnings.push('有镜头变速超出网页音频范围，原声已静音。');continue}
  if(Math.abs(rate-1)>.01)warnings.push('网页版的原声随画面变速，音调也会变化。')
  await schedule(s.src,s.at,s.start,s.sec,rate,s.gain,plan.shots[plan.shots.indexOf(s)+1]?.overlap,s.overlap)
 }
 for(const a of plan.audio)await schedule(a.src,a.at,a.start,seconds-a.at,1,a.gain,a.fade)
 check(job.signal)
 return scheduled?ctx.startRendering():null
}
async function support(encoder,config){
 try{return (await encoder.isConfigSupported(config)).supported}catch{return false}
}
async function choose(size,hasAudio,preview){
 if(!window.VideoEncoder||!window.VideoFrame)throw Error('此浏览器不支持视频编码。请通过 HTTPS 在新版 Chrome 或 Edge 中打开，或下载桌面版。')
 const {width,height,fps}=size
 const base={width,height,framerate:fps,bitrate:Math.round(clamp(width*height*fps*.105,preview?900000:1850000,15000000)),latencyMode:'realtime'}
 const sound={sampleRate,numberOfChannels,bitrate:160000}
 for(const mp4 of [true,false]){
  const video=mp4?{...base,codec:width*height*fps>1920*1080*30?'avc1.42002a':'avc1.420028',avc:{format:'avc'}}:{...base,codec:'vp8'}
  const audio={...sound,codec:mp4?'mp4a.40.2':'opus'}
  if(await support(window.VideoEncoder,video)&&(!hasAudio||await support(window.AudioEncoder,audio)))return {mp4,video,audio}
 }
 throw Error('浏览器缺少所需的画面或音频编码器。请换用桌面版，不会自动丢掉声音。')
}
async function encode(pid,plan,size,mode,job,warnings){
 const comp=new Composition(pid,plan,size,job.signal)
 const {count}=comp,{width,height,fps}=size,seconds=sec(count/fps)
 if(seconds>180||count>7200)throw Error('网页版每次最多 180 秒、7200 帧。长片可下载工作流，在桌面版导出。')
 if(plan.shots.some(s=>s.sec<.5/fps))throw Error('镜头短于一帧，请延长镜头时长。')
 for(const c of plan.repairs)operation(c)
 job.update('准备音频与视频编码',.01)
 const samples=await mixAudio(pid,plan,seconds,job,warnings)
 const {video,audio,mp4}=await choose(size,!!samples,mode==='preview')
 const {Muxer,ArrayBufferTarget}=mp4?await import('../vendor/mp4-muxer-5.2.2.mjs'):await import('../vendor/webm-muxer-5.1.4.mjs')
 const target=new ArrayBufferTarget()
 const opts={target,video:{width,height,frameRate:fps,codec:mp4?'avc':'V_VP8'},firstTimestampBehavior:'offset'}
 if(samples)opts.audio={codec:mp4?'aac':'A_OPUS',sampleRate,numberOfChannels}
 if(mp4)opts.fastStart='in-memory'
 const mux=new Muxer(opts)
 let err,ve,ae,frames=0,encodedAudio=0,audioAt=0
 function safe(){check(job.signal);if(err)throw err}
 const sink=fn=>(chunk,meta)=>{try{fn(chunk,meta)}catch(e){err=e}}
 const error=reason=>{err=reason}
 try{
  ve=new VideoEncoder({output:sink((c,m)=>{mux.addVideoChunk(c,m);frames++}),error})
  ve.configure(video)
  if(samples){
   ae=new AudioEncoder({output:sink((c,m)=>{mux.addAudioChunk(c,m);encodedAudio++}),error})
   ae.configure(audio)
  }
  function audioThrough(end){
   const block=mp4?1024:960
   while(ae&&audioAt<end&&audioAt<samples.length){
    const len=Math.min(block,samples.length-audioAt),data=new Float32Array(len*2)
    for(let k=0;k<2;k++)data.set(samples.getChannelData(k).subarray(audioAt,audioAt+len),k*len)
    const sample=new AudioData({format:'f32-planar',sampleRate,numberOfFrames:len,numberOfChannels,timestamp:us(audioAt/sampleRate),data})
    try{ae.encode(sample)}finally{sample.close()}
    audioAt+=len
   }
  }
  for(let i=0;i<count;i++){
   safe()
   job.update('合成 '+(i+1)+' / '+count+' 帧',.08+.87*i/count)
   const output=await comp.draw(i)
   const frame=new VideoFrame(output,{timestamp:us(i/fps),duration:us((i+1)/fps)-us(i/fps)})
   try{ve.encode(frame,{keyFrame:i%(fps*2)===0})}finally{frame.close()}
   audioThrough((i+1)*sampleRate/fps)
   while(ve.encodeQueueSize>5||ae?.encodeQueueSize>14){safe();await new Promise(r=>setTimeout(r,8))}
   if(i%9===0)await new Promise(r=>setTimeout(r,0))
  }
  if(ae)audioThrough(samples.length)
  await ve.flush();if(ae)await ae.flush();safe()
  if(frames!==count||(samples&&!encodedAudio))throw Error('编码帧数不完整，请重新尝试。')
  mux.finalize()
  const file=new Blob([target.buffer],{type:mp4?'video/mp4':'video/webm'})
  if(!file.size)throw Error('视频没有写入成功。')
  if(!mp4)warnings.push('此设备采用 WebM 编码。需要 MP4 时可在桌面版导出。')
  return {file,seconds,ext:mp4?'mp4':'webm',audio:!!encodedAudio,frames}
 }finally{
  if(ve&&ve.state!=='closed')ve.close()
  if(ae&&ae.state!=='closed')ae.close()
  comp.close()
 }
}
export function creditsFor(doc,plan){
 const sources=[]
 for(const id of new Set(plan.shots.map(s=>s.src))){
  const c=doc.assets.find(m=>m.id===id)?.credit
  if(c)sources.push([c.title,c.author,c.page,c.license,c.licenseUrl,'取用片段并进行剪裁、编排或调色。请发布前复核许可与相同方式共享条件。'].filter(Boolean).join('\r\n'))
 }
 return sources.join('\r\n\r\n')
}
export async function render(doc,plan,target,mode,c,job,warnings){
 const size=outputSize(plan,mode,c)
 if(c?.size==='2160'&&mode!=='preview')throw Error('4K 输出请用桌面版，网页请选 720p 或 1080p。')
 if(c?.fps==='auto')warnings.push('网页版自动帧率使用 25 fps，可在导出节点手动指定。')
 if(c?.handoff)warnings.push('剪映草稿需要在 Windows 桌面版生成。可下载网页时间线和片段清单。')
 const credits=creditsFor(doc,plan)
 if(credits)warnings.push('含网上素材，请从「配套文件」下载来源与署名，发布前核对许可。')
 const out=await encode(doc.id,plan,size,mode,job,warnings)
 job.update('保存此版和时间线',.98)
 const name=asFileName(c?.title||doc.name).slice(0,48),time=stamp()
 const csv=safeCSV([['镜号','镜头','时间线秒','原入点秒','原出点秒','播放时长秒','来源文件'],...plan.shots.map((s,i)=>[i+1,s.label,s.at,s.start,s.end,s.sec,s.name])])
 check(job.signal)
 return commit(doc.id,['versions','files'],(curr,store)=>{
  checkRev(curr,doc.rev)
  const version='v'+String((curr.serial||0)+1).padStart(4,'0')
  curr.serial=(curr.serial||0)+1
  const file=name+'-'+version+'.'+out.ext,tag=version
  const info={name,version,time,tag,mode,file,seconds:out.seconds,shots:plan.shots.length,bytes:out.file.size,...size}
  const record={...info,summary:{...plan,...size,alignment:plan.base},notes:[],warnings:[...new Set(warnings)],graph:doc.graph,target,credits,requests:[],frames:out.frames,hasAudio:out.audio}
  const id=doc.id+'/'+version
  store('versions').put(record,id);store('files').put(out.file,id+'/video')
  store('files').put(new Blob([csv],{type:'text/csv;charset=utf-8'}),id+'/timeline')
  curr.history.unshift(info);curr.modified=time
  return {version,history:curr.history,summary:record.summary}
 })
}
