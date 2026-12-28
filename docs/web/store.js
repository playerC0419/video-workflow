// One database per installation path. Originals, project documents and exports stay here.
const name='video-workflow:'+new URL('../',import.meta.url).pathname
export const projectKey=name+':last'
const db=new Promise((ok,no)=>{
 const req=indexedDB.open(name,1)
 req.onupgradeneeded=()=>{for(const k of ['projects','templates','files','versions','cache'])req.result.createObjectStore(k)}
 req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>db.close();ok(db)}
 req.onerror=()=>no(new Error('浏览器不允许建立本地工作区。请允许此站点在设备上存储数据。'))
})
async function transact(tables,write,work){
 const database=await db
 return new Promise((resolve,reject)=>{
  const tr=database.transaction(tables,write?'readwrite':'readonly')
  let result,reason
  tr.oncomplete=()=>resolve(result)
  tr.onabort=()=>reject(reason||new Error(tr.error?.name==='QuotaExceededError'?'浏览器存储已满，请下载并清理旧项目。':tr.error?.message||'存储未完成，请重新打开项目。'))
  const store=k=>tr.objectStore(k)
  const withDoc=(pid,fn)=>{
   const req=store('projects').get(pid)
   req.onsuccess=()=>{try{
    if(!req.result)throw Error('当前浏览器中找不到项目。请从左上角重新选择。')
    const doc=req.result
    result=fn(doc,store)
    store('projects').put(doc,pid)
   }catch(e){reason=e;tr.abort()}}
  }
  try{work(store,x=>{result=x},withDoc)}catch(e){reason=e;tr.abort()}
 })
}
export function get(k,id){return transact([k],false,(s,done)=>{const r=s(k).get(id);r.onsuccess=()=>done(r.result)})}
export function all(k){return transact([k],false,(s,done)=>{const r=s(k).getAll();r.onsuccess=()=>done(r.result)})}
export function put(k,id,data){return transact([k],true,s=>s(k).put(data,id))}
export function commit(pid,tables,fn){return transact(['projects',...tables],true,(_s,_d,update)=>update(pid,fn))}
export function removeProject(pid){
 return transact(['projects','files','versions'],true,s=>{
  s('projects').delete(pid)
  for(const k of ['files','versions'])s(k).delete(IDBKeyRange.bound(pid+'/',pid+'/\uffff'))
 })
}
export function eraseCache(){return transact(['cache'],true,s=>s('cache').clear())}
export function uid(prefix){return prefix+crypto.randomUUID().replaceAll('-','').slice(0,12)}
export function stamp(){return new Date().toLocaleString('sv-SE').slice(0,19)}
export function checkRev(doc,rev){
 if(doc.rev!==rev)throw Error('其他标签页已修改此项目。请先下载当前流程，再刷新页面。')
}
export function asFileName(name){return String(name||'视频工作流').replace(/[/\\:*?"<>|\x00-\x1f]/g,'-').trim().slice(0,70)||'视频工作流'}
export const safeCSV=rows=>'\ufeff'+rows.map(row=>row.map(v=>{
 let s=String(v??'').replace(/"/g,'""')
 if(/^\s*[=+\-@]/.test(s))s="'"+s
 return '"'+s+'"'
}).join(',')).join('\r\n')
const urls=new Map()
export function expose(key,blob){
 if(!blob)return ''
 const old=urls.get(key)
 if(old)URL.revokeObjectURL(old)
 const link=URL.createObjectURL(blob)
 urls.set(key,link)
 return link
}
export function link(key){return urls.get(key)||''}
export function resetURLs(){for(const u of urls.values())URL.revokeObjectURL(u);urls.clear()}
export function thumbnail(pid,id){return typeof id==='string'&&id.startsWith('data:image/jpeg;base64,')?id:link(pid+'/thumb/'+id)}
export function film(pid,v,f){return link(pid+'/out/'+v+'/'+f)}
export function source(pid,id){return link(pid+'/'+id)}
export async function openMedia(doc){
 resetURLs()
 for(const m of doc.assets){
  const file=await get('files',doc.id+'/'+m.id)
  if(file)expose(doc.id+'/'+m.id,file)
  else m.missing=true
 }
 return doc
}
export function saveFile(data,filename,type='application/octet-stream'){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}))
 a.download=asFileName(filename);document.body.append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
export function pick(mode){
 return new Promise(resolve=>{
  const input=document.createElement('input')
  input.type='file';input.multiple=true;input.hidden=true
  if(mode==='folder')input.webkitdirectory=true
  else input.accept=mode==='audio'?'audio/*,video/*':'video/*,image/*,audio/*'
  const finish=()=>{resolve({paths:[...input.files]});input.remove()}
  input.onchange=finish;input.oncancel=finish;document.body.append(input);input.click()
 })
}
