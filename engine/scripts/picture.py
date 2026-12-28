"""Stream one source and a small transition buffer. Work in full-range RGB."""
from __future__ import annotations
import math
import subprocess as sp
import tempfile
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
cv2.setNumThreads(3)

def decoder(path, meta, shot, w, h, fps):
    is_pic=meta["kind"]=="image"
    rate=meta["fps"] or fps
    rate=min(120,max(rate,1))
    vf=[]
    if not is_pic:
        vf+=["setpts=PTS-STARTPTS", f"fps={rate:.8f}:round=near:eof_action=pass"]
    if meta.get("transfer") in ("arib-std-b67","smpte2084"):
        vf += ["zscale=t=linear:npl=100","format=gbrpf32le","zscale=p=bt709",
               "tonemap=tonemap=mobius:desat=1.2","zscale=t=bt709:m=bt709:r=tv","format=yuv444p"]
    ax,ay=shot["anchor"]
    if shot["fit"]=="cover":
        vf+=[f"scale={w}:{h}:force_original_aspect_ratio=increase:force_divisible_by=2:reset_sar=1:flags=lanczos",
             f"crop={w}:{h}:(iw-ow)*{ax}:(ih-oh)*{ay}"]
    else:
        vf+=[f"scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1:flags=lanczos",
             f"pad={w}:{h}:(ow-iw)*{ax}:(oh-ih)*{ay}:black"]
    vf+=["setsar=1","format=rgb24"]
    args=["ffmpeg","-hide_banner","-loglevel","error","-nostdin","-xerror","-threads","2","-filter_threads","2"]
    if not is_pic:
        args+=["-ss",f'{shot["source_in"]:.8f}',"-t",f'{shot["source_out"]-shot["source_in"]:.8f}']
    args+=["-i",str(path),"-map",f'0:{meta["video_index"]}',"-sn","-an","-vf",",".join(vf),
           "-fps_mode","passthrough","-threads","1","-f","rawvideo","-pix_fmt","rgb24","pipe:1"]
    with tempfile.TemporaryFile() as err:
        p=sp.Popen(args,stdout=sp.PIPE,stderr=err,stdin=sp.DEVNULL,
                   creationflags=getattr(sp,"CREATE_NO_WINDOW",0))
        try:
            while True:
                b=p.stdout.read(w*h*3)
                if not b:
                    break
                if len(b)!=w*h*3:
                    raise ValueError(f"{path.name} 有不完整的画面")
                yield np.frombuffer(b,np.uint8).reshape(h,w,3)
            if p.wait()!=0:
                err.seek(0)
                raise ValueError(f'{path.name} 解码失败\n'+err.read().decode("utf-8","replace")[-1200:])
        finally:
            if p.poll() is None:
                p.terminate()
                p.wait()
            p.stdout.close()

class Grade:
    def __init__(self, grade):
        x=np.linspace(0,1,256)
        v=(x-.45)*grade["contrast"]+.45
        v*=2.**grade["exposure"]
        v+=grade["lift"]*(1-x)**2/255 + grade["highlights"]*x**2/255
        wash=(.10+.90*(4*x*(1-x))**.58)*grade["warmth"]
        table=np.stack((v+.067*wash,v+.014*wash,v-.076*wash),-1)
        self.lut=np.clip(np.rint(255*table),0,255).astype(np.uint8).reshape(1,256,3)
        self.same=np.array_equal(self.lut,np.repeat(np.arange(256,dtype=np.uint8)[None,:,None],3,axis=2))
        self.sat=grade["saturation"]
    def __call__(self,frame):
        if not self.same:
            frame=cv2.LUT(frame,self.lut)
        if self.sat!=1:
            gray=cv2.cvtColor(cv2.cvtColor(frame,cv2.COLOR_RGB2GRAY),cv2.COLOR_GRAY2RGB)
            frame=cv2.addWeighted(frame,self.sat,gray,1-self.sat,0)
        return frame

