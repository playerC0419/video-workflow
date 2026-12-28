"""Index candidate hard cuts without replacing the original or making edit decisions."""
from concurrent.futures import ThreadPoolExecutor
import math
import re
from catalog import extract,draw_sheet
from common import SHEET,ff,load_catalog,verify_sources,write_json,timecode

def detect(path,stream,duration,threshold=8,start=0,end=None):
    end=duration if end is None else end
    if not (0<=start<end<=duration and 0.1<=threshold<=100):
        raise ValueError("检测范围或灵敏度无效")
    vf=f"setpts=PTS-STARTPTS,scale=320:180:flags=area,scdet=t={threshold},metadata=mode=print:key=lavfi.scd.time:file=-"
    raw=ff("-threads","3","-filter_threads","2","-ss",f"{start:.8f}","-t",f"{end-start:.8f}","-i",path,
           "-map",f"0:{stream}","-vf",vf,"-sn","-an","-f","null","-")
    cuts=[round(start+float(t),6) for t in re.findall(r"lavfi\.scd\.time=([0-9.e+-]+)",raw)]
    valid=sorted({x for x in cuts if start<x<end})
    return valid

def scenes(root,uid,start=0,end=None,threshold=8,span=10,max_boards=12):
    catalog=load_catalog(root)
    m=catalog.get(uid)
    if not m or m["kind"]!="video":
        raise ValueError("请传入视频编号")
    if not .25<=span<=3600 or max_boards<0:
        raise ValueError("请检查取样间距和预览页数")
    verify_sources(root,catalog,[uid])
    source=root/m["path"]
    end=m["duration"] if end is None else end
    cuts=detect(source,m["video_index"],m["duration"],threshold,start,end)
    intervals=[]
    snapshots=[]
    for idx,(tin,tout) in enumerate(zip([start,*cuts],[*cuts,end]),1):
        # Keep all candidate cut times, even where thumbnails are limited.
        count=max(1,math.ceil((tout-tin)/span))
        times=[round(max(tin,min(tin+((j+.5)/count)*(tout-tin),m["duration"]-1/max(1,m["fps"]))),6)
               for j in range(count)]
        intervals.append({"scene":idx,"in":tin,"out":tout,"samples":times})
        snapshots.extend((idx,t) for t in times)
    dest=root/SHEET/f"{uid}_{round(start*1000)}-{round(end*1000)}_t{threshold:g}_s{span:g}"
    dest.mkdir(parents=True,exist_ok=True)
    count=min(12*max_boards,len(snapshots))
    shots=[snapshots[round(k*(len(snapshots)-1)/max(1,count-1))] for k in range(count)]
    def capture(pair):
        idx,t=pair
        return extract(source,t,video_index=m["video_index"]),f"{uid} · {idx:02}",timecode(t)
    boards=[]
    with ThreadPoolExecutor(max_workers=2) as pool:
        for n in range(0,count,12):
            board=dest/f"分镜-{n//12+1:03}.jpg"
            draw_sheet(list(pool.map(capture,shots[n:n+12])),f'{m["name"]}    /    原片时间    /    {n//12+1:02}',board)
            boards.append(board.name)
    write_json(dest/"分镜.json",{"src":uid,"start":start,"end":end,"threshold":threshold,
                              "cuts":cuts,"intervals":intervals,"pictured":shots,"boards":boards})
    return dict(src=uid,cut_candidates=len(cuts),frames_shown=count,frames_total=len(snapshots),
                output=str(dest),boards=boards,
                note="硬切候选需结合画面复核。渐变、闪光及高速运动可能漏检或误判。")
