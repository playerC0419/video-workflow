"""Local, nondestructive operations on the composited RGB frames, before subtitles."""
from __future__ import annotations
from functools import lru_cache
import hashlib,json,math,re
from pathlib import Path
import cv2
import numpy as np
from PIL import Image,ImageOps
from storage import MODELS

FILES={"detail":("FSRCNN_x2.pb","366b33f0084c7b3f2bf6724f0a2c77bca94fcec9d7b6d72389d330073b380d5c"),
       "erase":("migan.onnx","593eba0b7e04730f1b61c0a3cbca68d97d8d6a7ff5c6a44a7b9d7fcd880fc5ae"),
       "background":("u2netp.onnx","309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8")}
ACTIONS={"detail":"AI 细节增强","erase":"AI 消除与补全","background":"AI 背景替换","replace":"叠入精修图",
         "blur":"局部模糊","light":"局部提亮","dark":"局部压暗","warm":"局部暖色","cool":"局部冷色"}
COLORS={"白":"#f9f9f9","灰":"#bec1c7","黑":"#141414","浅蓝":"#bedef4","蓝":"#4a82cb","红":"#cd3f3f",
        "米":"#f5edda","绿":"#3e875c","黄":"#f2cf67","粉":"#f6cedb","紫":"#a27cd5"}
@lru_cache(maxsize=6)
def check(path,mtime,sha):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()==sha
def ready(op):
    name,sha=FILES[op]
    p=MODELS/name
    return p.is_file() and check(p,p.stat().st_mtime_ns,sha) and (op!="detail" or hasattr(cv2,"dnn_superres"))
def status():return {k:ready(k) for k in FILES}

def interpret(s):
    s=s.strip().lower()
    for action,pattern in (
        ("background",r"(?:换|替换|更换|背景改|改成|抠图|换成).*(?:底|背景)|背景.*(?:换|改|色)|抠图|background"),
        ("erase",r"去掉|移走|擦除|消掉|抹去|修掉|删除|消除|去除|移除|不要.*人|remove|erase"),
        ("replace",r"精修图|替换图|修好的图|叠图|贴图|replace"),
        ("blur",r"模糊|打码|虚化|隐去|马赛克|blur"),
        ("light",r"提亮|亮一点|调亮|增亮|曝光加|brighten"),
        ("dark",r"压暗|暗一点|调暗|太亮|降低曝光|darken"),
        ("warm",r"偏暖|暖[色一]|温暖|warm"),
        ("cool",r"冷[色一]|清冷|冷调|cool"),
        ("detail",r"清晰|清楚|细节|锐[利化]|增强|修复|高清|超分|放大|去糊|更清|精修|enhance|sharpen")):
        if re.search(pattern,s):return action
    if not s:return "detail"
    raise ValueError("这句描述需要进一步编辑。可选清晰、消除、换背景、调光等，也可以在预览中保存精修单，使用精修图回填。")

def finite(x,lo=0,hi=1):
    return type(x) in (float,int) and math.isfinite(x) and lo<=x<=hi

def region(box,mask):
    if not isinstance(box,list) or len(box)!=4 or not all(finite(x) for x in box):
        raise ValueError("选区无效，请重新框选。")
    x,y,w,h=box
    if min(w,h)<.001 or x+w>1.00001 or y+h>1.00001:raise ValueError("请在画面内选择有效区域。")
    if not isinstance(mask,list) or len(mask)>120:raise ValueError("涂抹笔画无效。")
    count=0
    for s in mask:
        if not isinstance(s,dict) or not finite(s.get("size"),.001,.5) or not isinstance(s.get("pts"),list) or not s["pts"]:
            raise ValueError("涂抹笔画无效。")
        count+=len(s["pts"])
        if count>1800 or not all(isinstance(p,list) and len(p)==2 and all(finite(i) for i in p) for p in s["pts"]):
            raise ValueError("涂抹范围过于复杂，请减少笔画。")
    return box,mask

