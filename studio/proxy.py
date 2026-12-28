"""Short, local browser-compatible views of registered media. Originals remain untouched."""
from __future__ import annotations
import math
import os
import re
from pathlib import Path
import shutil
import tempfile

from spec import FlowError
from common import ff
from library import catalog_of,available

CACHE="浏览缓存"
NAME=r"M\d{3,8}-[0-9a-f]{16}-\d+\.(?:mp4|m4a)"
WINDOW=20
BUDGET=768*1024*1024

def sample(root,mid,at):
    cat=catalog_of(root)
    if not isinstance(mid,str) or mid not in cat:raise FlowError("请选择本项目中的素材。")
    item=cat[mid]
    if not available(root,item):raise FlowError("原片缺失或变化，请重新添加素材。")
    if type(at) not in (int,float) or not math.isfinite(at):raise FlowError("请输入有效的素材时间。")
    video=item["kind"]=="video"
    if not video and item["kind"]!="audio":raise FlowError("照片可直接预览。")
    length=float(item["duration"] or item.get("audio_duration") or 0)
    if length<=0 or not 0<=at<=length+.0001:raise FlowError("所选时间不在源素材内。")
    # Use overlapping windows so the selected time has context on both sides.
    start=min(max(0,math.floor((at-3)/12)*12),max(0,math.floor(length-WINDOW)))
    span=min(length-start,WINDOW+1)
    stem=f'{mid}-{item["sha256"][:16]}-{start}'
    cache=root/CACHE
    cache.mkdir(exist_ok=True,parents=True)
    target=cache/(stem+(".mp4" if video else ".m4a"))
    if not re.fullmatch(NAME,target.name):raise FlowError("素材标识无效。")
    if not target.is_file():
        if shutil.disk_usage(cache).free<350*1024**2:raise FlowError("剩余空间不足，无法生成浏览副本。")
        args=["-threads","2","-filter_threads","2","-ss",f"{start:.6f}","-t",f"{span:.6f}",
              "-i",str(root/item["path"]),"-sn","-dn","-map_metadata","-1"]
        if video:
            args+=["-map",f'0:{item["video_index"]}',"-vf",
                   "scale=960:960:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1:flags=bicubic,setsar=1",
                   "-c:v","libx264","-preset","veryfast","-threads","3","-crf","22","-maxrate","6M","-bufsize","12M",
                   "-pix_fmt","yuv420p","-g","30"]
        if item.get("acodec"):
            args+=["-map",f'0:{item["audio_index"]}',"-c:a","aac","-b:a","144k","-ac","2","-ar","48000"]
        else:args+=["-an"]
        with tempfile.TemporaryDirectory(dir=cache,prefix="clip-") as folder:
            temp=Path(folder)/target.name
            ff(*args,"-movflags","+faststart",str(temp),timeout=180)
            if not temp.is_file() or not temp.stat().st_size:raise FlowError("无法读取此区间的画面。")
            os.replace(temp,target)
        # Only derived files with our reserved names under this project's cache are evicted.
        items=sorted((p for p in cache.iterdir() if re.fullmatch(NAME,p.name) and p.is_file() and not p.is_symlink()),
                     key=lambda p:p.stat().st_mtime_ns)
        size=sum(p.stat().st_size for p in items)
        for old in items:
            if size<BUDGET:break
            if old==target:continue
            try:
                n=old.stat().st_size
                old.unlink()
                size-=n
            except OSError:continue
    return dict(name=target.name,start=start,end=min(length,start+span),length=length)
