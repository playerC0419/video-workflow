"""Translate editable, concrete story cues into a deterministic rough cut."""
from __future__ import annotations
from copy import deepcopy
import hashlib
import re
import math
from pathlib import Path
import numpy as np
from spec import FlowError

def words(text):
    return [s.strip().casefold() for s in re.split(r"[,，、\n;；|]+",text) if s.strip()]

def chinese_number(s):
    if re.fullmatch(r"\d+(?:\.\d+)?",s):return float(s)
    nums={k:v for v,k in enumerate("零一二三四五六七八九")}
    nums.update({"两":2,"〇":0})
    if "十" in s:
        a,b=s.split("十",1)
        return nums.get(a,1)*10+nums.get(b,0)
    return nums.get(s,0)

def explain(c):
    text=c.get("brief","").strip()
    mood=c.get("mood","auto")
    if mood=="auto":
        if re.search(r"平静|舒缓|慢[一镜点慢节]|缓慢|温柔|克制|留白|安静|回忆|怀旧|治愈|悠闲|沉静|松弛|温暖|slow",text,re.I):
            mood="slow"
        elif re.search(r"快[剪速节]|燃|卡点|动感|热血|节奏强|青春|利落|fast|紧凑",text,re.I):mood="fast"
        else:mood="normal"
    shape=c.get("shape","auto")
    if shape=="auto":
        if re.search(r"竖[屏版向幅]|9\s*[∶:：]\s*16",text):shape="9:16"
        elif re.search(r"横[屏版向幅]|16\s*[∶:：]\s*9",text):shape="16:9"
        elif re.search(r"方[形屏版]|1\s*[∶:：]\s*1(?!\d)",text):shape="1:1"
        elif re.search(r"4\s*[∶:：]\s*5",text):shape="4:5"
    secs=c.get("duration",0)
    number=r"(?:\d+(?:\.\d+)?|[零〇一二三四五六七八九十两]+)"
    time_pattern=re.compile(
        rf"(?P<min>{number})\s*分(?:钟)?(?:\s*(?:(?P<half>半)|(?P<extra>{number})\s*秒(?:钟)?))?"
        rf"|(?P<sec>{number})\s*(?:秒(?:钟)?|s\b)|(?P<short>半分钟)",re.I)
    if not secs:
        durations=[]
        for m in time_pattern.finditer(text):
            prev=re.split(r"[，,;；。\n、→]+",text[max(0,m.start()-12):m.start()])[-1]
            if re.search(r"每[个段镜]|镜头|开头|片头|尾声|结尾|最后|淡[入出]|停[顿留]|保留|原声|字幕|转场|慢放",prev):continue
            value=30 if m["short"] else chinese_number(m["min"] or "0")*60+chinese_number(m["sec"] or m["extra"] or "0")+(30 if m["half"] else 0)
            if value>0:durations.append(value)
        secs=max(durations,default=0)
    silence=bool(re.search(r"不要原声|去掉原声|关[闭掉]原声|无声|静音|不要声音|去掉声音",text.replace("不要静音","")))
    grade="natural"
    if re.search(r"温暖|暖[调色]|暖意|黄昏色",text):grade="warm"
    if re.search(r"冷[调色]|清冷|偏蓝",text):grade="cool"
    if re.search(r"黑白|无彩色",text):grade="bw"
    if re.search(r"低饱和|柔和色",text):grade="soft"
    scenes=[];neg=[];opening=[];ending=[];context=[]
    # Keep explicit bookends outside the list of middle scenes. A simile is a mood note.
    text2=re.sub(r"从([^，。；,、\n]{1,24}?)到([^，。；,、\n]{1,24})",r"开头\1，最后\2",text)
    text2=re.sub(r"(?:然后|接着|之后|再切到|再到|再看到|再看|再拍|再是|再用|转到|接到|切换到)",",",text2)
    text2=re.sub(r"(?<!保留)(最后|片尾|收尾)(?=[^，,;；。\n、→])",r"，\1",text2)
    parts=re.split(r"[，,;；。\n、→]+",text2)
    for term in parts:
        term=term.strip(" ：:！. ")
        if not term:continue
        if re.match(r"不要|去掉|排除|避开|删[除掉]|不出现|不拍",term):
            v=re.sub(r"^(不要|去掉|排除|避开|删[除掉]|不出现|不拍)(?:出现|看到|拍到)?","",term)
            if v and not re.match(r"原声|音乐|声音|配乐|文字|旁白|字幕|水印|静音",v):neg.append(v[:30])
            continue
        term=re.sub(r"\d+\s*[∶:：]\s*\d+","",time_pattern.sub("",term))
        if re.match(r"^(?:就?像|好像|仿佛|如同|希望|感觉|整体|有种|带有|风格|情绪|氛围|参考|类似)",term):
            context.append(term[:90]);continue
        last=bool(re.search(r"结尾|最后|片尾|收尾|尾声|收束|结束$",term))
        first=bool(re.search(r"开头|开场|片头|^先|起头|开始$",term))
        term=re.sub(r"^(?:第一幕|第二幕|第三幕|开头|开场|片头|收尾|尾声|结[束尾]|最后|片尾|开始|中间|先|最初|再|以|用|让|看到|看见|看|切到|保留|留下|出现|展示|拍|给我|一[段条个]|通过|请|要|是|画面|的|[：: ])+","",term)
        term=re.sub(r"(?:作为|作|来)?(?:结尾|收尾|结束|开头|开场|特写|镜头|画面|起头|为主|开始|。|！)$","",term)
        term=term.strip(" 的：: ")
        if not term:continue
        if re.match(r"^(?:节奏|横屏|竖屏|时长|全长|剪成|做成|用时|总长|总时长|尽量|做一|剪一|大概|大约|全片|画幅|比例|片长|长度|控制在|不加|静音|原声|声音|音乐|字幕|旁白|配乐|淡入|淡出)",term):continue
        style=r"温暖|克制|舒缓|温柔|明快|轻快|慢一点|怀旧|无声|快剪|低饱和|暖色|自然|静静的|留白|卡点|安静|清新|治愈|偏暖|电影感|快节奏|慢节奏|柔和|热血|冷调|暖调|黑白|平静|松弛"
        if re.fullmatch(rf"(?:(?:{style})|一点|一些|感|调|为主|的片子|不要|控制|慢|快|在|适中|轻|节奏|视频|短片|格式|的感觉|而|又|和|约|左右|点)+",term):
            context.append(term);continue
        (ending if last else opening if first else scenes).append(term[:48])
    override=[s.strip()[:48] for s in c.get("sequence","").splitlines() if s.strip()]
    if len(override)>16:raise FlowError("画面顺序超过 16 条，请分段编排。")
    if override:
        scenes=override;opening=override[:1];ending=override[-1:] if len(override)>1 else []
    else:
        scenes=list(dict.fromkeys(opening+scenes+ending))
        if len(scenes)>16:scenes=scenes[:15]+scenes[-1:]
    return dict(brief=text,duration=min(secs,7200),mood=mood,shape=shape,mute=silence,style=grade,
                cues=scenes,omit=neg[:16],context=context[:12],first=bool(opening),last=bool(ending))