def configure(c,signature,cat,seconds):
    if c["bind"] and c["bind"]!=signature:raise ValueError("上游镜头、时长或构图已经改变。请在精修节点重新定位，避免改错帧。")
    if c["at"]>=seconds:raise ValueError("精修位置超出时间线。")
    op=interpret(c["instruction"]) if c["action"]=="auto" else c["action"]
    if op in FILES and not ready(op):raise ValueError(ACTIONS[op]+"的本机模型未就绪，请检查模型文件。")
    image=c["image"] if op in ("replace","background") else ""
    if image and cat.get(image,{}).get("kind")!="image":raise ValueError("请选择本项目的精修图片。")
    if op=="replace" and not image:raise ValueError("请在精修节点选择精修后的整帧图片。")
    color=c["color"]
    if op=="background" and not image and c["action"]=="auto":
        color=next((v for k,v in COLORS.items() if k in c["instruction"]),None)
        if not color:
            raise ValueError("请在精修节点选一张背景图片，或说明纯色，例如「背景换成浅蓝色」。")
    box,strokes=region(json.loads(c["box"] or "[0,0,1,1]"),json.loads(c.get("mask") or "[]"))
    if op=="erase" and not strokes and box[2]*box[3]>.7:
        raise ValueError("消除需要周围画面作为填充依据，请先框选或涂抹要去掉的局部。")
    if c["track"] and c["duration"]>30:raise ValueError("建议把跟踪拆成 30 秒以内的小段，避免漂移。")
    notes=[]
    if c["at"]+c["duration"]>seconds:notes.append("精修区间已在片尾截止。")
    if op=="erase" and c["duration"]>.08:notes.append("逐帧补全可能产生闪烁，建议逐帧检查边缘，必要时缩短范围。")
    if op=="replace" and c["duration"]>.08:notes.append("精修图是静止画面，多帧回填时请检查选区内运动。")
    return dict(action=op,at=c["at"],duration=c["duration"],box=box,mask=strokes,power=c["power"],soft=c["soft"],
                track=c["track"],image=image,color=color,description=c["instruction"][:2000]),notes

def compile_ops(rows,catalog,fps,count,used):
    if not isinstance(rows,list) or len(rows)>120:raise ValueError("精修节点格式不正确")
    out=[]
    for r in rows:
        if not isinstance(r,dict) or r.get("action") not in ACTIONS:raise ValueError("未知精修指令")
        if not all(finite(r.get(k),0,b) for k,b in [("at",864000),("duration",3600),("power",1),("soft",.45)]):
            raise ValueError("精修时长或强度无效")
        if type(r.get("track")) is not bool or not re.fullmatch(r"#[0-9a-fA-F]{6}",r.get("color","")):raise ValueError("跟踪或背景色无效")
        region(r.get("box"),r.get("mask"))
        if r.get("image"):
            if catalog.get(r["image"],{}).get("kind")!="image":raise ValueError("精修图不存在")
            used.add(r["image"])
        if r["action"]=="replace" and not r.get("image"):raise ValueError("请指定回填精修图")
        if r["at"]>=count/fps+.5/fps:raise ValueError("精修起点超出成片时间")
        begin=min(count-1,round(r["at"]*fps))
        end=min(count,begin+max(1,round(r["duration"]*fps)))
        out.append({**r,"first":begin,"stop":end})
    return out

@lru_cache(maxsize=1)
def model(action):
    if not ready(action):raise ValueError(ACTIONS[action]+"模型缺失或校验失败")
    path=MODELS/FILES[action][0]
    if action=="detail":
        # The contributed module registers the TensorFlow DepthToSpace layer.
        impl=cv2.dnn_superres.DnnSuperResImpl_create()
        return cv2.dnn.readNetFromTensorflow(np.frombuffer(path.read_bytes(),np.uint8))
    from health import prepare_platform
    prepare_platform()
    import onnxruntime as ort
    opt=ort.SessionOptions()
    opt.enable_cpu_mem_arena=False
    opt.enable_mem_pattern=False
    opt.intra_op_num_threads=3;opt.inter_op_num_threads=1;opt.log_severity_level=3
    opt.add_session_config_entry("session.intra_op.allow_spinning","0")
    return ort.InferenceSession(str(path),sess_options=opt,providers=["CPUExecutionProvider"])