class Motion:
    def __init__(self,w,h):
        self.w=w; self.h=h
        factor=min(1.,720/max(w,h))
        self.small=(max(24,round(w*factor)),max(24,round(h*factor)))
        self.grid=None
        self.impl=cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_FAST)
        self.impl.setFinestScale(0)
    def estimate(self,a,b):
        p,q=[cv2.cvtColor(cv2.resize(im,self.small,interpolation=cv2.INTER_AREA),cv2.COLOR_RGB2GRAY) for im in (a,b)]
        dist=cv2.mean(cv2.absdiff(p,q))[0]
        if dist>28:
            return False # no interpolation over a hard scene change
        if dist<.55:
            return None
        if self.grid is None:
            self.grid=np.stack(np.meshgrid(np.arange(self.w,dtype=np.float32),np.arange(self.h,dtype=np.float32)),-1)
        def flow(x,y):
            m=self.impl.calc(x,y,None)
            m[:,:,0]*=self.w/self.small[0]
            m[:,:,1]*=self.h/self.small[1]
            return cv2.resize(m,(self.w,self.h),interpolation=cv2.INTER_LINEAR)
        return flow(p,q),flow(q,p)
    def tween(self,a,b,alpha,m):
        if m is False:
            return a if alpha<.5 else b
        if m is not None:
            fwd,bwd=m
            left=cv2.scaleAdd(fwd,-alpha,self.grid)
            right=cv2.scaleAdd(bwd,alpha-1,self.grid)
            a=cv2.remap(a,left,None,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101)
            b=cv2.remap(b,right,None,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101)
        return cv2.addWeighted(a,1-alpha,b,alpha,0)

def sample_shot(root,meta,s,plan,motion):
    gen=decoder(root/meta["path"],meta,s,plan["width"],plan["height"],plan["fps"])
    try:
        first=next(gen,None)
        if first is None:
            raise ValueError(f'{s["src"]} 所选区间没有解出画面')
        grade=Grade(s["grade"])
        n=s["frames"]
        if meta["kind"]=="image":
            frame=grade(first)
            for _ in range(n):
                yield frame
            return
        total=(s["source_out"]-s["source_in"])*min(120,max(1,meta["fps"] or plan["fps"]))
        a=first; b=next(gen,None); index=0; maps=None; cached=False
        for i in range(n):
            # Align sampling to frame centres. Clamp only within the final frame.
            pos=max(0,(i+.5)*total/n-.5)
            while pos>=index+1 and b is not None:
                a,b=b,next(gen,None)
                index+=1
                cached=False; maps=None
            alpha=pos-index
            if b is None and alpha>1.50001:
                raise ValueError(f'{s["src"]} 实际可解码帧数不足，请检查原片和入出点。')
            if b is None or alpha<.0001:
                out=a
            elif alpha>.9999:
                out=b
            elif s["interpolation"]=="flow":
                if not cached:
                    maps=motion.estimate(a,b);cached=True
                out=motion.tween(a,b,alpha,maps)
            elif s["interpolation"]=="blend":
                out=cv2.addWeighted(a,1-alpha,b,alpha,0)
            else:
                out=a if alpha<.5 else b
            yield grade(out)
        # Surface errors reported by the decoder at EOF instead of accepting a short clip.
        for _ in gen:
            pass
    finally:
        gen.close()

def ease(f):
    f=min(1,max(0,f))
    return f*f*(3-2*f)

def joined(root,catalog,plan):
    w,h=plan["width"],plan["height"]
    motion=Motion(w,h)
    previous=[]
    shots=plan["shots"]
    for i,shot in enumerate(shots):
        outgoing=shots[i+1]["overlap"] if i+1<len(shots) else 0
        print(f'[{i+1:02}/{len(shots):02}] {shot["src"]}  {shot["label"]}',flush=True)
        later=[]
        for j,frame in enumerate(sample_shot(root,catalog[shot["src"]],shot,plan,motion)):
            if j<shot["overlap"]:
                alpha=ease((j+1)/(shot["overlap"]+1))
                frame=cv2.addWeighted(previous[j],1-alpha,frame,alpha,0)
            if j>=shot["frames"]-outgoing:
                later.append(frame)
            else:
                yield frame
        previous=later

