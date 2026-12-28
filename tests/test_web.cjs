/* Synthetic, isolated browser tests. Optionally set FLOW_WEB_URL to the Pages base URL. */
const test=require('node:test'),assert=require('node:assert/strict')
const {chromium}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http')
const {execFileSync:run}=require('node:child_process')
const exe=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',chromium.executablePath(),'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(x=>x&&fs.existsSync(x))
const staticRoot=path.resolve(__dirname,'../docs'),prefix='/video-workflow/'
const types={'.html':'text/html;charset=utf-8','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.svg':'image/svg+xml'}
const brOpts={executablePath:exe,headless:true}
const opts={timeout:185000}
async function setup(t,start=''){
 let base=process.env.FLOW_WEB_URL
 if(!base){
  const server=http.createServer((req,res)=>{
   const url=new URL(req.url,'http://localhost')
   const target=path.resolve(staticRoot,url.pathname.slice(prefix.length)||'index.html')
   const mime=types[path.extname(target)]
   if(!url.pathname.startsWith(prefix)||!target.startsWith(staticRoot+path.sep)||!mime||!fs.existsSync(target)){res.writeHead(404);res.end();return}
   res.writeHead(200,{'Content-Type':mime});fs.createReadStream(target).pipe(res)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  base='http://127.0.0.1:'+server.address().port+prefix
 }
 const br=await chromium.launch(brOpts)
 const p=await br.newPage({viewport:{width:1490,height:890},acceptDownloads:true})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())})
 p.on('request',r=>{if(/^https?:/.test(r.url())&&(!r.url().startsWith(base)||r.method()!=='GET'||r.url().includes('/api/')))errors.push('Unexpected request '+r.url())})
 p.setDefaultTimeout(17500)
 t.after(async()=>{
  if(!p.isClosed()){
   const msg=await p.locator('#toast').textContent({timeout:900}).catch(()=>'')
   if(msg)console.log('last message',msg.slice(0,140))
  }
  await br.close()
  assert.deepEqual(errors,[])
 })
 const shots=process.env.FLOW_TEST_SHOTS
 const snap=async(name)=>{if(shots)await p.screenshot({type:'jpeg',quality:84,path:path.join(shots,name+'.jpg')})}
 await p.goto(base+start,{waitUntil:'domcontentloaded',timeout:65000})
 await p.waitForSelector('.node',{timeout:45000})
 const finished=async()=>{await p.waitForFunction(()=>!document.querySelector('#running:not([hidden])')&&document.querySelector('#saveState')?.textContent==='已保存',null,{timeout:90000})}
 const add=files=>Promise.all([p.waitForEvent('filechooser'),p.click('#chooseFiles')]).then(async([fc])=>{await fc.setFiles(files);await finished()})
 const playback=async()=>p.waitForFunction(()=>document.querySelector('#player')?.readyState>=2,null,{timeout:90000})
 return {p,snap,finished,add,playback,base}
}
function fixture(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'web-flow-'))
 const file=path.join(dir,'source-test.mp4')
 run('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-n','-f','lavfi','-i','testsrc2=s=480x270:r=25:d=1.6','-f','lavfi','-i','anoisesrc=color=pink:sample_rate=48000:duration=1.6:amplitude=.02','-pix_fmt','yuv420p','-c:v','libx264','-c:a','aac',file],{windowsHide:true})
 return {file,dir}
}
test('Graph, template import, portable JSON, preview, retouch and history',opts,async t=>{
 const {p,snap,finished,playback}=await setup(t)
 assert.equal(await p.locator('.node').count(),5)
 await snap('web-graph')
 await p.click('#templates');assert.equal(await p.locator('[data-template]').count(),7)
 await p.click('.dialogHeader .close')
 await p.click('#tryDemo')
 await p.locator('.shot').first().waitFor({timeout:45000})
 assert.equal(await p.locator('.shot').count(),3)
 await snap('web-story')
 await p.click('.dialogHeader .close')
 await p.click('#preview');await playback()
 assert.ok(Math.abs(await p.locator('#player').evaluate(v=>v.duration)-4.8)<.06)
 await p.locator('#player').evaluate(v=>{v.currentTime=2.2})
 await p.waitForFunction(()=>!document.querySelector('#player').seeking)
 await snap('web-review')
 await p.click('#moment');await p.selectOption('#patchMode','light');await p.click('#quickLook')
 await p.waitForFunction(()=>!document.querySelector('#showOriginal').disabled)
 await snap('web-moment')
 await p.click('#applyAndWatch')
 await playback()
 assert.equal(await p.locator('.node[data-kind=repair]').count(),1)
 await p.fill('#feedback','检查这个位置');await p.click('#addNote')
 await p.waitForFunction(()=>document.querySelector('#noteList').textContent.includes('检查这个位置'))
 await p.click('#handoff')
 const [download]=await Promise.all([p.waitForEvent('download'),p.click('#downloadGraph')])
 const json=JSON.parse(fs.readFileSync(await download.path(),'utf8'))
 assert.equal(json.nodes.find(n=>n.type==='media').config.ids.length,0)
 assert.equal(json.nodes.find(n=>n.type==='words').config.caption,'')
 assert.equal(json.nodes.find(n=>n.type==='repair').config.box,'')
 await p.reload();await p.waitForSelector('.node[data-kind=repair]')
 assert.equal(await p.locator('#mediaCount').innerText(),'3')
 await p.click('#history');assert.equal(await p.locator('[data-ver]').count(),2)
 await p.click('[data-ver=v0002]');await playback();assert.match(await p.locator('#noteList').textContent(),/检查这个位置/)
 await p.click('.dialogHeader .close')
 await p.setInputFiles('#importFile',{name:'round-trip.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(json))})
 await p.click('#ok');await finished();await p.waitForFunction(()=>document.getElementById('projectName').textContent==='round-trip')
 assert.equal(await p.locator('#mediaCount').textContent(),'')
 assert.equal(await p.locator('.node').count(),json.nodes.length)
})
test('Local file, trim on timeline, audio, downloaded video and persisted re-open',opts,async t=>{
 const {file,dir}=fixture(),{p,add,finished,playback,snap}=await setup(t,'?template=polish')
 await add(file);await p.waitForFunction(()=>document.getElementById('mediaCount').textContent==='1')
 await p.click('#preview');await playback()
 await p.locator('#player').evaluate(v=>v.currentTime=.64)
 await p.waitForFunction(()=>!document.querySelector('#player').seeking)
 await p.click('#cutHere')
 await p.locator('.editRow').first().waitFor()
 assert.equal(await p.locator('.editRow').count(),2)
 await p.click('#applyEdits');await finished()
 await p.click('.node[data-kind=out]')
 await p.selectOption('[data-key=size]','720')
 await p.click('#makeFinal');await playback()
 await snap('web-export')
 const [d]=await Promise.all([p.waitForEvent('download'),p.click('.dialogFooter a.primary')])
 assert.ok(/\.(mp4|webm)$/.test(d.suggestedFilename()))
 const saved=path.join(dir,'out.'+d.suggestedFilename().split('.').pop())
 await d.saveAs(saved)
 const info=JSON.parse(run('ffprobe',['-v','error','-count_frames','-show_entries','stream=codec_name,width,height,nb_read_frames:format=duration','-of','json',saved],{encoding:'utf8',windowsHide:true}))
 console.log('download',JSON.stringify(info))
 assert.equal(info.streams.length,2)
 const v=info.streams.find(s=>s.width)
 assert.equal(v.nb_read_frames,'40')
 assert.equal(v.width,1280);assert.equal(v.height,720)
 assert.ok(Math.abs(info.format.duration-1.6)<.09)
 run('ffmpeg',['-v','error','-xerror','-i',saved,'-f','null','-'],{windowsHide:true})
 const pcm=run('ffmpeg',['-v','error','-i',saved,'-map','0:a:0','-ac','1','-ar','16000','-f','s16le','-'],{windowsHide:true})
 assert.ok(pcm.some(x=>x!==0))
 await p.reload();await p.waitForSelector('.node[data-kind=edit]')
 await p.click('#history');await p.click('[data-ver=v0002]');await playback()
})
test('Local reference matching and mobile viewport',opts,async t=>{
 const {file,dir}=fixture(),{p,add,snap,finished,playback}=await setup(t,'?template=remake')
 await add(file)
 await p.fill('[data-key=cuts]','0.8');await p.click('#runThis')
 await p.waitForSelector('.queryEdit');assert.equal(await p.locator('.guideRow').count(),2)
 await p.click('#keepTerms')
 await p.click('.node[data-kind=seek]')
 await p.selectOption('[data-key=scope]','local');await p.click('#linkLocal')
 const other=path.join(dir,'spare.mp4')
 run('ffmpeg',['-loglevel','error','-n','-f','lavfi','-i','color=c=0x238763:s=480x270:r=25:d=2','-pix_fmt','yuv420p','-c:v','libx264',other],{windowsHide:true})
 await add(other);await finished();await p.click('.node[data-kind=seek]');await p.click('#runThis')
 await p.waitForSelector('.stockPick');assert.equal(await p.locator('.stockPick').count(),2)
 await snap('web-reference')
 await p.click('.dialogHeader .close');await p.click('#preview');await playback()
 assert.ok(Math.abs(await p.locator('#player').evaluate(v=>v.duration)-1.6)<.05)
 await p.setViewportSize({width:390,height:844});await p.reload();await p.waitForSelector('.node')
 await snap('web-mobile')
 assert.equal(await p.evaluate(()=>document.body.scrollWidth<=innerWidth),true)
})