def enhance(rgb):
    yuv=cv2.cvtColor(rgb,cv2.COLOR_RGB2YCrCb)
    y=yuv[:,:,0].astype(np.float32)/255.
    out=y.copy();h,w=y.shape
    network=model("detail")
    for i in range(0,h,256):
        for j in range(0,w,256):
            a,b=max(0,i-12),max(0,j-12)
            tile=y[a:i+268,b:j+268]
            network.setInput(np.ascontiguousarray(tile[None,None]))
            hi=network.forward()[0,0]
            denser=cv2.resize(hi,(tile.shape[1],tile.shape[0]),interpolation=cv2.INTER_LANCZOS4)
            out[i:i+256,j:j+256]=denser[i-a:i-a+256,j-b:j-b+256]
    # Bring high-frequency information back to the fixed output resolution.
    yuv[:,:,0]=np.clip((out+.35*(out-cv2.GaussianBlur(out,(0,0),.85)))*255.+.5,0,255).astype(np.uint8)
    return cv2.cvtColor(yuv,cv2.COLOR_YCrCb2RGB)

def erase(rgb,mask):
    if np.count_nonzero(mask)>.85*mask.size:raise ValueError("补全区域过大，请缩小选区。")
    ins={"image":np.ascontiguousarray(rgb.transpose(2,0,1)[None]),"mask":np.where(mask[None,None]>0,0,255).astype(np.uint8)}
    return np.ascontiguousarray(model("erase").run(None,ins)[0][0].transpose(1,2,0))

def foreground(im):
    session=model("background")
    x=cv2.resize(im,(320,320),interpolation=cv2.INTER_LANCZOS4).astype(np.float32)
    x=x/max(1,x.max())
    x=(x-np.array([.485,.456,.406],np.float32))/np.array([.229,.224,.225],np.float32)
    pred=session.run([session.get_outputs()[0].name],{session.get_inputs()[0].name:np.ascontiguousarray(x.transpose(2,0,1)[None])})[0][0,0]
    if pred.max()-pred.min()<.01:raise ValueError("没有识别到清晰前景，建议换一帧或用精修图。")
    matte=np.clip((pred-pred.min())/(pred.max()-pred.min()),0,1)
    return cv2.resize(matte,(im.shape[1],im.shape[0]),interpolation=cv2.INTER_LINEAR)