def typeface(name,size):
    location={"serif":["NotoSerifSC-VF.ttf","simsun.ttc","NotoSerifCJK-Regular.ttc"],
              "sans":["msyh.ttc","NotoSansCJK-Regular.ttc"],
              "bold":["msyhbd.ttc","NotoSansCJK-Bold.ttc"]}[name]
    for f in location:
        try:
            face=ImageFont.truetype(f,size)
            if f=="NotoSerifSC-VF.ttf":
                face.set_variation_by_name("Regular")
            return face
        except (OSError,ValueError):
            continue
    raise ValueError("未找到支持中文的字体，请安装微软雅黑或思源宋体。")

class Text:
    """Draw only the small text region; no changes to the source video on disk."""
    def __init__(self,s,w,h):
        self.s=s
        scale=min(w,h)/1080
        fs=max(7,round(s["size"]*scale))
        f=typeface(s["face"],fs)
        gap=s["tracking"]*scale
        rows=s["text"].splitlines()
        pad=max(4,round(14*scale))
        def width(line):
            return sum(f.getlength(c) for c in line)+max(0,len(line)-1)*gap
        box_w=math.ceil(max(width(line) for line in rows))+2*pad+4
        lh=round(fs*1.43)
        box_h=lh*len(rows)+2*pad
        if box_w>w or box_h>h:
            raise ValueError(f'文字超出画幅，请换行或缩小字号 {s["text"]!r}')
        im=Image.new("L",(box_w,box_h))
        pen=ImageDraw.Draw(im)
        for r,line in enumerate(rows):
            x=(box_w-width(line))/2
            for c in line:
                pen.text((round(x),pad+lh*(r+.46)),c,fill=255,font=f,anchor="lm")
                x+=f.getlength(c)+gap
        bbox=im.getbbox()
        if not bbox:
            raise ValueError(f'文字没有可见字形 {s["text"]!r}')
        cx=(bbox[0]+bbox[2])/2;cy=(bbox[1]+bbox[3])/2
        x,y=round(w*s["x"]-cx),round(h*s["y"]-cy)
        if x<0 or y<0 or x+box_w>w or y+box_h>h:
            raise ValueError(f'文字离边缘太近 {s["text"]!r}')
        self.roi=(slice(y,y+box_h),slice(x,x+box_w))
        shadow=im.filter(ImageFilter.MaxFilter(max(3,2*round(scale)+1)))
        shadow=shadow.filter(ImageFilter.GaussianBlur(max(.8,4*scale)))
        self.mask=np.asarray(im,np.float32)[:,:,None]/255
        self.shade=np.roll(np.asarray(shadow,np.float32),max(1,round(2*scale)),axis=0)[:,:,None]*(s["shadow"]/255)
        self.rgb=np.array(list(bytes.fromhex(s["color"][1:])),np.float32)
    def draw(self,im,t):
        s=self.s
        alpha=ease(min(t-s["start"],s["end"]-t)/s["fade"]) if s["fade"] else 1.
        box=im[self.roi]
        a=self.mask*alpha
        box[:]=np.clip(box*(1-self.shade*alpha)*(1-a)+self.rgb*a+.5,0,255).astype(np.uint8)

def make_texts(plan):
    return [Text(t,plan["width"],plan["height"]) for t in plan["text"]]

def sequence(root,catalog,plan):
    overlays=make_texts(plan)
    repair=None
    if plan.get("repairs"):
        from retouch import FrameRepair
        repair=FrameRepair(root,catalog,plan)
    n=plan["frames"]
    for k,im in enumerate(joined(root,catalog,plan)):
        if repair is not None:im=repair(k,im)
        t=(k+.5)/plan["fps"]
        active=[o for o in overlays if o.s["start"]<=t<o.s["end"]]
        if active:
            im=im.copy()
            for o in active:
                o.draw(im,t)
        fade=1
        if k<plan["fade_in"]:
            fade=ease((k+1)/plan["fade_in"])
        if k>=n-plan["fade_out"]:
            fade=ease((n-1-k)/plan["fade_out"])
        if fade<1:
            im=cv2.convertScaleAbs(im,alpha=fade)
        yield im
