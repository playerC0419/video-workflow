"""Shared media, path and time primitives. Paths in the catalog are project-relative."""
from __future__ import annotations
import hashlib
import json
import math
import os
import re
import shutil
import subprocess as sp
from fractions import Fraction
from pathlib import Path

VIDEO = {".avi", ".mp4", ".mov", ".m4v", ".mkv", ".webm", ".mts", ".m2ts", ".ts", ".flv", ".mxf", ".wmv", ".3gp"}
IMAGE = {".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".bmp", ".heic", ".avif"}
AUDIO = {".wav", ".flac", ".ogg", ".mp3", ".m4a", ".aac", ".opus", ".wma", ".aiff"}
SUPPORTED = VIDEO | IMAGE | AUDIO
INDEX = "素材.json"
SHEET = "素材预览"
EDITS = "剪辑"
VERSIONS = "成片"

def cmd(args, *, cwd=None, timeout=None, binary=False):
    p = sp.run([str(x) for x in args], cwd=cwd, capture_output=True, timeout=timeout,
               stdin=sp.DEVNULL, creationflags=getattr(sp, "CREATE_NO_WINDOW", 0))
    if p.returncode:
        msg = p.stderr.decode("utf-8", "replace").strip()
        raise ValueError(f"{Path(args[0]).name} 执行失败（{p.returncode}）\n{msg[-1900:]}")
    return p.stdout if binary else p.stdout.decode("utf-8", "replace")

def ff(*args, **kw):
    return cmd(["ffmpeg", "-v", "error", "-hide_banner", "-nostdin", "-n", *args], **kw)

def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))

def write_json(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    tmp.replace(path)

def relative(path, root):
    try:
        return Path(os.path.relpath(path, root)).as_posix()
    except ValueError:  # different Windows volumes
        return path.as_posix()

def natural(s):
    return tuple(int(v) if i%2 else v.casefold() for i,v in enumerate(re.split(r"(\d+)",str(s))))

def positive_float(v, default=0.0):
    try:
        result = float(Fraction(str(v)))
        return result if math.isfinite(result) and result > 0 else default
    except (ValueError, ZeroDivisionError):
        return default

def timecode(sec):
    t = max(0,round(float(sec)*1000))
    return f"{t//3600000:02}:{t//60000%60:02}:{t//1000%60:02}.{t%1000:03}"

def safe_name(s):
    if not isinstance(s, str) or not s.strip() or len(s)>100 or \
       re.search(r'[<>:"/\\|?*\x00-\x1f]', s) or s[-1] in ". " or s.startswith(".") or \
       re.fullmatch(r"(?:CON|PRN|AUX|NUL|COM\d|LPT\d)(?:\..*)?", s, re.I):
        raise ValueError(f"不能用作文件名或版本号 {s!r}")
    return s

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def check_tools():
    for tool in ("ffmpeg", "ffprobe"):
        if shutil.which(tool) is None:
            raise ValueError(f"找不到 {tool}，请检查 PATH。")

def probe(path):
    raw = json.loads(cmd(["ffprobe","-hide_banner","-v","error","-show_streams","-show_format",
                          "-of","json",str(path)],timeout=90))
    streams = raw.get("streams",[])
    v = next((x for x in streams if x["codec_type"]=="video" and not x.get("disposition",{}).get("attached_pic")),None)
    a = next((x for x in streams if x["codec_type"]=="audio"),None)
    if not v and not a:
        raise ValueError("没有可读取的画面或音轨")
    kind = ("image" if path.suffix.lower() in IMAGE else "video") if v else "audio"
    fc = positive_float(raw.get("format",{}).get("duration"))
    duration = positive_float((v or a).get("duration")) or fc
    if kind!="image" and not duration:
        raise ValueError("无法取得时长")
    a = a or {}
    v = v or {}
    angle = next((q["rotation"] for q in v.get("side_data_list",[]) if "rotation" in q),
                 v.get("tags",{}).get("rotate",0))
    angle = round(float(angle))%360
    w,h = int(v.get("width",0)),int(v.get("height",0))
    if angle in (90,270):
        w,h=h,w
    fps = positive_float(v.get("avg_frame_rate")) or positive_float(v.get("r_frame_rate"))
    return dict(kind=kind, duration=round(duration,6) if kind!="image" else 0,
                width=w,height=h,rotation=angle, fps=round(fps,6) if kind=="video" else 0,
                frames=int(positive_float(v.get("nb_frames"))),vcodec=v.get("codec_name"),
                video_index=v.get("index"),color_space=v.get("color_space"),transfer=v.get("color_transfer"),
                color_range=v.get("color_range"),pix_fmt=v.get("pix_fmt"),
                acodec=a.get("codec_name"),audio_index=a.get("index"),
                audio_duration=round(positive_float(a.get("duration")) or (fc if a else 0),6),
                sample_rate=int(positive_float(a.get("sample_rate"))),channels=a.get("channels",0))

def load_catalog(root):
    data = read_json(root/INDEX)
    if data.get("schema") != 1:
        raise ValueError("素材索引版本不兼容")
    return {item["id"]:item for item in data["items"]}

def verify_sources(root, catalog, ids):
    for uid in sorted(ids):
        data = catalog[uid]
        path = (root / data["path"]).resolve()
        if not path.is_file():
            raise ValueError(f"{uid} 源文件已移动或缺失，请重新定位 {path}")
        if path.stat().st_size != data["bytes"] or digest(path)!=data["sha256"]:
            raise ValueError(f"{uid} 源文件已改变。请重扫后显式选择新素材，不会静默替换旧镜头。")
