"""Build a standalone, local review page that sits beside the exported MP4."""
from __future__ import annotations
import base64
import io
import json
import math
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote
from common import timecode
from catalog import draw_sheet, extract

def thumb(im):
    small=im.copy()
    small.thumbnail((280,158))
    data=io.BytesIO()
    small.save(data,format="JPEG",quality=81)
    return "data:image/jpeg;base64,"+base64.b64encode(data.getvalue()).decode("ascii")

def review(folder,path,tag,plan,catalog,report):
    shots=plan["shots"]; fps=plan["fps"]
    def capture(i):
        s=shots[i]
        outgoing=shots[i+1]["overlap"] if i+1<len(shots) else 0
        a=s["start"]+s["overlap"]
        b=s["stop"]-outgoing
        f0=(a+b-1)//2
        pic=extract(path,f0/fps)
        data=dict(label=s["label"],why=s["why"],src=s["src"],file=catalog[s["src"]]["name"],
                  first=s["start"],last=s["stop"],inTime=s["source_in"],outTime=s["source_out"],
                  overlap=s["overlap"],speed=s["speed"],thumb=thumb(pic))
        return pic,data,f0
    cards=[]
    with ThreadPoolExecutor(max_workers=2) as pool:
        for i,(pic,data,f0) in enumerate(pool.map(capture,range(len(shots)))):
            page=i//12
            if i%12==0:
                cells=[]
            cards.append(data)
            cells.append((pic,f"{i+1:02}",timecode(data["first"]/fps)+"   "+data["label"]))
            if i%12==11 or i==len(shots)-1:
                draw_sheet(cells,f'{plan["title"]}     /     {tag}      成片镜头      {page+1:02}',
                           folder/f"镜头表-{page+1:02}.jpg",cols=min(len(cells),3))
    # Frame-accurate exported poster, read out of the final file.
    anchor=shots[0]
    poster_at=min(anchor["stop"]-1,max(plan["fade_in"],anchor["stop"]//2))/fps
    ratio=min(1,1440/max(plan["width"],plan["height"]))
    pw,ph=[max(2,round(plan[k]*ratio/2)*2) for k in ("width","height")]
    extract(path,poster_at,pw,ph).save(folder/"封面.jpg",quality=93,subsampling=0)
    document={k:plan[k] for k in ("title","brief","note","width","height","frames","duration","fps")}
    document.update(shots=cards,version=tag,movie=quote(path.name),hash=report["sha256"][:20],
                    audio=bool(plan["tracks"]),pages=math.ceil(len(shots)/12))
    raw=json.dumps(document,ensure_ascii=False,separators=(",",":"))
    raw=raw.replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026")
    html=(Path(__file__).resolve().parents[1]/"assets"/"review.html").read_text(encoding="utf-8")
    (folder/"审片.html").write_text(html.replace("/*CUT_DATA*/null",raw),encoding="utf-8")
