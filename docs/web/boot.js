// Allow a readable recovery path when the network drops while loading an ES module.
const message=document.getElementById('startNotice')
function show(text){
 if(!message?.isConnected)return
 message.querySelector('p').textContent=text
 message.hidden=false
}
const timer=setTimeout(()=>show('正在等待工作区载入。若长时间没有响应，请重新载入或打开仓库中的使用说明。'),15000)
import('./main.js').catch(e=>{
 clearTimeout(timer)
 show('网页组件未能载入。请检查连接后重试。'+(e?.message||''))
})