def paint_mask(box,strokes,width,height):
    x,y,w,h=box
    a,b=round(x*width),round(y*height)
    right,bottom=min(width,round((x+w)*width)),min(height,round((y+h)*height))
    if right-a<2 or bottom-b<2:raise ValueError("选区不足两个像素，请放大选区。")
    m=np.zeros((height,width),np.uint8)
    if not strokes:m[b:bottom,a:right]=255
    for s in strokes:
        d=max(2,round(s["size"]*min(height,width)))
        pts=np.int32([[round(u*width),round(v*height)] for u,v in s["pts"]])
        cv2.polylines(m,[pts],False,255,d)
        for point in [pts[0],pts[-1]]:cv2.circle(m,tuple(point),d//2,255,-1)
    if strokes:
        m[:b]=0;m[bottom:]=0;m[:,:a]=0;m[:,right:]=0
    if not np.any(m):raise ValueError("涂抹没有落在选框内。")
    return m

def movement(before,after,mask):
    pts=cv2.goodFeaturesToTrack(before,maxCorners=80,qualityLevel=.015,minDistance=4,mask=mask)
    if pts is None or len(pts)<3:return None
    dest,ok,err=cv2.calcOpticalFlowPyrLK(before,after,pts,None,winSize=(21,21),maxLevel=3)
    if dest is None:return None
    keep=(ok.reshape(-1)>0)&(err.reshape(-1)<38)
    if keep.sum()<3:return None
    displacements=(dest[keep]-pts[keep]).reshape(-1,2)
    delta=np.median(displacements,axis=0)
    if not np.isfinite(delta).all() or np.linalg.norm(delta)>min(before.shape)*.3:return None
    if np.linalg.norm(displacements-delta,axis=1).mean()>16:return None
    return delta

def bounds(mask,pad=0):
    x,y,w,h=cv2.boundingRect(mask)
    return np.s_[max(0,y-pad):min(mask.shape[0],y+h+pad),max(0,x-pad):min(mask.shape[1],x+w+pad)]

class FrameRepair:
    def __init__(self,root,catalog,plan):
        self.root=root;self.catalog=catalog;self.plan=plan;self.state={}
        self.cuts={s["start"] for s in plan.get("shots",[])}
    def load_image(self,op,w,h):
        with Image.open(self.root/self.catalog[op["image"]]["path"]) as source:
            rgb=ImageOps.exif_transpose(source).convert("RGB")
            if op["action"]=="replace" and abs((rgb.width/rgb.height)/(w/h)-1)>.012:
                raise ValueError("回填时需要与预览同画幅的整帧图片。请保留原构图和画幅。")
            return np.array(ImageOps.fit(rgb,(w,h),method=Image.Resampling.LANCZOS))
    def __call__(self,k,im):
        orig=im
        for i,op in enumerate(self.plan["repairs"]):
            if k==op["stop"]:self.state.pop(i,None)
            if not op["first"]<=k<op["stop"]:continue
            h,w=im.shape[:2]
            st=self.state.setdefault(i,dict(shift=np.zeros(2),stopped=False))
            if st["stopped"]:continue
            if "base" not in st:
                st["base"]=paint_mask(op["box"],op["mask"],w,h)
                if op.get("image"):st["image"]=self.load_image(op,w,h)
            mask=st["base"];matrix=None
            if op["track"]:
                gray=cv2.cvtColor(orig,cv2.COLOR_RGB2GRAY)
                if "prev" in st:
                    delta=None if k in self.cuts else movement(st["prev"],gray,st["mask"])
                    if delta is None:
                        st["stopped"]=True
                        self.plan.setdefault("warnings",[]).append(f"跟踪在第 {k+1} 帧结束，后续画面未应用本次精修。")
                        continue
                    st["shift"]+=delta
                x,y=st["shift"]
                matrix=np.float32([[1,0,x],[0,1,y]])
                mask=cv2.warpAffine(mask,matrix,(w,h),flags=cv2.INTER_NEAREST)
                st.update(mask=mask,prev=gray)
                if not np.any(mask):st["stopped"]=True;continue
            op_type=op["action"]
            if op_type=="erase":
                x,y,bw,bh=cv2.boundingRect(mask)
                roi=bounds(mask,max(48,round(max(bw,bh)*.7)))
                fixed=erase(im[roi],mask[roi])
            elif op_type=="detail":
                roi=bounds(mask,16);fixed=enhance(im[roi])
            else:
                roi=bounds(mask,24);src=im[roi]
                if op_type=="background":
                    alpha=(1-foreground(im)[roi])[...,None]
                    bg=st["image"][roi] if "image" in st else np.array(list(bytes.fromhex(op["color"][1:])),np.float32)
                    fixed=src*(1-alpha)+alpha*bg
                elif op_type=="replace":
                    img=st["image"]
                    if matrix is not None:img=cv2.warpAffine(img,matrix,(w,h),borderMode=cv2.BORDER_REPLICATE)
                    fixed=img[roi]
                elif op_type=="blur":fixed=cv2.GaussianBlur(src,(0,0),max(2,min(w,h)/60.))
                elif op_type in ("light","dark"):fixed=src.astype(np.float32)*(1.34 if op_type=="light" else .70)
                else:fixed=src.astype(np.float32)+np.array([18,3,-18],np.float32)*(1 if op_type=="warm" else -1)
            alpha=mask[roi].astype(np.float32)/255.
            if op["soft"]>0 and np.any(mask==0):
                _,_,rw,rh=cv2.boundingRect(mask)
                amount=max(1,min(rw,rh)*op["soft"])
                if op["mask"]:amount=min(amount,max(1,min(s["size"] for s in op["mask"])*min(w,h)*.23))
                dist=cv2.distanceTransform(mask[roi],cv2.DIST_L2,3)
                alpha*=np.clip(dist/amount,0,1)
            alpha=alpha[...,None]*op["power"]
            blended=im[roi]*(1-alpha)+np.clip(fixed,0,255)*alpha
            if im is orig:im=im.copy()
            im[roi]=np.clip(blended+.5,0,255).astype(np.uint8)
        return im
