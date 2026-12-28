// Generated on demand. Three small vector landscapes provide an offline editing fixture.
import {canvas} from './media.js'
const scenes=[
 ['01 晨雾','#73b9bd','#ffe0ae','#315f67','#194448','#fff1ce',.29,.38],
 ['02 黄昏','#de7367','#ffc678','#ac554d','#462d47','#ffedab',.65,.52],
 ['03 月夜','#162647','#5884a6','#253f5a','#102337','#eeefcf',.75,.25]
]
async function frame(a,index){
 const [name,top,bottom,far,near,sun,px,py]=a
 const W=1280,H=720,c=canvas(W,H),g=c.getContext('2d')
 const gradient=(y,y2,c1,c2)=>{const f=g.createLinearGradient(0,y,0,y2);f.addColorStop(0,c1);f.addColorStop(1,c2);return f}
 const line=(x,y,x2,y2,width,color)=>{g.strokeStyle=color;g.lineWidth=width;g.beginPath();g.moveTo(x,y);g.lineTo(x2,y2);g.stroke()}
 g.fillStyle=gradient(0,445,top,bottom);g.fillRect(0,0,W,H)
 let seed=65+index
 const rand=()=>{seed=(seed*16807)%2147483647;return seed/2147483647}
 if(index===2)for(let k=0;k<150;k++){g.fillStyle=sun;g.globalAlpha=rand()*.8;const r=rand()*2.7;g.fillRect(rand()*W,rand()*355,r,r)}
 g.globalAlpha=1;g.fillStyle=sun;g.beginPath();g.arc(px*W,py*H,index===2?46:77,0,2*Math.PI);g.fill()
 function hill(y,offset,color,base,slope){
  g.beginPath();g.moveTo(0,base)
  for(let x=0;x<W+5;x+=4){
   const ridge=26*Math.sin(x/155+offset)+17*Math.cos(x/93+offset)+5*Math.sin(x/32)+2*rand()
   g.lineTo(x,y+ridge+slope*x/W)
  }
  g.lineTo(W,base);g.closePath();g.fillStyle=color;g.fill()
 }
 g.globalAlpha=.45;hill(335,1+index,far,454,30)
 g.globalAlpha=.85;hill(390,4+index,far,454,0);g.globalAlpha=1
 g.fillStyle=gradient(451,H,bottom,far);g.fillRect(0,451,W,H-451)
 for(let n=0;n<250;n++){
  const y=rand(),x=rand()*W
  g.globalAlpha=rand()*.28;line(x,452+y*265,x+rand()*74,452+y*265,rand()*2+1,sun)
  const u=px*W+(rand()-.5)*(y*215+60)
  g.globalAlpha=.4*(1-y);line(u,453+y*265,u+rand()*44,453+y*265,1.6,sun)
 }
 g.globalAlpha=1
 hill(468,index*1.5,near,800,235)
 g.fillStyle=near;g.beginPath();g.moveTo(W,470);g.quadraticCurveTo(1120,520,744,H);g.lineTo(W,H);g.fill()
 if(index<2)for(let i=0;i<6;i++){
  const x=490+rand()*220,y=145+rand()*105
  line(x-7,y-4,x,y,2,near);line(x,y,x+7,y-5,2,near)
 }
 const blob=await new Promise(r=>c.toBlob(r,'image/png'))
 return new File([blob],name+'.png',{type:'image/png'})
}
export async function sampleFiles(){return Promise.all(scenes.map(frame))}
