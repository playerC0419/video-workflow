"""Read-only ingest, exact source identity, visual boards and time-labelled extracts."""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import io
import subprocess
from PIL import Image, ImageDraw, ImageFont
from common import (SUPPORTED, EDITS, INDEX, SHEET, VERSIONS, digest, ff, load_catalog,
                    natural, probe, relative, timecode, write_json, verify_sources)

def font(size, bold=False):
    names = ["msyhbd.ttc" if bold else "msyh.ttc", "NotoSansCJK-Regular.ttc", "DejaVuSans.ttf"]
    for f in names:
        try:
            return ImageFont.truetype(f,size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)

def extract(path, t, width=448, height=252, video_index=None):
    sel = f"0:{video_index}" if video_index is not None else "0:V:0"
    args = (["-ss",f"{t:.6f}"] if t>0 else []) + ["-threads","2","-i",str(path),"-map",sel,
            "-an","-sn","-frames:v","1","-vf",
            f"scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1:flags=area,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=0x111316",
            "-threads","1","-c:v","mjpeg","-q:v","2","-f","image2pipe","pipe:1"]
    raw = ff(*args,binary=True,timeout=120)
    if not raw:
        raise ValueError(f"在 {timecode(t)} 没有取得画面")
    with Image.open(io.BytesIO(raw)) as im:
        return im.convert("RGB")

def select_times(d, fps=25, count=3, start=0):
    if d <= 0 or count==1:
        return [start + d/2]
    margin = min(0.10*d, 0.20)
    hi = max(0,d-max(margin,1.1/max(1,fps)))
    lo = min(margin,hi)
    return [round(start+lo+(hi-lo)*i/(count-1),6) for i in range(count)]

def fit_label(draw, label, f, w):
    if draw.textlength(label,font=f)<=w:
        return label
    while label and draw.textlength(label+"…",font=f)>w:
        label=label[:-1]
    return label+"…"