def filter_pool(clips,c):
    include=words(c["match"]);exclude=words(c["omit"])
    out=[]
    for entry in clips:
        meta=" ".join(str(entry.get(k,"")) for k in ("src","name","tags","features")).casefold()
        if c["kind"]!="all" and entry["kind"]!=c["kind"]:continue
        if include and not any(k in meta for k in include):continue
        if any(k in meta for k in exclude):continue
        if entry["kind"]=="video" and entry["end"]-entry["start"]<c["minSec"]:continue
        out.append(entry)
    if c["sort"]=="reverse":out.reverse()
    elif c["sort"]=="long":out.sort(key=lambda s:s["start"]-s["end"])
    elif c["sort"]=="name":
        from common import natural
        out.sort(key=lambda s:natural(s["name"]))
    elif c["sort"]=="bright":out.sort(key=lambda s:-s["luma"])
    out=out[:c["take"] or None]
    if not out:raise FlowError("没有镜头符合筛选条件，请减少限制。")
    return out

def simple_score(clip,term):
    info=(clip["tags"]+" "+Path(clip["name"]).stem+" "+clip["src"]).casefold()
    term=term.lower()
    if term in info:return 5.0
    if any(len(q)>1 and q in term for q in words(clip["tags"])):return 4.0
    matches=sum(term[i:i+2] in info for i in range(len(term)-1))
    score=min(2.3,matches*.9)
    if re.search("夜|黑暗|昏暗|灯光|天黑",term):score+=max(0,.65-clip["luma"]/200)
    elif re.search("白天|晨|亮|晴天",term):score+=min(.50,clip["luma"]/350)
    if re.search("暖色|冷色|绿色",term) and term in clip["features"]:score+=.35
    return score

