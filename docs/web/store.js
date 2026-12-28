// One database per installation path. Originals, project documents and exports stay here.
const name='video-workflow:'+new URL('../',import.meta.url).pathname
export const projectKey=name+':last'
const tables=['projects','templates','files','versions','cache']
const scratch=Object.fromEntries(tables.map(k=>[k,new Map()]))
// Embedded browsers can forbid both IndexedDB and localStorage. Never request extra
// privileges. Keep a clearly marked, tab-local workspace in that case.
const db=new Promise((ok,no)=>{
 const req=indexedDB.open(name,1)
 const timeout=setTimeout(()=>no(new Error('Storage timed out')),6000)
 req.onupgradeneeded=()=>{for(const k of tables)req.result.createObjectStore(k)}
 req.onsuccess=()=>{clearTimeout(timeout);const handle=req.result;handle.onversionchange=()=>handle.close();ok(handle)}
 req.onerror=req.onblocked=()=>{clearTimeout(timeout);no(new Error('Storage unavailable'))}
}).catch(()=>null)
export const temporary=async()=>!(await db)
let lastId
export function remember(id){
 if(id!==undefined)lastId=id
 try{
  if(id===null)localStorage.removeItem(projectKey)
  else if(id!==undefined)localStorage.setItem(projectKey,id)
  return localStorage.getItem(projectKey)||lastId
 }catch{return lastId}
}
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
export async function get(k,id){
 if(!await db)return structuredClone(scratch[k].get(id))
 return transact([k],false,(s,done)=>{const r=s(k).get(id);r.onsuccess=()=>done(r.result)})
}
export async function all(k){
 if(!await db)return structuredClone([...scratch[k].values()])
 return transact([k],false,(s,done)=>{const r=s(k).getAll();r.onsuccess=()=>done(r.result)})
}
export async function put(k,id,data){
 if(!await db){scratch[k].set(id,structuredClone(data));return}
 return transact([k],true,s=>s(k).put(data,id))
}
export async function commit(pid,others,fn){
 if(await db)return transact(['projects',...others],true,(_s,_d,update)=>update(pid,fn))
 const doc=structuredClone(scratch.projects.get(pid)),writes=[]
 if(!doc)throw Error('当前临时工作区没有该项目。')
 const result=fn(doc,k=>({put:(value,key)=>writes.push([k,key,structuredClone(value)])}))
 for(const [k,key,value] of writes)scratch[k].set(key,value)
 scratch.projects.set(pid,structuredClone(doc))
 return result
}
export async function removeProject(pid){
 if(!await db){
  scratch.projects.delete(pid)
  for(const k of ['files','versions'])for(const key of scratch[k].keys())if(key.startsWith(pid+'/'))scratch[k].delete(key)
  return
 }
 return transact(['projects','files','versions'],true,s=>{
  s('projects').delete(pid)
  for(const k of ['files','versions'])s(k).delete(IDBKeyRange.bound(pid+'/',pid+'/\uffff'))
 })
}
export async function eraseCache(){
 if(!await db){scratch.cache.clear();return}
 return transact(['cache'],true,s=>s('cache').clear())
}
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
