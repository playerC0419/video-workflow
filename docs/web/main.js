import {api,repo,site,requested,create} from './runtime.js'
import {remember,source,film,thumbnail,removeProject,commit,eraseCache,get,saveFile} from './store.js'
import {clean} from './graph.js'
import {sampleFiles} from './demo.js'
import {narrowView} from './mobile.js'

// Install the adapter before importing the shared editor. Desktop never imports this module.
window.videoWorkflowWeb={api,remember,source,film,thumb:thumbnail,ready,help,demo,review,reviewFiles,storage,desktop,share,transfer,patchInfo}
const ui=await import('../ui/ui.js')
const {$,all,toast,tip,bytes,esc,dialog,icon,download}=ui
let app
const endButton='<button class="btn primary close">知道了</button>'
const desktopLink='<a class="btn" target="_blank" rel="noopener noreferrer" href="'+repo+'#readme">'+icon('Download')+'获取桌面版</a>'
function desktop(){window.open(repo+'#readme','_blank','noopener,noreferrer')}
function help(){
 const rows=[
  ['Images','从哪里开始','拖入视频和照片，或点击「试剪示例」。从「流程模板」可选择 7 个起点。'],
  ['GitBranch','复用你的剪辑步骤','拖节点、拉圆点连线、点击连线插入节点。用 Shift 多选后，可保存为模块。右上角「…」能下载和载入流程。'],
  ['ListVideo','看片与微调','点击「看分镜」，按标签、文件名、亮度和画面特征选镜。在分镜微调里改顺序、时长、入点和出点。'],
  ['Aperture','按参考片的节奏剪','先拆镜，检查按色彩推荐的检索词。网络搜索只把检索词发给 Wikimedia 取材。也可只接入自己的备选素材。'],
  ['WandSparkles','改某一帧','暂停预览，点「精修这一刻」。网页支持选区或涂抹、锐化、调光、冷暖、模糊和精修图片叠入。'],
  ['MonitorPlay','浏览器短片导出','在新版 Chrome 或 Edge 中使用。预览最长边 960，导出最高 1080p、180 秒、7200 帧。优先 MP4，不支持时尝试 WebM。'],
  ['Download','桌面版能做什么','本地 AI 识别、消除、换背景、运动跟踪、剪映草稿、4K 和长片输出需要桌面版。两版共用流程 JSON 格式。'],
  ['HardDrive',app.boot.temporary?'临时工作区':'素材保存在此浏览器',app.boot.temporary?'此浏览器不允许持久保存，离开前请下载影片和工作流。':'不会把视频传到服务器。清除站点数据会删除本地项目。请保存原件，及时下载视频和流程。复制网站地址不会分享项目。']
 ]
 const d=dialog('网页工作流指南','<div class="helpGrid">'+rows.map(([ic,h,s])=>'<article><h3>'+icon(ic)+esc(h)+'</h3><p>'+esc(s)+'</p></article>').join('')+
  '</div><hr><p class="small">F 适应画布　空格拖动　Shift 多选　Ctrl + Z 撤销　Delete 删除</p>',
  '<a class="bare" href="'+repo+'/blob/main/GUIDE.md" target="_blank" rel="noopener noreferrer">使用说明</a><span class="grow"></span>'+desktopLink+endButton,'wide')
 return d
}
async function share(){
 try{await navigator.clipboard.writeText(site);toast('已复制镜像站地址，不含任何项目内容。')}
 catch{dialog('镜像站地址','<input id="siteLink" class="wide" value="'+esc(site)+'" readonly>'+tip('分享网站地址不会分享本地项目。'),endButton);$('siteLink').select()}
}
async function demo(){
 if(app.working)return
 await app.flush()
 const doc=await create({name:'试剪 · 一日三景',preset:'photo'})
 await app.open(doc)
 const images=await sampleFiles()
 const sourceNode=doc.graph.nodes.find(n=>n.type==='media')
 await app.drop(images,sourceNode.id)
 if(app.doc.assets.length!==3)return
 app.change(g=>{
  for(const n of g.nodes){
   if(n.type==='words')Object.assign(n.config,{caption:'暮色入海',duration:1.4,y:.65,fade:.28})
   if(n.type==='arrange')n.config.seconds=1.8
   if(n.type==='pace')Object.assign(n.config,{overlap:.3,fadeIn:.14,fadeOut:.28})
   if(n.type==='out')n.config.size='720'
  }
 })
 await app.flush()
 app.g.fit()
 if(innerWidth<821)$('work').classList.add('rightOff','leftOff')
 await app.run('plan')
}
async function ready(studio){
 app=studio
 document.getElementById('startNotice')?.remove()
 if(app.boot.temporary){
  document.documentElement.classList.add('temporary')
  const notice=document.createElement('div')
  notice.id='temporary';notice.setAttribute('role','status')
  notice.innerHTML='<b>临时工作区</b><span>此浏览器未开放存储，刷新前请下载。</span><button id="temporarySave">保存流程</button>'
  $('app').before(notice)
  $('temporarySave').onclick=()=>app.projects.export()
  $('engine').title='项目仅在此标签页中临时可用。'
 }else $('engine').title='素材、项目和导出版本保存在本设备的浏览器中'
 $('tryDemo').onclick=demo
 window.videoWorkflowWeb.sync=narrowView(app,ui,window.videoWorkflowWeb)
 if(!window.VideoEncoder)toast('浏览器不支持导出，可编辑流程并下载。建议使用新版 Chrome 或 Edge。',true,8000)
 const request=requested(),selected=app.boot.templates.find(t=>t.id===request)
 if(request){
  history.replaceState(null,'',location.pathname)
  if(request==='demo')return demo()
  if(selected&&!(!app.doc.assets.length&&app.doc.name===selected.name&&app.doc.rev===1))app.projects.create(selected.id)
 }
}
function patchInfo(){
 $('reqPanel').hidden=true
 $('trackPatch').checked=false;$('trackPatch').disabled=true;$('trackPatch').closest('label').hidden=true
 $('prompt').placeholder='例如「把这块提亮一点」「模糊背景」「颜色暖一些」'
 for(const el of $('patchMode').options)if(['erase','background'].includes(el.value))el.disabled=true
}
function review(d,r){
 $('handoff').innerHTML=icon('Workflow')+'接续编辑'
 $('openVersion').innerHTML=icon('FileDown')+'配套文件'
 const name=d.querySelector('.dialogFooter a.primary')
 if(name)name.download=r.file
 const csv=d.querySelector('.dialogFooter a.bare')
 if(csv)csv.download=r.name+'-时间线.csv'
}
function transfer(r){
 const d=dialog('在桌面版继续剪辑',
  '<p>要逐帧调整、使用本机 AI 或生成剪映草稿，先下载当前视频。桌面版选择「已有视频精修」并放入下载的视频。</p>'+
  '<p class="webNote">也可以仅下载流程结构，在桌面版右上角「…」载入流程，再选原片。流程 JSON 会移除素材、检索词、字幕正文、选区、手调剪点和输出名。</p>'+
  tip('要复核原有剪点，请另外保存配套文件里的时间线和审片意见。'),
  '<button class="bare" id="transferBack">回到审片</button><span class="grow"></span>'+desktopLink+'<button id="downloadGraph" class="btn">下载流程</button><a class="btn primary" href="'+film(app.doc.id,r.tag,r.file)+'" download="'+esc(r.file)+'">下载视频</a>')
 $('downloadGraph').onclick=()=>download(r.name+'-流程.json',JSON.stringify(clean(r.graph,true),null,2))
 $('transferBack').onclick=()=>app.review.open(r.version)
 return d
}
function srt(seconds){
 const ms=Math.max(0,Math.round(seconds*1000)),z=n=>String(n).padStart(2,'0')
 return z(Math.floor(ms/3600000))+':'+z(Math.floor(ms/60000)%60)+':'+z(Math.floor(ms/1000)%60)+','+String(ms%1000).padStart(3,'0')
}
async function reviewFiles(r){
 const id=app.doc.id,record=await get('versions',id+'/'+r.version)
 const txt=record.summary.texts.map((t,i)=>[i+1,srt(t.at)+' --> '+srt(t.until),t.caption].join('\r\n')).join('\r\n\r\n')
 const notes=record.notes.map(n=>srt(n.at)+'　'+n.text).join('\r\n')
 const items=[['字幕.srt',txt],['来源与署名.txt',r.credits],['审片意见.txt',notes]].filter(a=>a[1])
 const d=dialog('配套文件 · '+r.version,'<p>此版本共 '+r.frames+' 帧，'+(r.hasAudio?'含音轨':'无音轨')+'。下载到本机后，可对照导出的成片继续编辑。</p><br>'+
  '<a class="listRow" href="'+film(id,r.tag,'时间线.csv')+'" download="时间线.csv">'+icon('Download')+'时间线.csv</a>'+
  items.map(([name],j)=>'<button class="listRow" data-file="'+j+'">'+icon('Download')+name+'</button>').join('')+
  (r.credits?'<pre class="credits">'+esc(r.credits)+'</pre>':'')+'<p class="small">有字幕、外部素材或审片标记时，相关文件会显示在这里。</p>',
  '<button class="btn primary" id="reviewBack">回到审片</button>')
 $('reviewBack').onclick=()=>app.review.open(r.version)
 all('[data-file]',d).forEach(b=>b.onclick=()=>{const [name,data]=items[+b.dataset.file];saveFile('\ufeff'+data,r.version+'-'+name,'text/plain;charset=utf-8')})
}
async function storage(){
 if(app.working){toast('请先完成当前任务。');return}
 await app.flush()
 const p=app.doc,size=[...p.assets,...p.history].reduce((a,v)=>a+(v.bytes||0),0)
 const d=dialog('管理本地存储','<h3>'+esc(p.name)+'</h3><p>'+p.assets.length+' 份素材 · '+p.history.length+' 个视频版本 · 媒体合计 '+bytes(size)+'</p>'+
  tip(app.boot.temporary?'此浏览器只提供临时空间，关闭或刷新前请下载流程和成片。':'文件保存在此浏览器中。清除网站数据、关闭隐私窗口或设备空间不足，都可能导致项目丢失。请另行保留原件和重要版本。')+
  '<button class="listRow" id="backupFlow">'+icon('FileDown')+'下载可复用的流程结构</button>'+
  '<button class="listRow" id="clearCache">'+icon('Trash2')+'清空网页取材搜索缓存</button>'+
  '<button class="listRow danger" id="dropProject">'+icon('Trash2')+'删除这个浏览器中的当前项目</button>',endButton)
 $('backupFlow').onclick=()=>app.projects.export()
 $('clearCache').onclick=async()=>{await eraseCache();d.close();toast('已清空搜索缓存，项目和素材保留。')}
 $('dropProject').onclick=()=>{
  const prompt=dialog('确认删除本地项目',tip('「'+p.name+'」的画布、素材副本和预览记录将从这个浏览器删除，操作不可撤销。其他项目和原件不受影响。','warn'),
   '<button class="btn close">取消</button><button class="btn danger" id="removeNow">删除项目</button>')
  $('removeNow').onclick=async()=>{await removeProject(p.id);remember(null);prompt.close()
  if(app.boot.temporary){const data=await api('bootstrap');await app.open(await api('state?pid='+data.projects[0].id))}
  else location.reload()}
 }
}
await import('../ui/app.js')
