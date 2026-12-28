"""Turn an example into an editable timing guide and match other, independently sourced shots."""
from __future__ import annotations
from copy import deepcopy
from fractions import Fraction
import re
import numpy as np
from PIL import Image
from common import read_json,write_json,verify_sources
from library import segment,available,catalog_of
from scenes import detect
from spec import FlowError
import vision,stock

# The only automatically transmitted vocabulary. No OCR, tags, filenames or frames.
VOCAB="""大学校园的教学楼|university campus
校园红砖教学楼|university campus
大学校园里挥手的学生|graduation students
戴着学士帽的毕业合影|graduation
布满书架的图书馆|library
课堂和教室里的学生|classroom
学校的运动场和跑道|athletics stadium
纪念碑和刻字的石碑|monument
拱门红砖建筑|brick arch
小桥和水里的倒影|river bridge
夜色中亮灯的校园大楼|night building
拉小提琴的演奏者|violinist
钢琴和弹琴的人|piano
古典园林亭台和湖泊|garden lake
河流和河岸|river
有雪的山峰|snow mountain
绿色的山谷和群山|mountains
海浪和蓝色海面|ocean waves
沙滩海岸日光|beach
树木与森林|forest
嫩叶和树叶的特写|leaves
鲜花和花丛|flowers
草地和公园|park
日出晨光|sunrise
落日黄昏晚霞|sunset
午夜星空银河|night sky
月亮的特写|moon
蓝天白云|clouds
秋天红叶|autumn
雪景冬天|snow
下雨的水滴|rain
瀑布和溪流|waterfall
荒漠沙丘|desert
高楼大厦城市天际线|city skyline
城市街道和车流|traffic
繁华都市的夜色|night city
城市俯瞰航拍|city aerial
高速公路|highway
乡间小路和田野|countryside
摩天大楼商业办公楼|skyscraper
老街和巷子|street
古老的石头城堡|castle
古典寺庙佛塔|temple
教堂尖顶|church
海面上的船|boat
湖畔日落的帆船|sailing
机场起飞的飞机|airplane
火车经过铁轨|train
地铁车站|metro station
行驶的汽车|car
自行车骑行|cycling
穿越人群的行人|pedestrians
一个人的背影|walking
人脸近景肖像|portrait
一个人讲话采访|interview
舞台演出和灯光|stage
人们跳舞|dance
拥挤的人群|crowd
一家人在一起|family
孩子在玩耍|children playing
做运动跑步的人|running
游泳池和游泳的人|swimming
踢足球比赛|football
篮球运动|basketball
办公室会议桌|office
咖啡馆和咖啡杯|coffee
厨房烹饪|cooking
食物和餐桌|food
水果和蔬菜|fruit
集市和街边摊贩|market
室内温暖的卧室|bedroom
房间的窗户光影|window
双手操作物品特写|hands
电脑键盘|computer
手机特写|smartphone
工厂大型机械|factory
地图和地球仪|map
地球和太空|earth space
飞翔的鸟|bird
猫咪|cat
小狗|dog
马和草原|horse
蝴蝶昆虫|butterfly
水下鱼群|fish
火焰燃烧|fire
夜晚的烟花|fireworks
纯色文字和片头字幕|abstract background"""
LABELS=dict(s.split("|") for s in VOCAB.splitlines())

def shorten(points,limit):
    points=list(points)
    while len(points)>limit+1:
        # Remove a boundary which combines the shortest adjacent pair.
        idx=min(range(1,len(points)-1),key=lambda i:points[i+1]-points[i-1])
        points.pop(idx)
    return points