LOOKS={"natural":{},"warm":{"warmth":.29,"saturation":.88,"lift":4,"highlights":-6,"contrast":.99},
       "cool":{"warmth":-.25,"saturation":.93,"contrast":1.04},"soft":{"contrast":.9,"saturation":.72,"lift":5},
       "bw":{"saturation":0,"contrast":1.08,"lift":3}}

def rank(root,items,idea,cfg,progress):
    notices=[];matches={};method="素材顺序"
    mode=cfg["mode"];ordered=items[:]
    if mode=="day":
        ordered.sort(key=lambda s:-s["luma"]);method="按亮度"
    elif mode=="quality":
        ordered.sort(key=lambda s:-s["quality"]);method="按画质"
    elif mode=="brief":
        if idea.get("omit"):
            ordered=[s for s in ordered if not any(v.lower() in (s["tags"]+" "+s["name"]).lower() for v in idea["omit"])]
            notices.append("排除词按标签与文件名过滤，请在分镜中复查画面。")
        if not ordered:raise FlowError("排除后没有可用素材，请修改想法或素材标签。")
        cues=idea.get("cues",[])
        method="标签与画面特征"
        if not cues:
            if cfg.get("matched"):raise FlowError("请在创作想法中填写画面线索，或关闭「仅用匹配到的镜头」。")
            return ordered,matches,notices,"沿用输入顺序"
        scores=np.array([[simple_score(s,term) for s in ordered] for term in cues],dtype=float)
        if cfg["smart"] and len(ordered)>1:
            try:
                from vision import similarities,ready
                if ready():
                    sims=similarities(root,ordered,cues,progress)
                    centered=sims-sims.mean(axis=1,keepdims=True)
                    centered/=np.maximum(sims.std(axis=1,keepdims=True),.013)
                    scores+=np.clip(centered,-2,2)*.78
                    method="本机中文图文匹配"
                else:notices.append("本机图文模型未安装，依据素材标签、文件名和画面特征编排。")
            except (ImportError,RuntimeError,ValueError,OSError) as ex:
                notices.append(f"图文模型不可用，已按标签与画面特征编排。{str(ex)[:80]}")
        if len(cues)>len(ordered):notices.append("画面线索多于候选镜头，部分描述需要补充素材。")
        # Reserve each distinct visual anchor, strongest explicit matches first.
        available=set(range(len(ordered))); anchors={}
        for i in sorted(range(len(cues)),key=lambda j:-float(np.max(scores[j]))):
            if not available:break
            k=max(sorted(available),key=lambda j:(scores[i,j],ordered[j]["quality"]*.1 if scores[i,j]>.05 else 0))
            if scores[i,k]<.10:
                notices.append("缺少明确匹配的画面 · "+cues[i])
                continue
            anchors[i]=k;matches[ordered[k]["key"]]=cues[i];available.remove(k)
        if anchors:
            def position(j):
                if j in anchors.values():return next(k for k,v in anchors.items() if v==j)
                if len(cues)==1:return (-1.1 if idea.get("last") else .1)+j/len(ordered)
                if len(ordered)<=2:return .5
                best=np.argmax(scores[:,j]);fallback=(j+.5)/len(ordered)*(len(cues)-1)
                return np.clip((best*.65+fallback*.35 if scores[best,j]>.2 else fallback),.06,len(cues)-1-.06)
            ordered=[ordered[i] for i in sorted(range(len(ordered)),key=position)]
        else:
            method+=" · 沿用输入顺序"
        if cfg.get("matched"):
            ordered=[s for s in ordered if s["key"] in matches]
            if not ordered:raise FlowError("没有匹配到画面。请补充标签，或关闭「仅用匹配到的镜头」。")
    return ordered,matches,notices,method

