import {icons} from './icons.js'
// Only the static site provides a browser runtime. Desktop requests stay on loopback.
export const web = document.documentElement.dataset.platform==='web'?window.videoWorkflowWeb:null
export const $=id=>document.getElementById(id)
export const q=(s,n=document)=>n.querySelector(s)
export const all=(s,n=document)=>[...n.querySelectorAll(s)]
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const clone=val=>structuredClone(val)
export const icon=(key,size=17)=>{
  const svg=key==='Minus'?'<path d="M5 12h14"/>':key==='X'?'<path d="M6 6l12 12M18 6L6 18"/>':(icons[key]||icons.Square).map(([t,a])=>'<'+t+' '+Object.entries(a).map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')
  return '<svg aria-hidden="true" class="symbol" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+svg+'</svg>'
}
export const fillIcons=(root=document)=>all('[data-icon]',root).forEach(n=>n.outerHTML=icon(n.dataset.icon,n.dataset.size||17))
export const format=s=>{const cs=Math.round(Math.max(0,+s||0)*100);return String(Math.floor(cs/6000)).padStart(2,'0')+':'+String(Math.floor(cs/100)%60).padStart(2,'0')+'.'+String(cs%100).padStart(2,'0')}
export const tidy=s=>Number(Number(s).toFixed(2)).toString()
export const bytes=b=>b>=1024**3?(b/1024**3).toFixed(1)+' GB':b>=1024**2?(b/1024**2).toFixed(1)+' MB':Math.round(b/1024)+' KB'
export const attrData=s=>encodeURIComponent(s)
export const colorMap={clips:'#158674',intent:'#c17a28',plan:'#7462bc',sound:'#3884be',result:'#286056',guide:'#316eac',matches:'#b4612e'}
export const portColor=t=>colorMap[t]||'#728079'
export function token(){return q('meta[name=flow-key]').content}
export async function api(url,data,raw=false){
 if(web)return web.api(url,data)
 let r
 try{r=await fetch('/api/'+url,{method:data!==undefined?'POST':'GET',headers:{'X-Flow-Key':token(),...(raw?{}:{'Content-Type':'application/json'})},body:raw?data:JSON.stringify(data),cache:'no-store'})}
 catch{throw Error('无法连接本机工作台。请重新双击启动程序。')}
 let obj
 try{obj=await r.json()}catch{throw Error('工作台返回了无法读取的结果。')}
 if(!r.ok)throw Object.assign(new Error(obj.error||'操作失败'),{code:r.status,node:obj.node})
 return obj
}
let toastTimer
export function toast(text,err=false,ms=3600){
 const el=$('toast');el.hidden=false;el.className=err?'error':''
 el.innerHTML=icon(err?'TriangleAlert':'CircleCheck',18)+'<span>'+esc(text)+'</span>';clearTimeout(toastTimer)
 toastTimer=setTimeout(()=>el.hidden=true,ms)
}
export function closePopup(){$('popup').hidden=true}
export function menu(where,rows){
 let el=$('popup');el.innerHTML=rows.map((m,i)=>!m?'<hr>':'<button data-j="'+i+'" '+(m[3]===false?'disabled':'')+'>'+icon(m[0],16)+'<span>'+esc(m[1])+'</span></button>').join('')
 all('button',el).forEach(b=>b.onclick=async e=>{e.stopPropagation();closePopup();try{await rows[+b.dataset.j][2]()}catch(err){toast(err.message,true)}})
 el.hidden=false
 let b=where.getBoundingClientRect?where.getBoundingClientRect():{left:where.x,bottom:where.y}
 el.style.left=Math.max(6,Math.min(innerWidth-el.offsetWidth-8,b.left))+'px'
 el.style.top=Math.max(6,Math.min(innerHeight-el.offsetHeight-8,b.bottom+5))+'px'
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#popup'))closePopup()},true)
window.addEventListener('blur',closePopup)
export function dialog(title,body,actions='',kind=''){
 const d=$('modal')
 if(d.open)all('video,audio',d).forEach(m=>m.pause())
 d.className=kind
 d.innerHTML='<div class="dialogHeader"><h2>'+esc(title)+'</h2><span class="grow"></span><button class="ico close" title="关闭">'+icon('X')+'</button></div><div class="dialogBody">'+body+'</div>'+(actions?'<div class="dialogFooter">'+actions+'</div>':'')
 all('.close',d).forEach(b=>b.onclick=()=>d.close())
 if(!d.open)d.showModal()
 d.onclose=()=>{if(!d.open)all('video,audio',d).forEach(m=>{m.pause();m.removeAttribute('src');m.load()})}
 d.onclick=e=>{if(e.target===d){const box=d.getBoundingClientRect();if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)d.close()}}
 return d
}
export function ask(title,label,def,confirm,fn,desc=''){
 const d=dialog(title,'<label class="field">'+esc(label)+'<input id="ask" maxlength="60" value="'+esc(def)+'"></label><p class="small">'+esc(desc)+'</p><div class="warning" id="askWarning" hidden></div>','<button class="btn close">取消</button><button class="btn primary" id="ok">'+esc(confirm)+'</button>','shortBox')
 const act=async()=>{try{
   if(!$('ask').value.trim())throw Error('请填写名称。')
   $('ok').disabled=true;await fn($('ask').value.trim());d.close()
 }catch(e){if($('ok')){$('ok').disabled=false;$('askWarning').hidden=false;$('askWarning').textContent=e.message}else toast(e.message,true)}}
 $('ok').onclick=act;$('ask').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)act()};$('ask').select()
}
export function download(name,content,mime='application/json'){
 const url=URL.createObjectURL(new Blob([content],{type:mime})),a=document.createElement('a')
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000)
}
export const thumb=(pid,name)=>web?web.thumb(pid,name):'/thumb/'+pid+'/'+encodeURIComponent(name||'')
export const film=(pid,tag,name)=>web?web.film(pid,tag,name):'/out/'+pid+'/'+encodeURIComponent(tag)+'/'+encodeURIComponent(name)
export const tip=(s,t='')=>'<div class="info '+t+'">'+icon(t==='warn'?'TriangleAlert':'Info',15)+'<span>'+esc(s)+'</span></div>'