def analyze(root,cat,cfg,progress):
    m=cat.get(cfg["id"])
    if not m or m["kind"]!="video" or not available(root,m):raise FlowError("请选择本项目的一条可用视频作参考。")
    a,b=cfg["fromSec"],cfg["toSec"] or m["duration"]
    if b-a<.08 or b>m["duration"]+1e-5:raise FlowError("请检查参考视频起止时间，至少保留 0.08 秒。")
    notes=[]
    progress("在本机查找参考切点",.01)
    if cfg["cuts"].strip():
        try:cuts=[float(n) for n in re.split(r"[,，、\s]+",cfg["cuts"].strip())]
        except ValueError:raise FlowError("切点应填写秒数，用逗号或空格分开。")
        if not all(a<i<b for i in cuts) or cuts!=sorted(set(cuts)) or any(y-x<.04-1e-6 for x,y in zip([a,*cuts],[*cuts,b])):
            raise FlowError("切点应在所选区间内递增，两点至少相隔 0.04 秒。")
        if len(cuts)>=cfg["limit"]:raise FlowError("手动切点超过镜头上限，请增大上限。")
    elif cfg["limit"]==1:cuts=[]
    else:
        cache=root/"分析"/f'{m["sha256"]}_{round(a*1000)}_{round(b*1000)}_{cfg["threshold"]}.json'
        if cache.is_file():raw=read_json(cache)
        else:
            raw=detect(root/m["path"],m["video_index"],m["duration"],cfg["threshold"],a,b)
            write_json(cache,raw)
        cuts=[]
        for t in raw:
            if min(t-(cuts[-1] if cuts else a),b-t)>=cfg["minimum"]-1.e-6:cuts.append(t)
    points=shorten([a,*cuts,b],cfg["limit"])
    if len(points)<len(cuts)+2:notes.append("已按镜头上限合并相邻区间，参考总时长保持不变。")
    refs=[]
    for j,(start,end) in enumerate(zip(points,points[1:])):
        progress(f"提取参考画面 {j+1} / {len(points)-1}",.1+.45*j/(len(points)-1))
        clip=segment(root,m,start,end)
        refs.append(dict(index=j,start=start,end=end,sec=round(end-start,6),thumb=clip["thumb"],tone=clip["features"],
                         label="",query="",fingerprint=stock.digest(m["sha256"]+f"/{start:.6f}/{end:.6f}")[:16]))
    if vision.ready():
        labels=list(LABELS)
        scores=vision.similarities(root,refs,labels,lambda s,p:progress(s,.56+.43*p))
        for j,ref in enumerate(refs):
            ids=np.argsort(-scores[:,j])[:3]
            label=labels[ids[0]]
            ref.update(label=label,query=LABELS[label],alternatives=list(dict.fromkeys(
                LABELS[labels[i]] for i in ids[1:] if LABELS[labels[i]]!=LABELS[label])))
    else:notes.append("本机图文模型未安装。请在搜索节点填写公开检索词，或接入本地素材按颜色匹配。")
    ratio=Fraction(m["width"],m["height"]).limit_denominator(1000)
    if not .25<=float(ratio)<=4:raise FlowError("参考画幅太宽或太窄，建议先用画幅构图节点转换。")
    return dict(references=refs,shape=f"{ratio.numerator}:{ratio.denominator}",seconds=round(b-a,6),src=m["id"],fps=m["fps"]),notes

def signature_color(root,row):
    with Image.open(root/"缩略图"/row["thumb"]) as im:
        return np.asarray(im.convert("RGB").resize((4,4)),np.float32).reshape(-1)/255.

def local_rows(cat,clips,guide):
    same=cat[guide["src"]]["sha256"]
    return [dict(key="loc-"+c["key"],title=c["name"],kind=c["kind"],thumb=c["thumb"],source="本机",
                 w=cat[c["src"]]["width"],h=cat[c["src"]]["height"],duration=round(c["end"]-c["start"],6),
                 clip=c,**{k:v for k,v in cat[c["src"]].get("credit",{}).items() if k not in ("key","title")})
            for c in clips if cat[c["src"]]["sha256"]!=same]

