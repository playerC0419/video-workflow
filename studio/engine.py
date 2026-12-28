"""Execute the connected dependency graph, then compile a frame-accurate cut-video recipe."""
from __future__ import annotations
import hashlib, json, re, math, time
from pathlib import Path
from copy import deepcopy
from spec import FlowError, TYPES, order, clean
from director import explain, filter_pool, LOOKS, arrange
from library import catalog_of,available,segment,split
from common import safe_name, verify_sources, write_json, read_json, EDITS, VERSIONS
from timeline import timeline

def signature(data):
    return hashlib.sha256(json.dumps(data,sort_keys=True,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()).hexdigest()[:24]
def length(plan):
    return round(sum(s["sec"]-s.get("overlap",0) for s in plan["shots"]),6)
def clean_overlaps(seq):
    for i,s in enumerate(seq):
        s["overlap"]=max(0,min(s.get("overlap",0),s["sec"]*.45,seq[i-1]["sec"]*.45)) if i else 0

def review_messages(flags):
    notices=[]
    for flag in flags:
        freeze=re.match(r"freeze_start:\s*([0-9.]+)",flag)
        black=re.match(r"black_start:\s*([0-9.]+)",flag)
        if freeze:
            notices.append(f"从第 {float(freeze[1]):.2f} 秒起有静止画面。如果是照片或有意停留，可以忽略。")
        elif black:
            notices.append(f"第 {float(black[1]):.2f} 秒附近画面接近全黑，请确认是不是预期的暗场。")
        elif not flag.startswith(("freeze_duration:","freeze_end:")):notices.append(flag)
    return notices
def sync_payload(plan):
    total=length(plan)
    plan["fadeIn"]=min(plan["fadeIn"],total/2)
    plan["fadeOut"]=min(plan["fadeOut"],total/2)
    plan["text"]=[{**t,"end":min(t["end"],total),"fade":min(t["fade"],max(0,(min(total,t["end"])-t["start"])*.5))}
                  for t in plan["text"] if t["start"]<total-.04]
    plan["audio"]=[{**t,"out":min(t["out"],t["in"]+total-t["start"])} for t in plan["audio"] if t["start"]<total-.01]
    for a in plan["audio"]:
        a["fade_out"]=min(a["fade_out"],(a["out"]-a["in"])*.5)
        a["fade_in"]=min(a["fade_in"],(a["out"]-a["in"])*.5)

def srt(text):
    def stamp(x):
        h,m,sec,ms=re.split("[:,.]",x)
        return int(h)*3600+int(m)*60+int(sec)+int(ms.ljust(3,"0")[:3])/1000
    result=[]
    for chunk in re.split(r"\n\s*\n",text.replace("\r","").strip()):
        pattern=r"(\d+:\d\d:\d\d[,.]\d{1,3})\s*-->\s*(\d+:\d\d:\d\d[,.]\d{1,3})[^\n]*\n(.+)"
        m=re.search(pattern,chunk,re.S)
        if not m:raise FlowError("字幕时间码无效，请粘贴标准 SRT 内容。")
        a,b=stamp(m[1]),stamp(m[2])
        if b<=a:raise FlowError("字幕结束时间应晚于开始时间。")
        result.append((a,b,m[3].strip()))
    return result

def edit(plan,settings,cat):
    old=plan["shots"]
    if not settings["edits"]:return plan
    if settings["base"]!=signature(old):
        raise FlowError("上游分镜有变化。请在分镜微调节点重载上游后重新确认调整。")
    selected=[]
    for row in settings["edits"]:
        j=row.get("index")
        if "candidate" in row:
            key=row["candidate"]
            if not isinstance(key,str) or key not in plan.get("choices",{}):
                raise FlowError("手动添加的候选镜头已变动，请在分镜微调节点重载上游。")
            s=deepcopy(plan["choices"][key])
        else:
            if type(j)!=int or not 0<=j<len(old):raise FlowError("微调中的原始镜头编号已失效。")
            s=deepcopy(old[j])
        meta=cat[s["src"]]
        sec=row.get("sec",s["sec"])
        if type(sec) not in (int,float) or not .04<=sec<=86400:
            raise FlowError("镜头时长应至少为 0.04 秒。")
        if meta["kind"]=="video":
            tin=row.get("start",s["start"]);tout=row.get("end",s["end"])
            if type(tin) not in (float,int) or type(tout) not in (float,int) or not 0<=tin<tout<=meta["duration"]+.000001:
                raise FlowError(f'{s["label"]} 的入出点超出素材区间。')
            if not .1<=(tout-tin)/sec<=16:raise FlowError("片段变速超出支持范围。")
            s.update(start=tin,end=tout)
        s.update(sec=sec,original=bool(row.get("original",s["original"])),
                 label=str(row.get("label") or s["label"])[:80],why="手动调整 · "+s["why"])
        selected.append(s)
    plan["shots"]=selected
    clean_overlaps(selected)
    return plan

def transform(kind,v,c,cat):
    messages=[]
    if kind=="concat":
        a,b=[deepcopy(v[k]) for k in c["order"]]
        a.pop("choices",None)
        offset=length(a)
        if (a.get("repairs") or b.get("repairs")) and a["shape"]!=b["shape"]:
            raise FlowError("两段画幅不同，请统一画幅后再定位精修区域。")
        if b.get("repairs"):a.setdefault("repairs",[]).extend({**r,"at":r["at"]+offset} for r in b["repairs"])
        a["shots"].extend(b["shots"])
        a["audio"].extend({**r,"start":r["start"]+offset} for r in b["audio"])
        a["text"].extend({**r,"start":r["start"]+offset,"end":r["end"]+offset} for r in b["text"])
        a["brief"]=" · ".join(t for t in [a["brief"],b["brief"]] if t)
        a["fadeOut"]=b["fadeOut"]
        if a["shape"]!=b["shape"]:messages.append("两段比例不同，按首段画幅拼接。")
        return a,messages
    plan=deepcopy(v["plan"])
    shots=plan["shots"]
    if plan.get("repairs") and (kind in ("pace","frame") or kind=="edit" and c["edits"]):
        raise FlowError("请把精修节点放到节奏、构图和分镜微调之后，避免时间或选区偏移。")
    if kind=="edit":
        if c["edits"] and (plan["audio"] or plan["text"]):messages.append("已编辑画面，文字与声音保留绝对时间。需要跟随镜头请将它们放在微调节点之后。")
        edit(plan,c,cat)
    elif kind=="pace":
        before=length(plan)
        for s in shots:
            s["sec"]=max(.04,s["sec"]/c["speed"]);s["overlap"]=c["overlap"];s["motion"]=c["motion"]
        clean_overlaps(shots)
        if c["overlap"] and any(s["overlap"]<c["overlap"]-.0001 for s in shots[1:]):messages.append("短镜头的叠化已缩短，给相邻镜头保留独立画面。")
        factor=length(plan)/before
        for t in plan["text"]:
            for k in ("start","end","fade"):t[k]*=factor
        if plan["audio"]:messages.append("外接音频按原速播放，跟随新片长裁尾。需要精确对齐时请将混音置于节奏之后。")
        plan.update(fadeIn=c["fadeIn"],fadeOut=c["fadeOut"])
    elif kind=="grade":
        for s in shots:
            g=s["grade"].copy()
            if c["look"]!="natural":
                g={**LOOKS[c["look"]]}
            clamp=lambda x,l,h:max(l,min(h,x))
            g.update(saturation=clamp(g.get("saturation",1)*c["sat"],0,2),
                     contrast=clamp(g.get("contrast",1)*c["contrast"],.5,1.6),
                     warmth=clamp(g.get("warmth",0)+c["warmth"],-1,1),
                     exposure=clamp(g.get("exposure",0)+c["exposure"],-2,2))
            s["grade"]=g
    elif kind=="frame":
        if c["ratio"]!="auto":plan["shape"]=c["ratio"]
        for s in shots:s.update(fit=c["fit"],anchor=[c["x"],c["y"]])
    elif kind=="words":
        total=length(plan)
        caption=c["caption"].strip()
        if not caption:messages.append("暂未填写文字，当前没有添加字幕。")
        else:
            if c["kind"]=="srt":segments=srt(caption)
            else:
                start={"intro":0,"outro":max(0,total-c["duration"]),"custom":c["at"]}[c["kind"]]
                segments=[(start,start+c["duration"],caption)]
            for a,b,line in segments:
                if a>=total-.04:
                    messages.append("有文字位于影片结束之后，未显示。");continue
                plan["text"].append(dict(text=line,start=a,end=min(b,total),role="title" if c["kind"] in ("intro","outro") else "subtitle",
                                         size=c["size"],face=c["face"],y=c["y"],color=c["color"],fade=c["fade"]))
    elif kind=="mix":
        for s in shots:
            if c["mute"]:s["original"]=False
            s["gain_db"]=c["original"]
        if "music" in v:
            tr=v["music"];d=min(length(plan)-c["delay"],tr["available"])
            if d<.01:raise FlowError("外接声音起点超出了影片长度。")
            plan["audio"].append({"src":tr["id"],"start":c["delay"],"in":tr["start"],"out":tr["start"]+d,
                                  "fade_in":min(d/2,.04),"fade_out":min(d/2,c["fade"]),"gain_db":c["gain"],"role":"外接音轨"})
            if d<length(plan)-c["delay"]-.04:messages.append("外接音源短于影片，已保留自然结束，没有循环。")
    # Candidates belong to the arrange output. Later operations have different timing and look.
    plan.pop("choices",None)
    sync_payload(plan)
    return plan,list(dict.fromkeys(messages))

def recipe(plan,cat,project,cfg):
    fps=cfg["fps"];size=int(cfg["size"])
    if fps=="auto":
        source_fps=plan.get("referenceFps") or cat[plan["shots"][0]["src"]].get("fps") or 25
        fps=max(1,min(120,round(source_fps)))
    else:fps=int(fps)
    a,b=[int(v) for v in plan["shape"].split(":")]
    w,h=[round(size*q/min(a,b)/2)*2 for q in (a,b)]
    items=[];elapsed=0;source_frames=0
    for j,s in enumerate(plan["shots"]):
        meta=cat[s["src"]]; elapsed+=s["sec"]
        f=max(1,round(elapsed*fps)-source_frames)
        source_frames+=f
        overlap=0
        if j:
            prev=items[-1];overlap=min(round(s["overlap"]*fps),f-1,prev["frames"]-prev.get("overlap",0)-1)
            if overlap<2:overlap=0
        p=dict(src=s["src"],frames=f,label=s["label"],why=s["why"],overlap=overlap,fit=s["fit"],anchor=s["anchor"],
               interpolation=s["motion"],grade=s["grade"],original=bool(s["original"] and meta["acodec"]),gain_db=s["gain_db"])
        if meta["kind"]=="video":p.update({"in":s["start"],"out":s["end"]})
        items.append(p)
    n=sum(x["frames"]-x["overlap"] for x in items);duration=n/fps
    texts=[]
    for t in plan["text"]:
        end=min(duration,t["end"]);a=t["start"]
        if end-a>=1/fps-1e-7:texts.append({**t,"end":end,"fade":min((end-a)*.5,t["fade"])})
    tracks=[]
    for track in plan["audio"]:
        d=min(duration-track["start"],track["out"]-track["in"])
        if d>=.01:tracks.append({**track,"out":track["in"]+d,"fade_in":min(track["fade_in"],d/2),"fade_out":min(track["fade_out"],d/2)})
    return dict(title=safe_name(cfg["title"].strip() or project),brief=plan["brief"],note=plan["method"],
                width=w,height=h,fps=fps,shots=items,fade_in=min(n//2,round(plan["fadeIn"]*fps)),
                fade_out=min(n//2,round(plan["fadeOut"]*fps)),audio=tracks,text=texts,target_frames=n,
                **({"repairs":plan["repairs"]} if plan.get("repairs") else {}))

def describe(output,value,cat):
    if output in ("guide","matches"):
        from reference import public_record
        return public_record(output,value)
    if output=="clips":
        return dict(type=output,summary=f"{len(value)} 个候选",clips=value[:400],total=len(value))
    if output=="sound":
        return dict(type=output,summary=f'{value["available"]:.1f} 秒',name=cat[value["id"]]["name"])
    if output=="intent":
        return dict(type=output,summary=f'{len(value["cues"])} 条画面线索' if value["cues"] else "节奏与画幅",idea=value)
    seconds=length(value)
    return dict(type=output,summary=f'{len(value["shots"])} 镜 · {seconds:.2f} 秒',shots=value["shots"],
                shape=value["shape"],seconds=seconds,method=value["method"],cues=value.get("cues",[]),
                text=value["text"],music=value["audio"],base=signature(value["shots"]),
                alignment=alignment(value),repairs=value.get("repairs",[]))

def alignment(value):
    return signature([value["shape"],[[s[k] for k in ("src","start","end","sec","fit","anchor","overlap")] for s in value["shots"]]])

def execute(root,graph,target,project,report=lambda *args:None,mode="plan",version=None):
    graph=clean(graph)
    if mode not in ("plan","preview","export"):raise FlowError("运行模式无效")
    steps=order(graph,target)
    if not steps:raise FlowError("请从节点库添加输入和输出。")
    output=steps[-1][0]
    if mode=="export" and output["type"]!="out":raise FlowError("请先连接并选择一个导出节点。")
    if mode=="preview" and TYPES[output["type"]]["output"] not in ("plan","result"):
        raise FlowError("此节点只有素材或想法，请从编排分镜或下游节点预览。",target)
    cat=catalog_of(root)
    calculated={};records={};warnings=[]
    nsteps=len(steps)
    for j,(node,wires) in enumerate(steps):
        key=node["id"];kind=node["type"];cfg=node["config"]
        name=node.get("label") or TYPES[kind]["name"];out=TYPES[kind]["output"]
        def progress(msg,p=0.):
            report(key,msg,min(1,(j+p)/nsteps)*(.45 if mode!="plan" else 1),None)
        progress("运行 "+name)
        local=[]
        v={k:calculated[up] for k,up in wires.items()}
        try:
            if node.get("bypass"):value=next(iter(v.values()))
            elif kind=="media":
                if not cfg["ids"]:raise FlowError("请选择素材，或把文件拖到导入素材节点。")
                ids=list(dict.fromkeys(cfg["ids"]))
                if any(uid not in cat or cat[uid]["kind"]=="audio" for uid in ids):raise FlowError("有素材不属于该项目，请重新选择视频或照片。")
                for uid in ids:
                    if not available(root,cat[uid]):raise FlowError(f'{cat[uid]["name"]} 不在原路径，请在项目中重新添加。')
                value=[segment(root,cat[i]) for i in ids]
            elif kind=="sound":
                m=cat.get(cfg["id"])
                if m is None or not m["acodec"] or not available(root,m):raise FlowError("请为音频节点选择有声音的文件。")
                d=m["audio_duration"]-cfg["start"]
                if d<.01:raise FlowError("所选入点超出音源长度。")
                value=dict(id=m["id"],start=cfg["start"],available=d)
            elif kind=="reference":
                from reference import analyze
                value,local=analyze(root,cat,cfg,progress)
            elif kind=="seek":
                from reference import search
                value,local=search(root,v["guide"],v.get("clips",[]),cfg,cat,progress)
            elif kind=="conform":
                from reference import conform
                value,local=conform(root,v["matches"],cfg,cat,progress)
            elif kind=="repair":
                import retouch
                value=deepcopy(v["plan"])
                value.pop("choices",None)
                op,local=retouch.configure(cfg,alignment(value),cat,length(value))
                value.setdefault("repairs",[]).append(op)
            elif kind=="idea":value=explain(cfg)
            elif kind=="split":value,local=split(root,cat,v["clips"],cfg,progress)
            elif kind=="select":value=filter_pool(v["clips"],cfg)
            elif kind=="pool":
                value=v["a"]+v["b"]
                if cfg["unique"]:value=list({m["key"]:m for m in value}.values())
                if len(value)>5000:raise FlowError("合并后片段过多，请增加筛选。")
            elif kind=="arrange":
                value,local=arrange(root,v["clips"],v.get("idea",explain({})),cfg,cat,progress)
                if cfg["sourceShape"]:
                    from fractions import Fraction
                    source=cat[value["shots"][0]["src"]]
                    ratio=Fraction(source["width"],source["height"]).limit_denominator(1000)
                    if not .25<=float(ratio)<=4:raise FlowError("首镜画幅过于狭长，请关闭跟随原比例并指定构图。")
                    value["shape"]=f"{ratio.numerator}:{ratio.denominator}"
            elif kind=="out":value=v["plan"]
            else:value,local=transform(kind,v,cfg,cat)
            if out in ("plan","result") and len(value["shots"])>2500:raise FlowError("时间线过长，请分段处理。")
            record=describe(out,value,cat)
            if kind=="arrange" and value.get("choices"):
                record["choices"]=[{k:s[k] for k in ("src","key","label","start","end","sec","original","thumb")}
                                   for s in value["choices"].values()]
            record["warnings"]=list(dict.fromkeys(local))[:25]
            if node.get("bypass"):record["summary"]="已旁路"
            records[key]=record
            calculated[key]=value
            warnings.extend(record["warnings"])
            report(key,name+" · "+record["summary"],(j+1)/nsteps*(.45 if mode!="plan" else 1),record)
        except (TypeError,KeyError,OSError,ValueError,RuntimeError,IndexError) as exc:
            raise FlowError(str(exc),key) from exc
    import sys
    if "vision" in sys.modules:sys.modules["vision"].release()
    result=dict(target=target,mode=mode,nodes=records,warnings=list(dict.fromkeys(warnings)))
    if any(node["type"]=="conform" for node,_ in steps):
        from library import listing
        result["assets"]=listing(root)
    if TYPES[output["type"]]["output"] not in ("plan","result"):return result
    settings=output["config"] if output["type"]=="out" else TYPES["out"]["defaults"]
    if output["type"]!="out":
        paths={target}
        for _ in graph["nodes"]:
            following=paths|{e["to"] for e in graph["edges"] if e["from"] in paths}
            if following==paths:break
            paths=following
        sinks=[n["config"] for n in graph["nodes"] if n["id"] in paths and n["type"]=="out"]
        if len(sinks)==1:settings={**settings,"fps":sinks[0]["fps"],"size":sinks[0]["size"]}
    try:
        rec=recipe(calculated[target],cat,project,settings)
        tl=timeline(rec,cat,preview=mode=="preview")
        from picture import make_texts
        make_texts(tl)
        final=records[target]
        for entry,row in zip(final["shots"],tl["shots"]):
            entry["at"]=row["start"]/tl["fps"]
            entry["until"]=row["stop"]/tl["fps"]
        final.update(seconds=tl["duration"],width=tl["width"],height=tl["height"],fps=tl["fps"],tracks=len(tl["tracks"]))
        if tl.get("repairs"):final["repairs"]=tl["repairs"]
        result["warnings"]+=tl["warnings"]
        result["recipe"]=rec
        if mode=="plan":return result
        if not version:raise FlowError("缺少运行版本号。")
        safe_name(version)
        path=root/EDITS/(version+".json")
        if path.exists():raise FlowError("已存在同名版本，请重新运行。")
        write_json(path,rec)
        from export import build
        def render_progress(n,total):
            report(target,f"渲染 {n} / {total} 帧" if n<total else "正在解码质检和整理审片材料",.46+.48*n/max(total,1),None)
        report(target,"核对原始素材",.46,None)
        artifact=build(root,version,preview=mode=="preview",progress=render_progress)
        tag=artifact["version"]
        from stock import credits
        credit=credits(cat,rec)
        if credit:
            (root/VERSIONS/tag/"来源与署名.txt").write_text(credit,encoding="utf-8-sig")
            final["credits"]=True
        reportdata=read_json(root/VERSIONS/tag/"质检.json")
        if rec.get("repairs"):
            result["warnings"]+=list(set(read_json(root/VERSIONS/tag/"时间线.json")["warnings"])-set(tl["warnings"]))
        result.update(tag=tag,file=Path(artifact["file"]).name,quality=reportdata)
        result["warnings"]+=review_messages(reportdata["review_flags"])
        return result
    except (TypeError,KeyError,OSError,ValueError,RuntimeError) as exc:
        raise FlowError(str(exc),target) from exc
