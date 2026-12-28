"""Locate a spoken note in the rendered timeline and fork immutable edit instructions."""
from __future__ import annotations
import json
import math
import re
from common import EDITS,VERSIONS,read_json,safe_name,timecode
from timeline import timeline

def seconds(value):
    if isinstance(value,str):
        value=value.strip().replace("：",":").replace("，",".").replace(",",".")
    match=re.fullmatch(r"(?:(?:(\d+):)?(\d+):)?(\d+(?:\.\d+)?)",str(value))
    if not match:
        raise ValueError("时间格式应为秒、分:秒或时:分:秒")
    h,m,s=match.groups()
    if m is not None and float(s)>=60 or h is not None and int(m)>=60:
        raise ValueError("时间超出分秒范围")
    t=int(h or 0)*3600+int(m or 0)*60+float(s)
    if not math.isfinite(t):
        raise ValueError("时间无效")
    return t

def locate(plan,value):
    t=seconds(value)
    if t>=plan["duration"]:
        raise ValueError("时间不在成片内")
    f=min(plan["frames"]-1,math.floor(t*plan["fps"]+1e-6))
    result=[]
    for k,s in enumerate(plan["shots"],1):
        if s["start"]<=f<s["stop"]:
            src=s["source_in"]+(f-s["start"])/plan["fps"]*s["speed"]
            result.append(dict(number=k,label=s["label"],src=s["src"],output_frame=f,
                               approximate_source=timecode(src),start=timecode(s["start"]/plan["fps"]),
                               end=timecode(s["stop"]/plan["fps"])))
    return result

def get_plan(root,version):
    return read_json(root/VERSIONS/safe_name(version)/"时间线.json")

def fork(root,base,version,note=None,feedback=None):
    base=safe_name(base); version=safe_name(version)
    src=root/VERSIONS/base
    recipe=read_json(src/"剪辑方案.json")
    plan=get_plan(root,base)
    dest=root/EDITS/(version+".json")
    if (root/VERSIONS/version).exists() or dest.exists():
        raise ValueError("目标版本已存在，请用新版本号。")
    words=(note or "").strip()
    if feedback is not None:
        if feedback.stat().st_size>200000:
            raise ValueError("反馈文件过长")
        words+="\n"+feedback.read_text(encoding="utf-8-sig").strip()
    words=words.strip()
    if not words:
        raise ValueError("请用 --note 或 --feedback 记录这次改动。")
    header=re.search(r"请基于《(.*?)》(\S+) 剪出新版",words)
    if header and (header[1]!=plan["title"] or header[2]!=base):
        raise ValueError("反馈清单的片名或版本和本次基准不一致")
    notes=[]
    for stamp in re.findall(r"(?<![\d:])(?:\d+:)?\d+:\d{2}(?:\.\d+)?",words):
        try:
            notes.append({"at":stamp,"shots":locate(plan,stamp)})
        except ValueError as e:
            notes.append({"at":stamp,"warning":str(e)})
    recipe["parent"]=base
    recipe["note"]=words
    dest.parent.mkdir(exist_ok=True)
    with dest.open("x",encoding="utf-8") as fh:
        json.dump(recipe,fh,ensure_ascii=False,indent=2)
        fh.write("\n")
    return {"draft":str(dest),"based_on":base,"changes_requested":words,"locations":notes,
            "state":"已建立可编辑副本。需按意见修改方案后再检查、渲染。"}

def diff(root,base,version):
    from common import load_catalog
    old=get_plan(root,base)
    new=timeline(read_json(root/EDITS/(safe_name(version)+".json")),load_catalog(root))
    changed={}
    for k in ("title","width","height","fps","frames","fade_in","fade_out","tracks","text"):
        if new.get(k)!=old.get(k):
            changed[k]=dict(before=old.get(k),after=new.get(k))
    rows=[]
    for j in range(max(len(old["shots"]),len(new["shots"]))):
        a=(old["shots"][j] if j<len(old["shots"]) else {})
        b=(new["shots"][j] if j<len(new["shots"]) else {})
        keys=[k for k in sorted(set(a)|set(b)) if a.get(k)!=b.get(k)]
        if keys:
            rows.append(dict(number=j+1,before=a.get("src"),after=b.get("src"),changes=keys))
    return dict(base=base,draft=version,settings=changed,shots=rows)