def search(root,guide,clips,cfg,cat,progress):
    refs=guide["references"]
    local=local_rows(cat,clips,guide)
    if cfg["scope"]=="local" and not local:raise FlowError("请把其他素材接入「本机备选」。参考视频本身不会参与替换。")
    queries=cfg["queries"].replace("\r","").split("\n")
    network=(cfg["scope"]=="web" or (cfg["scope"]=="prefer" and not local))
    notes=[];rows=[];groups={};options={};thumbs={};failures=set()
    for j,ref in enumerate(refs):
        phrase=(queries[j].strip() if j<len(queries) else "") or ref["query"]
        if phrase:phrase=stock.public_words(phrase)
        def tick():progress(f'第 {j+1}/{len(refs)} 镜 · '+("查找 "+phrase if network else "本机比对"),.65*j/len(refs))
        tick()
        candidates=local.copy()
        errors=[]
        if network and phrase:
            if phrase not in groups:
                gathered=[]
                for kind in (["video","image"] if cfg["photos"] else ["video"]):
                    if len(gathered)>=cfg["take"]*2:break
                    try:found=stock.catalogue(root,phrase,kind,cfg["cacheOnly"],tick)
                    except stock.Missing as e:errors.append(str(e));continue
                    ready=0
                    for row in found:
                        if "-sa" in row["license"].lower() and not cfg["share"]:continue
                        if row["key"] in failures:continue
                        if ready>=max(4,cfg["take"]+1):break
                        try:
                            if row["key"] not in thumbs:thumbs[row["key"]]=stock.poster(root,row,cfg["cacheOnly"],tick)
                            gathered.append({**row,"thumb":thumbs[row["key"]]});ready+=1
                        except stock.Missing as e:errors.append(str(e));failures.add(row["key"])
                groups[phrase]=gathered,list(dict.fromkeys(errors))
            found,errors=groups[phrase];candidates=found+local
        if not phrase and network:errors.append("尚无公开检索词")
        if not candidates:
            reason=errors[0] if errors else "无符合许可与无声条件的素材"
            notes.append(f"第 {j+1} 镜 · {reason}，请换词、接入本机素材或允许照片。")
        elif errors and all(c["source"]=="本机" for c in candidates) and network:
            notes.append(f"第 {j+1} 镜 · {errors[0]}，仅显示本机素材。")
        options.update({r["key"]:r for r in candidates})
        rows.append(dict(ref=ref,query=phrase,keys=list(dict.fromkeys(r["key"] for r in candidates)),
                         issue=errors[0] if errors and not candidates else ""))
    all_items=list(options.values())
    if all_items:
        combined=refs+all_items
        colors=np.stack([signature_color(root,r) for r in combined])
        positions={r["key"]:i+len(refs) for i,r in enumerate(all_items)}
        vectors=vision.embeddings(root,combined,progress=lambda s,p:progress(s,.66+.3*p))[1] if vision.ready() else None
        w,h=map(int,guide["shape"].split(":"))
        for j,row in enumerate(rows):
            scores=[]
            for k in row.pop("keys"):
                idx=positions[k];opt=options[k]
                close=1.-float(np.mean(np.abs(colors[j]-colors[idx])))
                semantic=float(vectors[j] @ vectors[idx]) if vectors is not None else close
                ratio=opt["w"]/opt["h"]/(w/h)
                speed=1 if opt["kind"]=="image" else min(1,opt["duration"]/row["ref"]["sec"])
                rank=.72*semantic+.14*close+.07*min(ratio,1/ratio)+.07*speed-(.11 if opt["kind"]=="image" else 0)
                # A poster is less representative for very long stock footage.
                if opt["source"]=="Commons" and opt["duration"]>max(90,15*row["ref"]["sec"]):rank-=.08
                scores.append((rank,k))
            row["candidates"]=[dict(key=k,rank=round(score,4)) for score,k in sorted(scores,reverse=True)[:cfg["take"]]]
    for row in rows:
        row.pop("keys",None)
        row.setdefault("candidates",[])
    used={c["key"] for row in rows for c in row["candidates"]}
    return dict(rows=rows,options={k:options[k] for k in used},guide=guide,offline=cfg["cacheOnly"],
                method="本机图文与构图匹配" if vision.ready() else "构图与色彩匹配"),notes
def public_record(kind,value):
    if kind=="guide":
        return dict(type=kind,summary=f'{len(value["references"])} 镜 · {value["seconds"]:.2f} 秒',**value)
    fmt={}
    for key,c in value["options"].items():
        fmt[key]={k:v for k,v in c.items() if k in ("key","title","kind","thumb","source","duration","w","h","license","licenseUrl","author","page")}
        if c.get("formats"):
            fmt[key]["formats"]=[dict(height=min(f["w"],f["h"]),bytes=f["size"]) for f in c["formats"]]
    count=sum(bool(r["candidates"]) for r in value["rows"])
    return dict(type=kind,summary=f'{count} / {len(value["rows"])} 镜有候选',rows=value["rows"],options=fmt,method=value["method"])

