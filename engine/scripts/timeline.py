"""Normalize a human-readable EDL to an exact sequence of output frames."""
from __future__ import annotations
import math
import re
from common import safe_name

def number(x, low, high, label):
    if type(x) not in (int,float) or not math.isfinite(x) or not low<=x<=high:
        raise ValueError(f"{label} 应在 {low} 到 {high} 之间，收到 {x!r}")
    return x

def integer(x,lo,hi,label):
    if type(number(x,lo,hi,label))!=int:
        raise ValueError(f"{label} 应为整数")
    return x

def fields(obj, allowed, context):
    if not isinstance(obj,dict):
        raise ValueError(f"{context} 应是对象")
    unknown=set(obj)-set(allowed.split())
    if unknown:
        raise ValueError(f'{context} 有未识别的字段 {", ".join(sorted(unknown))}')

def get_source(row, catalog, kinds):
    src=row.get("src")
    if not isinstance(src,str) or src not in catalog or catalog[src]["kind"] not in kinds:
        raise ValueError(f"素材编号 {src!r} 不存在或类型不符")
    return catalog[src]

def tone(options):
    ranges={"exposure":(-2,2,0),"contrast":(.5,1.6,1),"saturation":(0,2,1),
            "warmth":(-1,1,0),"lift":(-20,35,0),"highlights":(-50,45,0)}
    fields(options," ".join(ranges),"调色")
    return {k:number(options.get(k,default),lo,hi,k) for k,(lo,hi,default) in ranges.items()}

