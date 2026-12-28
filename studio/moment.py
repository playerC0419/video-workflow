"""Preview an uncaptioned frame, or keep a local hand-off with its mask and an edit brief."""
from __future__ import annotations
import base64,io,json,itertools,secrets
import numpy as np
from PIL import Image
from spec import FlowError,config
from common import VERSIONS,read_json,write_json
from library import catalog_of
from retouch import FrameRepair,configure,compile_ops,paint_mask,region
from picture import joined
from timeline import timeline
from engine import alignment

def get_frame(root,record,frame,full=False):
    folder=root/VERSIONS/record["tag"]
    catalog=read_json(folder/"来源.json")
    plan=read_json(folder/"时间线.json")
    if full and record["mode"]=="preview":plan=timeline(read_json(folder/"剪辑方案.json"),catalog)
    if type(frame)!=int or not 0<=frame<plan["frames"]:raise FlowError("请在这版视频中选择有效画面。")
    dest=root/"分析缓存"/"对照图"/f'{record["tag"]}-{frame}-{plan["width"]}.png'
    if dest.exists():
        with Image.open(dest) as im:return np.asarray(im.convert("RGB")),plan
    # Include the predecessor only when a dissolve or a tracked patch needs it.
    earliest=min([frame]+[r["first"] for r in plan.get("repairs",[]) if r["track"] and r["first"]<=frame<r["stop"]])
    ix=max(i for i,s in enumerate(plan["shots"]) if s["start"]<=earliest)
    if ix and plan["shots"][ix-1]["stop"]>earliest:ix-=1
    subset=plan["shots"][ix:].copy()
    subset[0]={**subset[0],"overlap":0}
    stream=joined(root,catalog,{**plan,"shots":subset})
    repair=FrameRepair(root,catalog,plan) if plan.get("repairs") else None
    try:
        for k,im in enumerate(stream,subset[0]["start"]):
            if k<earliest:continue
            if repair:im=repair(k,im)
            if k==frame:
                dest.parent.mkdir(exist_ok=True,parents=True)
                Image.fromarray(im).save(dest)
                return im,plan
    finally:stream.close()
    raise FlowError("没能解出这一帧，请核对源文件。")

def data_uri(im):
    out=io.BytesIO()
    picture=Image.fromarray(im)
    picture.thumbnail((1280,1280),Image.Resampling.LANCZOS)
    picture.save(out,"PNG",compress_level=2)
    return "data:image/png;base64,"+base64.b64encode(out.getvalue()).decode("ascii")

def process(root,record,body):
    frame=body.get("frame")
    cfg=config("repair",body.get("config",{}))
    task=body.get("task","look")
    base,plan=get_frame(root,record,frame,task=="request")
    fps=plan["fps"];cfg["at"]=frame/fps
    if task=="request":
        box,strokes=region(json.loads(cfg["box"] or "[0,0,1,1]"),json.loads(cfg["mask"] or "[]"))
        if not cfg["instruction"].strip():raise FlowError("请先简要描述需要精修的内容。")
        mask=paint_mask(box,strokes,plan["width"],plan["height"])
        name=record["version"]+f"-f{frame:07d}-"+secrets.token_hex(3)
        path=root/"精修单"/name;path.mkdir(parents=True,exist_ok=False)
        Image.fromarray(base).save(path/"原帧.png")
        Image.fromarray(mask).save(path/"选区.png")
        write_json(path/"精修单.json",dict(version=record["version"],project=root.name,frame=frame,fps=fps,target=record["target"],
                                             alignment=record["summary"].get("alignment",""),config=cfg,output="精修图.png"))
        (path/"需求.txt").write_text(
            f'{record["name"]} · {record["version"]} · 第 {frame+1} 帧 · {frame/fps:.4f} 秒\n'
            f'希望修改　{cfg["instruction"]}\n白色为作用区，黑色保持原样。保留原画幅、构图和光线，不叠加文字。\n'
            '请把修好的整帧另存为「精修图.png」。在原版本中打开「精修这一刻」，从本机精修单回填。\n',
            encoding="utf-8-sig")
        return dict(name=name,path=str(path))
    if task!="look":raise FlowError("未知操作。")
    cat=catalog_of(root)
    op,notes=configure(cfg,record["summary"].get("alignment",""),cat,plan["duration"])
    active=compile_ops([op],cat,fps,plan["frames"],set())[0]
    revised=FrameRepair(root,cat,{**plan,"repairs":[active]})(frame,base)
    return dict(before=data_uri(base),after=data_uri(revised),op=op["action"],notes=notes,
                first=active["first"],stop=active["stop"],pixels=int(np.count_nonzero(np.any(base!=revised,axis=2))))
