"""Project-scoped media references and local, bounded preview caches."""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
import hashlib, json, os, re
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageOps
from spec import FlowError
from catalog import discover, inspect_file, extract
from common import INDEX, read_json, write_json, load_catalog, verify_sources
from scenes import detect

def catalog_of(root):
    return load_catalog(root) if (root/INDEX).exists() else {}

def available(root,item):
    try:
        f=Path(root/item["path"])
        return not item.get("superseded") and f.is_file() and f.stat().st_size==item["bytes"]
    except OSError:
        return False

def thumb_name(item,sec):
    return f'{item["id"]}-{item["sha256"][:12]}-{max(0,round(sec*1000))}.jpg'

def thumb(root,item,sec=None):
    if item["kind"]=="audio":return ""
    if sec is None:sec=item["duration"]*.5
    sec=min(sec,max(0,item["duration"]-1/max(item["fps"],1)))
    name=thumb_name(item,sec)
    folder=root/"缩略图"
    folder.mkdir(exist_ok=True)
    path=folder/name
    if not path.exists():
        img=extract(root/item["path"],sec,512,288,item["video_index"])
        # Keep the source composition and avoid black padding in portrait thumbnails.
        w,h=item["width"],item["height"]
        ratio=min(512/max(w,1),288/max(h,1))
        iw,ih=max(2,round(w*ratio/2)*2),max(2,round(h*ratio/2)*2)
        x,y=(512-iw)//2,(288-ih)//2
        img=img.crop((x,y,x+iw,y+ih))
        img.save(path,quality=87,subsampling=0)
    return name

def listing(root):
    rows=[]
    for m in catalog_of(root).values():
        rows.append({**{k:m.get(k) for k in ("id","name","kind","duration","width","height","acodec","fps","bytes","tags","thumb")},
                     "missing":not available(root,m)})
    return rows

def add(root,sources,recursive=False,progress=lambda *args:None):
    if not sources:raise FlowError("请先选择文件或文件夹。")
    paths=[]
    for s in sources:
        raw=str(s).strip().strip('"')
        if not raw or raw.startswith(("\\\\","//")):raise FlowError("请选择本机文件，不支持网络路径。")
        p=Path(raw).expanduser().resolve()
        if p==Path(p.anchor) or p==Path.home():raise FlowError("请选择具体的素材文件夹。")
        if p.is_dir() and (root.is_relative_to(p) or p==root or p.is_relative_to(root)):
            raise FlowError("不要把工作目录作为素材文件夹，以免把输出再次导入。")
        paths.append(p)
    files=discover(root,paths,"*",recursive)
    library=catalog_of(root)
    hashes={x["sha256"]:x for x in library.values()}
    picked=[];issues=[];ingested=[];relinked=[]
    entries=[]
    with ThreadPoolExecutor(max_workers=2) as pool:
        for j,m in enumerate(pool.map(lambda path:inspect_file(root,path),files)):
            progress(f"读取 {j+1} / {len(files)} · {files[j].name}",(j+1)/(2*len(files)))
            if "error" in m:
                issues.append(dict(file=files[j].name,error=m["error"][:240]));continue
            entries.append(m)
    scanned={m["path"]:m["sha256"] for m in entries}
    for old in library.values():
        if old["path"] in scanned and old["sha256"]!=scanned[old["path"]]:
            old["superseded"]=True
    for j,m in enumerate(entries):
        progress(f"制作缩略图 {j+1} / {len(entries)}",.5+.5*(j+1)/len(entries))
        old=hashes.get(m["sha256"])
        if old:
            if not available(root,old):
                old.update(path=m["path"],name=m["name"],superseded=False)
                relinked.append(old["id"])
            if old["id"] not in picked:picked.append(old["id"])
            continue
        uid=f'M{max([0]+[int(i[1:]) for i in library])+1:03}'
        m.update(id=uid,tags="")
        try:m["thumb"]=thumb(root,m)
        except Exception as err:
            issues.append(dict(file=m["name"],error=str(err)[:240]));continue
        library[uid]=m;hashes[m["sha256"]]=m;picked.append(uid);ingested.append(uid)
    write_json(root/INDEX,dict(schema=1,items=list(library.values()),last_scan_issues=issues))
    return dict(ids=picked,new=ingested,relinked=relinked,issues=issues,assets=listing(root))