def allocate(capacities,target):
    """Water filling, keeping the target exact without stretching a clip."""
    need=min(sum(capacities),target)
    result=[0 for _ in capacities]
    while need:
        active=[j for j,cap in enumerate(capacities) if result[j]<cap]
        if not active:break
        allot=max(1,need//len(active))
        for j in active:
            take=min(capacities[j]-result[j],allot,need)
            result[j]+=take;need-=take
    return result

def arrange(root,clips,idea,cfg,catalog,progress):
    rows,anchors,notes,method=rank(root,clips,idea,cfg,progress)
    pace=cfg["seconds"] or {"fast":1.35,"normal":2.85,"slow":4.2}[idea["mood"]]
    target=idea["duration"]
    use_all=cfg["mode"]=="source" and not cfg["seconds"]
    limit=cfg["limit"] or len(rows)
    if target and not use_all:
        count=max(1,round(target/pace),len(anchors))
        count=min(count,limit,len(rows))
    else:count=min(len(rows),limit)
    def cap(clip):
        if clip["kind"]=="image":return max(1,round((max(pace,target) if target else pace)*1000))
        return max(1,math.floor((clip["end"]-clip["start"])*1000+.001))
    def priority():
        if cfg["mode"] in ("quality","source") or count>=len(rows):
            yield from range(len(rows))
            return
        chosen=[i for i,s in enumerate(rows) if s["key"] in anchors]
        if len(chosen)>count:
            chosen=[chosen[round(x)] for x in np.linspace(0,len(chosen)-1,count)]
        if not chosen:chosen=[0]
        positions=np.arange(len(rows))
        distance=np.full(len(rows),len(rows))
        quality=np.asarray([s["quality"]*.38 for s in rows])
        for i in chosen:
            yield i
            distance=np.minimum(distance,np.abs(positions-i))
            distance[i]=-10000
        # Update only the distance to the most recently chosen index.
        for _ in range(len(rows)-len(chosen)):
            i=int(np.argmax(distance+quality))
            yield i
            distance=np.minimum(distance,np.abs(positions-i))
            distance[i]=-10000
    indices=[];enough=0
    for i in priority():
        indices.append(i);enough+=cap(rows[i])
        if len(indices)>=limit or (len(indices)>=count and enough>=target*1000-1):break
    selected=[rows[i] for i in sorted(indices)]
    if not selected:raise FlowError("没有可编排的镜头。")
    if target:
        if len(selected)*.12>target:raise FlowError("目标时长不足，请增加时长或减少镜头数量。")
        durations=allocate([cap(m) for m in selected],round(target*1000))
        if sum(durations)<target*1000-50:
            notes.append(f"可用区间合计 {sum(durations)/1000:.2f} 秒，短于目标 {target:g} 秒，已按实际素材缩短。")
    else:
        durations=[cap(m) if use_all else min(cap(m),round(pace*1000)) for m in selected]
    def make_shot(m,d):
        sec=d/1000
        start=m["start"]
        if m["kind"]=="video" and cfg["mode"]!="source":
            start=max(start,(m["start"]+m["end"]-sec)/2)
        matched=anchors.get(m["key"])
        label=(m["tags"] or Path(m["name"]).stem).strip()[:38]
        reason=("匹配「"+matched+"」" if matched else method)
        shot=dict(src=m["src"],key=m["key"],start=round(start,6),end=round(start+sec,6) if m["kind"]=="video" else 0,
                  sec=sec,label=label,why=reason,thumb=m["thumb"],original=bool(cfg["keep"] and not idea["mute"]),gain_db=0,
                  overlap=0,grade=deepcopy(LOOKS[idea["style"]]),fit="contain",anchor=[.5,.5],motion="nearest")
        return shot
    shots=[make_shot(m,d) for m,d in zip(selected,durations) if d>=40]
    picked={s["key"] for s in shots}
    choices={}
    for m in rows:
        if m["key"] in picked or m["key"] in choices:continue
        length=cap(m) if use_all else min(cap(m),round(pace*1000))
        if length>=40:choices[m["key"]]=make_shot(m,length)
    if not shots:raise FlowError("选中片段过短，请增大时长。")
    shape=idea["shape"]
    if shape=="auto":
        first=catalog[shots[0]["src"]]
        shape="9:16" if first["height"]>first["width"] else ("1:1" if first["height"]==first["width"] else "16:9")
    return dict(shots=shots,shape=shape,brief=idea["brief"],method=method,fadeIn=0.,fadeOut=0.,text=[],audio=[],
                cues=idea["cues"],choices=choices),notes