def conform(root,matches,cfg,cat,progress):
    vision.release()
    rows=matches["rows"]
    picks=cfg["picks"]
    chosen={p.get("ref"):p.get("key") for p in picks if isinstance(p.get("ref"),str) and isinstance(p.get("key"),str)}
    if len(chosen)!=len(picks) or not set(chosen).issubset({r["ref"]["fingerprint"] for r in rows}):
        raise FlowError("参考切点已变动，请在同款编排中清空旧选择，重新对照候选。")
    missing=[str(i+1) for i,r in enumerate(rows) if not r["candidates"]]
    if missing:raise FlowError("第 "+"、".join(missing)+" 镜还没有候选。请回到相似素材搜索换词、允许照片或接入本机备选。")
    seen=set();warnings=[];shots=[];used={}
    guide=matches["guide"]
    for i,row in enumerate(rows):
        ref=row["ref"];label=f"第 {i+1} 镜"
        selected=chosen.get(ref["fingerprint"])
        keys=[c["key"] for c in row["candidates"]]
        if selected:
            if selected not in keys:raise FlowError(label+"指定的候选已改变，请重新选择。")
            keys=[selected]
        else:
            def fits(key):
                candidate=matches["options"][key]
                return "clip" in candidate or stock.format_for(candidate,cfg["resolution"])["size"]<=cfg["budget"]*1024**2
            keys=[k for k in keys if fits(k)]
            if not keys:raise FlowError(label+"的候选都超出自动下载上限。请手动指定，或调高清晰度下方的文件上限。")
            if cfg["variety"]:keys.sort(key=lambda k:k in seen)
        def tick(detail="",fraction=0):progress(f"采用相似画面 {i+1} / {len(rows)}"+detail,(i+fraction)/len(rows))
        failure=""
        for key in keys:
            tick()
            opt=matches["options"][key]
            try:
                if key not in used:
                    if "clip" in opt:clip=opt["clip"]
                    else:
                        meta=stock.obtain(root,opt,cfg["resolution"],matches["offline"],tick)
                        cat[meta["id"]]=meta
                        clip=segment(root,meta)
                    if clip["src"]==guide["src"]:raise stock.Missing("参考原片不可回填")
                    used[key]=clip
                clip=used[key]
                break
            except stock.Missing as e:failure=str(e)
        else:raise FlowError(label+"未能采用 · "+failure+"。可以换一个候选或连接本机素材。")
        if failure:warnings.append(label+"首选素材无法取得，已采用下一个可用候选。")
        seen.add(key)
        if opt.get("license","").startswith("CC BY-SA"):warnings.append("含 CC BY-SA 素材。使用前请核对署名、许可及相同方式共享要求。")
        seconds=ref["sec"]
        if clip["kind"]=="video":
            d=min(seconds,clip["end"]-clip["start"])
            start=round((clip["start"]+clip["end"]-d)*.5,6)
            end=round(start+d,6)
            if d<seconds-.001:warnings.append(label+"素材较短，已放慢画面以保持参考时长。")
        else:
            start=end=0.
            warnings.append(label+"使用静止图片。")
        shot=dict(src=clip["src"],key=clip["key"]+f"/ref{i}",start=start,end=end,sec=seconds,
                  thumb=clip["thumb"],label=opt["title"][:38],why=label+f' · {row["query"]} · '+("指定" if selected else "自动")+opt["source"],
                  original=bool(cfg["keep"] and "clip" in opt),gain_db=0,overlap=0,grade={},fit=cfg["fit"],
                  anchor=[.5,.5],motion="nearest",matched=key,reference=ref["thumb"])
        shots.append(shot)
    if cfg["inside"] and vision.ready():
        progress("复核实际画面和取段位置",.91)
        refine_intervals(root,shots,rows,used,cat,progress)
    return dict(shots=shots,shape=guide["shape"],referenceFps=guide["fps"],brief="按参考片的镜头时长和顺序重剪",method=matches["method"],
                fadeIn=0,fadeOut=0,text=[],audio=[],cues=[r["query"] for r in rows],choices={}),warnings

def refine_intervals(root,shots,rows,used,cat,progress):
    """Pick windows by comparing real inside frames, with a penalty for already used time."""
    windows=[]
    for i,shot in enumerate(shots):
        clip=used[shot["matched"]]
        if clip["kind"]!="video":continue
        lo,hi=clip["start"],clip["end"]
        span=min(shot["sec"],hi-lo)
        if hi-lo-span<.4:continue
        progress(f"复核第 {i+1} 镜的实际画面",.91+.04*i/len(shots))
        proposals=[]
        for pos in np.linspace(lo,hi-span,5 if hi-lo>6 else 3):
            start=round(float(pos),6);end=min(hi,round(float(pos)+span,6))
            try:proposals.append(segment(root,cat[clip["src"]],start,end))
            except (OSError,ValueError):continue
        if proposals:windows.append((i,proposals))
    if not windows:return
    entries=[r["ref"] for r in rows]+[x for _,choices in windows for x in choices]
    vectors=vision.embeddings(root,entries,progress=lambda m,p:progress(m,.95+.04*p))[1]
    previous={};cursor=len(rows)
    for i,choices in windows:
        s=shots[i];ranges=previous.setdefault(s["src"],[])
        def value(k):
            v=choices[k];n=max(.001,v["end"]-v["start"])
            duplicate=max([0.]+[max(0,min(b,v["end"])-max(a,v["start"]))/n for a,b in ranges])
            return float(vectors[i]@vectors[cursor+k])-.12*duplicate-.2*int(v["black"])
        c=choices[max(range(len(choices)),key=value)]
        ranges.append((c["start"],c["end"]))
        s.update(start=c["start"],end=c["end"],thumb=c["thumb"],why=s["why"]+f' · 从 {c["start"]:.2f} 秒取段')
        cursor+=len(choices)