def retag(root,uid,tags):
    library=catalog_of(root)
    if uid not in library or not isinstance(tags,str) or len(tags)>200:
        raise FlowError("素材不存在，或标签超过了 200 字。")
    library[uid]["tags"]=tags.strip()
    write_json(root/INDEX,dict(schema=1,items=list(library.values())))
    return listing(root)

def measure(root,name):
    with Image.open(root/"缩略图"/name) as im:
        rgb=np.asarray(im.convert("RGB"))
    gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
    hsv=cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV)
    mid=float(gray.mean())
    sharp=float(cv2.Laplacian(gray,cv2.CV_32F).var())
    saturation=float(hsv[:,:,1].mean())
    well=min(1,max(0,1-abs(mid-123)/136))
    detail=min(1,np.log1p(sharp)/7.4)
    quality=round(float(well*.32+detail*.35+min(1,gray.std()/53)*.33),4)
    avg=rgb.mean((0,1))
    desc=[]
    if mid<48:desc+=["暗光","夜景"]
    elif mid>160:desc+=["明亮"]
    if saturation<30:desc+=["低饱和"]
    if avg[0]>avg[2]*1.16:desc+=["暖色"]
    elif avg[2]>avg[0]*1.15:desc+=["冷色"]
    if avg[1]>max(avg[0],avg[2])*1.07:desc+=["绿色"]
    return dict(luma=round(mid,2),quality=quality,black=bool(np.percentile(gray,98)<15),features=" ".join(desc))

def segment(root,m,a=0,b=None):
    if b is None:b=m["duration"]
    icon=m["thumb"] if a==0 and b==m["duration"] else thumb(root,m,(a+b)/2)
    return dict(src=m["id"],start=round(a,6),end=round(b,6),name=m["name"],kind=m["kind"],
                key=f'{m["id"]}@{round(a*1000)}-{round(b*1000)}',thumb=icon,tags=m.get("tags",""),
                **measure(root,icon))

def split(root,cat,clips,cfg,progress):
    result=[];warnings=[]
    for index,c in enumerate(clips):
        progress("分析 "+c["name"],index/max(1,len(clips)))
        if c["kind"]=="image":
            result.append(c);continue
        m=cat[c["src"]];a,b=c["start"],c["end"]
        if b-a<cfg["minimum"]:
            continue
        key=f'{m["sha256"]}_{round(a*1000)}_{round(b*1000)}_{cfg["threshold"]}'
        cuts=[]
        if cfg["detect"] and (b-a)>2*cfg["minimum"]:
            cache=root/"分析"/(key+".json")
            if cache.exists():cuts=read_json(cache)
            else:
                cuts=detect(root/m["path"],m["video_index"],m["duration"],cfg["threshold"],a,b)
                write_json(cache,cuts)
        intervals=[]
        for left,right in zip([a,*cuts],[*cuts,b]):
            if right-left<max(.05,cfg["minimum"]):continue
            count=int(np.ceil((right-left)/cfg["span"])) if cfg["span"] else 1
            if len(intervals)+count+len(result)>2500:raise FlowError("候选镜头过多，请加大分段上限或先筛选素材。")
            times=np.linspace(left,right,count+1)
            intervals.extend(zip(times[:-1],times[1:]))
        for j,(left,right) in enumerate(intervals):
            progress(f'读取镜头 {j+1} / {len(intervals)} · {c["name"]}',(index+(j+1)/len(intervals))/len(clips))
            try:
                piece=segment(root,m,float(left),float(right))
            except (ValueError,OSError) as err:
                warnings.append(f'{c["name"]} {left:.2f} 秒无法取帧 · {str(err)[:100]}')
                continue
            if not cfg["skipBlack"] or not piece["black"]:result.append(piece)
    if not result:raise FlowError("没有留下可用镜头。请调低最短时长或关闭近黑画面过滤。")
    return result,warnings