def timeline(plan,catalog,preview=False):
    fields(plan,"title brief note parent width height fps target_frames shots audio text grade fade_in fade_out fit original interpolation repairs","剪辑方案")
    title=safe_name(plan["title"])
    w=integer(plan.get("width",1920),64,7680,"宽度")
    h=integer(plan.get("height",1080),64,7680,"高度")
    if w%2 or h%2:
        raise ValueError("H.264 画幅宽高都必须是偶数")
    if preview:
        scale=min(1,960/max(w,h))
        w,h=[2*round(x*scale/2) for x in (w,h)]
    fps=integer(plan.get("fps",25),1,120,"帧率")
    entries=plan["shots"]
    if not isinstance(entries,list) or not entries:
        raise ValueError("请至少选择一个镜头")
    shots=[]; cursor=0; used=set(); warnings=[]
    for i,entry in enumerate(entries):
        name=f"镜头 {i+1}"
        fields(entry,"src in out frames overlap label why grade fit anchor original gain_db interpolation",name)
        meta=get_source(entry,catalog,("video","image"))
        uid=meta["id"]; used.add(uid)
        if meta["kind"]=="video":
            start=number(entry.get("in",0),0,meta["duration"],name+" 入点")
            end=number(entry.get("out",meta["duration"]),start+1e-6,meta["duration"]+1e-6,name+" 出点")
            frames=integer(entry.get("frames",round((end-start)*fps)),1,10000000,name+" 帧数")
            speed=(end-start)*fps/frames
            if not 0.1<=speed<=16:
                raise ValueError(f"{name} 变速 {speed:.2f} 倍超出支持范围")
            if speed<.65 or speed>2:
                warnings.append(f"{name} 变速 {speed:.2f} 倍，检查动作和声音。")
            if meta.get("transfer") in ("smpte2084","arib-std-b67"):
                warnings.append(f"{name} 是 HDR，已在输出前转 SDR，请复核高光和肤色。")
        else:
            if "in" in entry or "out" in entry:
                raise ValueError(f"{name} 是图片，只需指定 frames。")
            start=end=speed=0
            frames=integer(entry.get("frames"),1,10000000,name+" 图片帧数")
        overlap=integer(entry.get("overlap",0),0,min(frames-1,2*fps),name+" 叠化帧数")
        if overlap and (not shots or overlap>=shots[-1]["frames"]-shots[-1]["overlap"]):
            raise ValueError(f"{name} 叠化占用了相邻镜头的全部有效画面")
        if overlap==1:
            raise ValueError("叠化至少 2 帧，直接切换请设为 0")
        at=cursor-overlap
        anchor=entry.get("anchor",[.5,.5])
        if not isinstance(anchor,list) or len(anchor)!=2:
            raise ValueError(f"{name} anchor 应含两个坐标")
        for x in anchor:
            number(x,0,1,"构图锚点")
        fit=entry.get("fit",plan.get("fit","contain"))
        if fit not in ("cover","contain"):
            raise ValueError("fit 仅支持 cover 或 contain")
        interp=entry.get("interpolation",plan.get("interpolation","nearest"))
        if interp not in ("nearest","blend","flow"):
            raise ValueError("interpolation 可选 nearest、blend、flow")
        keep=entry.get("original",plan.get("original",True))
        if type(keep) is not bool:
            raise ValueError("original 必须为 true 或 false")
        if keep and not meta.get("acodec") and "original" in entry:
            raise ValueError(f"{name} 原片没有可保留的音轨")
        gain=number(entry.get("gain_db",0),-80,24,name+" 原声音量")
        grade=tone({**plan.get("grade",{}),**entry.get("grade",{})})
        cursor=at+frames
        shots.append(dict(src=uid,label=str(entry.get("label") or meta["name"]),why=str(entry.get("why","")),
                          start=at,stop=cursor,frames=frames,overlap=overlap,source_in=start,source_out=end,
                          speed=speed,anchor=anchor,fit=fit,grade=grade,interpolation=interp,
                          original=bool(keep and meta.get("acodec")),gain_db=gain))
    if "target_frames" in plan and plan["target_frames"]!=cursor:
        raise ValueError(f'时间线实际 {cursor} 帧，与计划 {plan["target_frames"]} 帧不符。叠化会扣除重叠帧数。')
    length=cursor/fps
    fi=integer(plan.get("fade_in",0),0,cursor,"总淡入帧数")
    fo=integer(plan.get("fade_out",0),0,cursor-fi,"总淡出帧数")
    tracks=[]
    for i,s in enumerate(shots):
        if not s["original"]:
            continue
        d=s["frames"]/fps
        fade1=max(.02,s["overlap"]/fps)
        fade2=max(.02,shots[i+1]["overlap"]/fps if i+1<len(shots) else 0)
        tracks.append(dict(src=s["src"],start=s["start"]/fps,source_in=s["source_in"],
                          source_out=s["source_out"],speed=s["speed"],duration=d,gain_db=s["gain_db"],
                          fade_in=min(fade1,d/2),fade_out=min(fade2,d/2),role="原声"))
    for track in plan.get("audio",[]):
        fields(track,"src start in out gain_db fade_in fade_out role","声音轨")
        meta=get_source(track,catalog,("audio","video"))
        if not meta["acodec"]:
            raise ValueError(f'{meta["id"]} 没有音轨')
        uid=meta["id"]; used.add(uid)
        cap=meta["audio_duration"] or meta["duration"]
        start=number(track.get("start",0),0,length-.001,"声音开始位置")
        tin=number(track.get("in",0),0,cap-.001,"声音入点")
        tout=number(track.get("out",min(cap,tin+length-start)),tin+.001,cap+.00001,"声音出点")
        d=tout-tin
        if start+d>length+.00001:
            raise ValueError("音频越过影片结尾。请缩短声音出点或修改起始位置。")
        fade_in=number(track.get("fade_in",min(.02,d*.2)),0,d,"声音淡入")
        fade_out=number(track.get("fade_out",min(.12,d*.2)),0,d,"声音淡出")
        if fade_in+fade_out>d+1e-7:
            raise ValueError("同一声音轨的淡入淡出总长超过可用区间")
        tracks.append(dict(src=uid,start=start,source_in=tin,source_out=tout,speed=1,duration=d,
                           gain_db=number(track.get("gain_db",0),-80,24,"音量"),
                           fade_in=fade_in,fade_out=fade_out,role=str(track.get("role","配乐"))))
    text=[]
    for t in plan.get("text",[]):
        fields(t,"text start end x y size tracking fade color face role shadow","画面文字")
        if not isinstance(t.get("text"),str) or not t["text"].strip() or len(t["text"])>500:
            raise ValueError("画面文字为空或过长")
        a=number(t["start"],0,length-1/fps+1e-7,"文字起点")
        b=number(t["end"],a+1/fps-1e-7,length+1e-7,"文字终点")
        face=t.get("face","sans"); role=t.get("role","subtitle")
        if face not in ("serif","sans","bold") or role not in ("title","subtitle"):
            raise ValueError("请检查文字的 face 和 role")
        color=t.get("color","#fffaf0")
        if not isinstance(color,str) or not re.fullmatch(r"#[0-9A-Fa-f]{6}",color):
            raise ValueError("文字颜色应为 #RRGGBB")
        text.append(dict(text=t["text"],start=a,end=b,face=face,role=role,color=color,
                         x=number(t.get("x",.5),0,1,"文字位置 x"),y=number(t.get("y",.87),0,1,"文字位置 y"),
                         size=number(t.get("size",48),10,480,"字号"),
                         tracking=number(t.get("tracking",0),0,180,"字距"),
                         shadow=number(t.get("shadow",.72),0,1,"阴影"),
                         fade=number(t.get("fade",0),0,(b-a)/2+1e-6,"文字渐变")))
    repairs=[]
    if plan.get("repairs"):
        from pathlib import Path
        import sys
        studio=Path(__file__).resolve().parents[4]/"视频工作流"/"studio"
        if str(studio) not in sys.path:sys.path.insert(0,str(studio))
        from retouch import compile_ops
        repairs=compile_ops(plan["repairs"],catalog,fps,cursor,used)
    return dict(title=title,brief=str(plan.get("brief","")),note=str(plan.get("note","")),parent=plan.get("parent"),
                width=w,height=h,fps=fps,frames=cursor,duration=length,fade_in=fi,fade_out=fo,shots=shots,
                tracks=tracks,text=text,used=sorted(used),warnings=warnings,**({"repairs":repairs} if repairs else {}))