def draw_sheet(cells, label, path, *, cols=3, width=448, height=252):
    gap,margin,head,foot=12,24,72,47
    rows=(len(cells)+cols-1)//cols
    board=Image.new("RGB",(margin*2+cols*width+(cols-1)*gap,head+rows*(height+foot)+10),"#101317")
    dr=ImageDraw.Draw(board)
    main,small,tag=font(24,True),font(16),font(16,True)
    dr.text((margin,19),fit_label(dr,label,main,board.width-2*margin),font=main,fill="#f7f4ec")
    for n,(pic,uid,detail) in enumerate(cells):
        x=margin+n%cols*(width+gap)
        y=head+n//cols*(height+foot)
        if pic:
            board.paste(pic,(x,y))
        elif uid:
            dr.rectangle((x,y,x+width-1,y+height-1),fill="#23262b")
            dr.text((x+18,y+height//2-12),detail,font=main,fill="#bdc5cc")
        else:
            continue
        dr.text((x,y+9+height),uid,font=tag,fill="#f5be88")
        offset=round(dr.textlength(uid,font=tag))+14
        dr.text((x+offset,y+9+height),fit_label(dr,detail,small,width-offset),font=small,fill="#d4d7d9")
    path.parent.mkdir(parents=True,exist_ok=True)
    board.save(path,quality=91,subsampling=0)

def discover(root, sources, pattern, recursive):
    rejected=[(root/x).resolve() for x in (EDITS,VERSIONS,SHEET)]
    out=set()
    for src in sources:
        src=Path(src).expanduser().resolve()
        if not src.exists():
            raise ValueError(f"素材路径不存在 {src}")
        if src.is_file():
            if src.suffix.lower() not in SUPPORTED:
                raise ValueError(f"暂未支持这种文件 {src.name}")
            out.add(src)
            continue
        for p in (src.rglob(pattern) if recursive else src.glob(pattern)):
            if p.suffix.lower() not in SUPPORTED or not p.is_file() or p.is_symlink():
                continue
            p=p.resolve()
            if p.is_relative_to(src) and not any(p.is_relative_to(d) for d in rejected):
                out.add(p)
    if not out:
        raise ValueError("没有找到支持的素材，请检查文件夹、筛选条件或子文件夹选项。")
    return sorted(out,key=natural)

def inspect_file(root, path):
    try:
        stat=path.stat()
        fp=digest(path)
        data=probe(path)
        if data["kind"]!="audio":
            extract(path, 0, 160,90, data["video_index"])
        if (path.stat().st_size,path.stat().st_mtime_ns)!=(stat.st_size,stat.st_mtime_ns):
            raise ValueError("扫描中素材发生变化")
        return dict(path=relative(path,root),name=path.name,bytes=stat.st_size,sha256=fp,**data)
    except (OSError,ValueError,subprocess.TimeoutExpired) as exc:
        return {"file":str(path),"error":str(exc)}

def make_item_row(root, item):
    uid=item["id"]
    labels=[item["name"], f'{item["width"]} × {item["height"]}',f'{item["duration"]:.2f} s']
    if item["kind"]=="image":
        labels[0]+="   ·   "+labels[1]
    cells=[]
    for i,t in enumerate(select_times(item["duration"],item["fps"])):
        try:
            pic=extract(root/item["path"],t,video_index=item["video_index"])
        except ValueError as exc:
            if "没有取得画面" not in str(exc):
                raise
            pic=extract(root/item["path"],max(0,t-0.25),video_index=item["video_index"])
            t=max(0,t-0.25)
        cells.append((pic,uid,labels[i]+"   ·   "+timecode(t)))
    return cells

def ingest(root, sources, *, pattern="*",recursive=False,brief=None):
    files=discover(root,sources,pattern,recursive)
    root.mkdir(exist_ok=True,parents=True)
    if brief and (root/"想法.md").exists() and (root/"想法.md").read_text(encoding="utf-8").strip()!=brief.strip():
        raise ValueError("项目已有创作想法，请另存项目或把修改写进新版剪辑记录。")
    existing=load_catalog(root) if (root/INDEX).is_file() else {}
    by_hash={item["sha256"]:item for item in existing.values()}
    new=[]; issues=[]; duplicates=[]; rebound=[]; current={}
    with ThreadPoolExecutor(max_workers=2) as pool:
        for row in pool.map(lambda p:inspect_file(root,p),files):
            if row.get("error"):
                issues.append(row)
                current[relative(Path(row["file"]),root)]=None
                continue
            current[row["path"]]=row["sha256"]
            prev=by_hash.get(row["sha256"])
            if prev:
                if (not (root/prev["path"]).is_file() or
                        (prev.get("superseded") and prev["path"] not in current) or
                        current.get(prev["path"],prev["sha256"])!=prev["sha256"]):
                    prev.update(path=row["path"],name=row["name"])
                    rebound.append(prev["id"])
                elif prev["path"]!=row["path"]:
                    duplicates.append({"path":row["path"],"same_as":prev["id"]})
                continue
            uid=f"M{1+len(existing):03}"
            item={"id":uid,**row}
            existing[uid]=item
            by_hash[row["sha256"]]=item
            new.append(uid)
    if not existing:
        write_json(root/"扫描异常.json",issues)
        raise ValueError("没有可用的素材。"+issues[0]["error"])
    (root/EDITS).mkdir(exist_ok=True)
    (root/SHEET).mkdir(exist_ok=True)
    if brief:
        (root/"想法.md").write_text(brief.strip()+"\n",encoding="utf-8")
    for item in existing.values():
        if item["path"] in current:
            if current[item["path"]]!=item["sha256"]:
                item["superseded"]=True
            else:
                item.pop("superseded",None)
    unavailable=[v["id"] for v in existing.values() if v.get("superseded") or not (root/v["path"]).is_file()]
    write_json(root/INDEX,dict(schema=1,items=list(existing.values()),last_scan_issues=issues,duplicates=duplicates))
    pages=[]
    rows=[i for i in existing.values() if i["kind"]!="audio" and i["id"] not in unavailable]
    with ThreadPoolExecutor(max_workers=2) as pool:
        groups=[]; group=[]; slots=0
        for item in rows:
            cost=1 if item["kind"]=="image" else 3
            if slots+cost>12 or (slots%3 and cost==3):
                groups.append(group);group=[];slots=0
            group.append(item); slots+=cost
        if group:groups.append(group)
        for page,group in enumerate(groups,1):
            path=root/SHEET/f'{group[0]["id"]}-{group[-1]["id"]}.jpg'
            if not path.is_file() or any(i["id"] in new+rebound for i in group):
                grid=[]
                for row in pool.map(lambda a:make_item_row(root,a),group):
                    grid.extend(row)
                draw_sheet(grid,f"{root.name}     /     素材预览      {page:02}",path,cols=min(3,len(grid)))
            pages.append(path.name)
    write_json(root/SHEET/"目录.json",pages)
    return dict(total=len(existing),new=new,rebound=rebound,issues=issues,duplicates=duplicates,boards=pages,
                missing=unavailable)

def details(root, uid, start=0, end=None, interval=2.0):
    item=load_catalog(root).get(uid)
    if not item or item["kind"]!="video":
        raise ValueError("请指定有效视频编号")
    verify_sources(root,{uid:item},[uid])
    end=item["duration"] if end is None else end
    if not (0<=start<end<=item["duration"] and interval>0):
        raise ValueError("抽帧区间或间隔无效")
    t=start
    sample=[]
    while t<end-1e-6:
        if t>item["duration"]-.98/max(item["fps"],1) and sample:
            break
        sample.append(round(t,6))
        t+=interval
        if len(sample)>600:
            raise ValueError("单次超过 600 张，请按区间拆分或加大抽帧间隔。")
    out=[]
    with ThreadPoolExecutor(max_workers=2) as pool:
        for i in range(0,len(sample),12):
            times=sample[i:i+12]
            def grab(t):
                return extract(root/item["path"],t,video_index=item["video_index"]),uid,timecode(t)
            cells=list(pool.map(grab,times))
            path=root/SHEET/f"{uid}_{round(times[0]*1000):09}_{round(interval*1000)}.jpg"
            draw_sheet(cells,f'{uid}    /    {item["name"]}    /    {timecode(times[0])}',path)
            out.append(str(path))
    return out
