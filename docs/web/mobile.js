// The same graph is shown as a readable list on narrow screens; no graph positions are rewritten.
import {order} from './graph.js'
export function narrowView(app,ui,web){
 const {$,icon,esc,portColor}=ui
 const mobile=matchMedia('(max-width:700px)')
 const panel=document.createElement('section'),mode=document.createElement('button')
 panel.id='mobileSteps';panel.setAttribute('aria-label','流程步骤')
 mode.id='switchView';mode.className='bare'
 $('work').append(panel);$('engine').after(mode)
 let list=true
 function draw(){
  mode.hidden=!mobile.matches
  mode.innerHTML=list?icon('GitBranch',15)+'画布':icon('ListVideo',15)+'步骤'
  panel.hidden=!mobile.matches||!list||app.working
  if(panel.hidden)return
  const rows=order(app.doc.graph)
  const html=rows.map(({n,ins},i)=>{
   const t=app.spec[n.type],c=n.config,output=app.results[n.id]
   const count=n.type==='media'?c.ids.length:(n.type==='reference'||n.type==='sound')&&c.id?1:0
   const upload=['media','reference','sound'].includes(n.type)
   const info={
    media:count?count+' 份素材':'添加照片和视频',
    reference:count?'已选一条参考视频':'选择参考视频',
    sound:count?'已选音源':'添加音频或视频',
    idea:c.brief||'写下想法、时长和画幅',
    arrange:c.mode==='source'?'按素材顺序编排':'按想法选镜和排序',
    words:c.caption||'添加文字或导入 SRT',
    split:c.detect?'自动识别镜头切换':'按指定时长分段',
    out:c.size+'p · '+(c.fps==='auto'?'25':c.fps)+' fps'
   }
   const conn=t.inputs.find(s=>!s.optional&&!ins[s.id])
   const detail=n.bypass?'已旁路':conn?'需要连接「'+conn.label+'」':output?.summary||info[n.type]||t.description
   return '<article class="mobileRow" style="--tone:'+portColor(t.output)+'"><span class="stepNo">'+String(i+1).padStart(2,'0')+'</span>'+
    '<div class="stepCard"><button class="editStep" data-edit="'+n.id+'"><i>'+icon(t.icon,19)+'</i><span><b>'+esc(n.label||t.name)+'</b><small>'+esc(detail)+'</small></span>'+(!upload?icon('ChevronRight',16):'')+'</button>'+
    (upload?'<button class="mobilePick" data-pick="'+n.id+'">'+(count?'选择':'添加')+'</button>':'')+'</div></article>'
  }).join('')
  const scroll=panel.scrollTop
  panel.innerHTML='<div class="stepHead"><div><h2>流程步骤</h2><p>轻触步骤调整，切换画布改连线</p></div><button class="btn" id="stepDemo">'+icon('Play',15)+'试剪示例</button></div>'+
   '<div class="mobileList">'+html+'</div><div class="addSteps"><button class="bare" id="newStep">'+icon('Plus')+'添加节点</button><button class="bare" id="stepHelp">'+icon('CircleHelp')+'使用指南</button></div>'
  panel.scrollTop=scroll
  $('stepDemo').onclick=web.demo
  $('stepHelp').onclick=web.help
  $('newStep').onclick=()=>{app.panels.tab('nodes');$('work').classList.add('rightOff');$('work').classList.remove('leftOff')}
  for(const b of panel.querySelectorAll('[data-edit]'))b.onclick=()=>app.focus(b.dataset.edit)
  for(const b of panel.querySelectorAll('[data-pick]'))b.onclick=()=>app.pick(b.dataset.pick)
 }
 mode.onclick=()=>{
  list=!list
  $('work').classList.add('leftOff','rightOff')
  draw();if(!list)app.g.fit()
 }
 mobile.addEventListener('change',()=>{
  if(mobile.matches)$('work').classList.add('leftOff','rightOff')
  else $('work').classList.remove('leftOff','rightOff')
  draw();requestAnimationFrame(()=>app.g.fit())
 })
 draw()
 return draw
}
