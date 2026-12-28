"""Immutable version folders, QC & review outputs. Failed renders never replace prior work."""
from __future__ import annotations
import csv
from pathlib import Path
import shutil
import tempfile
from common import (EDITS,VERSIONS,load_catalog,read_json,safe_name,timecode,
                    verify_sources,write_json)
from timeline import timeline
from picture import make_texts
from encode import encode,quality

def cell(v):
    x=str(v)
    return "'"+x if x.lstrip().startswith(("=","+","-","@")) else x

def paper(folder,plan,catalog):
    fps=plan["fps"]
    with (folder/"时间线.csv").open("w",encoding="utf-8-sig",newline="") as f:
        writer=csv.writer(f)
        writer.writerow(["序号","镜头","成片入点","成片出点","原片编号","文件","原片入点","原片出点","帧数","速度","叠化帧","剪辑想法"])
        for i,s in enumerate(plan["shots"],1):
            writer.writerow(map(cell,[i,s["label"],timecode(s["start"]/fps),timecode(s["stop"]/fps),
                                       s["src"],catalog[s["src"]]["name"],timecode(s["source_in"]),
                                       timecode(s["source_out"]),s["frames"],f'{s["speed"]:.5f}',s["overlap"],s["why"]]))
    cues=[t for t in plan["text"] if t["role"]=="subtitle"]
    if cues:
        cues.sort(key=lambda t:t["start"])
        def stamp(t):return timecode(t).replace(".",",")
        lines=[f'{i}\n{stamp(t["start"])} --> {stamp(t["end"])}\n{t["text"]}\n' for i,t in enumerate(cues,1)]
        (folder/"字幕.srt").write_text("\n".join(lines),encoding="utf-8-sig")

def verify_version(root,version):
    folder=root/VERSIONS/safe_name(version)
    plan=read_json(folder/"时间线.json")
    path=folder/(safe_name(plan["title"])+".mp4")
    report=quality(path,plan,root,load_catalog(root))
    if report["sha256"]!=read_json(folder/"质检.json")["sha256"]:
        raise ValueError("成片内容与导出时的文件摘要不符。")
    return report

def build(root,version,check=False,preview=False,progress=None):
    version=safe_name(version)
    catalog=load_catalog(root)
    recipe=read_json(root/EDITS/(version+".json"))
    plan=timeline(recipe,catalog,preview)
    make_texts(plan)
    verify_sources(root,catalog,plan["used"])
    if plan.get("parent"):
        parent=root/VERSIONS/safe_name(plan["parent"])/"剪辑方案.json"
        if not parent.is_file():
            raise ValueError("找不到父版本的原始方案，请检查 parent。")
    tag=version+"-预览" if preview else version
    final=root/VERSIONS/tag
    info=dict(version=tag,frames=plan["frames"],seconds=plan["duration"],image=[plan["width"],plan["height"]],
              shots=len(plan["shots"]),audio_tracks=len(plan["tracks"]),warnings=plan["warnings"])
    if check:
        return {**info,"output_already_exists":final.exists()}
    if final.exists():
        raise ValueError(f"{tag} 已存在，请另取版本号。已完成的成片保持原样。")
    final.parent.mkdir(parents=True,exist_ok=True)
    reserve=180*1024*1024+int(plan["width"]*plan["height"]*plan["duration"]*1.65)
    if shutil.disk_usage(final.parent).free<reserve:
        raise ValueError(f"工作盘空间不足，预计至少需要 {round(reserve/1024/1024)} MB，请换到空间充足的项目目录。")
    # Stage next to the destination so the rename is atomic on Windows too.
    with tempfile.TemporaryDirectory(dir=final.parent,prefix=".working-") as temp:
        stage=Path(temp)/tag
        stage.mkdir()
        path=stage/(plan["title"]+".mp4")
        encode(root,catalog,plan,path,preview,progress=progress)
        report=quality(path,plan,root,catalog)
        write_json(stage/"质检.json",report)
        write_json(stage/"剪辑方案.json",recipe)
        write_json(stage/"时间线.json",plan)
        write_json(stage/"来源.json",{k:catalog[k] for k in plan["used"]})
        paper(stage,plan,catalog)
        from review import review
        review(stage,path,tag,plan,catalog,report)
        if final.exists():
            raise ValueError(f"版本 {tag} 已由其他进程导出，请更换版本号。")
        stage.rename(final)
    return {**info,"file":str(final/path.name),"review":str(final/"审片.html"),
            "full_decode":report["full_decode"],"review_flags":report["review_flags"]}
