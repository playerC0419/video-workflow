/* Offline test of the authored view logic using synthetic inputs and an in-memory
   fixture. No browser, local media, clipboard, ports or user files are touched. */
"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const vm=require("node:vm"), fs=require("node:fs"), path=require("node:path");
const tmpl=fs.readFileSync(path.join(__dirname,"..","engine","assets","review.html"),"utf8");
const block=tmpl.match(/<script>([\s\S]*?)<\/script>/)[1];
const example={title:"测试片",version:"v04",width:320,height:180,fps:25,frames:90,duration:3.6,hash:"testing-only",
  audio:true,movie:"demo.mp4",brief:"本地测试",note:"第一镜看水，第二镜看人。",pages:1,
  shots:[{label:"水面",src:"A",file:"water",why:"前景",first:0,last:50,speed:1},
         {label:"转身",src:"B",file:"friend",why:"近景",first:45,last:90,speed:1}]};
function setup(memory=new Map(),blocked=false){
  const ids={},saved={};
  class Loc {
    constructor(){this.children=[];this.style={};this.textContent="";this.value="";this.currentTime=0;
      this.ended=false;this.paused=true;this.disabled=false;
      const flags=this.flags=new Set();this.classList={toggle:(k,on)=>on?flags.add(k):flags.delete(k)}}
    append(...e){this.children.push(...e)} prepend(...e){this.children.unshift(...e)} replaceChildren(){this.children=[]}
    setAttribute(k,v){this[k]=v} getBoundingClientRect(){return {left:0,right:300,width:300}}
    click(){if(!this.disabled&&this.onclick)return this.onclick(); if(this.download)saved.download=this.download}
    pause(){this.paused=true} play(){this.paused=false;return Promise.resolve()}
    focus(){this.onfocus?.()} blur(){} remove(){} select(){} setPointerCapture(){} hasPointerCapture(){return false}
    input(v){this.value=v;this.oninput()}
  }
  for(const [,key] of tmpl.matchAll(/\bid="([^"]+)"/g))ids[key]=new Loc();
  const storage={getItem:k=>{if(blocked)throw Error("blocked");return memory.get(k)},setItem:(k,v)=>{if(blocked)throw Error("blocked");memory.set(k,v)}}
  const document={getElementById:k=>ids[k],createElement:()=>new Loc(),body:new Loc(),execCommand:()=>false};
  const scope={document,localStorage:storage,navigator:{clipboard:{writeText:async t=>{if(blocked)throw Error("blocked");saved.text=t}}},
    Image:Loc,HTMLButtonElement:Loc,requestAnimationFrame:()=>{},setTimeout:()=>{},
    URL:{createObjectURL:b=>{saved.blob=b;return "nothing"},revokeObjectURL(){}},Blob};
  vm.runInNewContext(block.replace("/*CUT_DATA*/null",JSON.stringify(example)),scope,{timeout:1000});
  return {ids,saved,document,memory}
}
test("时间码、跳镜、逐帧及边界",()=>{
  const {ids:i,document:d}=setup();
  assert.equal(i.shotname.textContent,"水面");assert.equal(i.total.textContent,"00:03.60");assert.equal(i.prev.disabled,true);
  i.next.click();assert.equal(i.shotname.textContent,"转身");assert.equal(i.time.textContent,"00:01.80");
  assert.equal(i.next.disabled,true);
  d.onkeydown({target:d,key:"ArrowLeft",preventDefault(){},stopPropagation(){}});
  assert.equal(i.time.textContent,"00:01.76");assert.equal(i.shotname.textContent,"水面");
  i.ruler.onpointerdown({clientX:300});assert.equal(i.time.textContent,"00:03.56");
  i.strip.children[0].click();assert.equal(i.time.textContent,"00:00.00");
});
test("暂停、锚定原帧、跨镜记录、重新打开、编辑与导出",async()=>{
  const {ids:i,memory}=setup();
  i.player.currentTime=1.2;i.player.paused=false;i.comment.focus();
  assert.equal(i.player.paused,true);i.comment.input("稍微延长");i.next.click();i.add.click();
  i.comment.focus();i.comment.input("保留原声");i.add.click();
  assert.equal(i.notes.children.length,2);assert.ok(i.strip.children[0].flags.has("marked"));
  const {ids:j,saved}=setup(memory);assert.equal(j.notes.children.length,2);
  j.notes.children[0].children[0].children[1].click();j.comment.input("再留半秒");j.add.click();
  await j.copy.click();
  assert.equal(saved.text,"请基于《测试片》v04 剪出新版，保留其余部分。\n1. 00:01.20（第 01 镜 · 水面 · A）再留半秒\n2. 00:01.80（第 02 镜 · 转身 · B）保留原声");
  j.save.click();assert.equal(saved.download,"测试片-v04-修改清单.txt");
  assert.equal(await saved.blob.text(),saved.text);
  j.notes.children[1].children[0].children[2].click();assert.equal(j.notes.children.length,1)
});
test("禁用存储和复制时保留可导出意见",async()=>{
  const {ids:i,saved}=setup(new Map(),true);
  i.comment.input("文字淡出");i.add.click();assert.match(i.privacy.textContent,/导出/);
  await i.copy.click();assert.match(i.status.textContent,/复制权限/);i.save.click();
  assert.match(await saved.blob.text(),/文字淡出/)
});
