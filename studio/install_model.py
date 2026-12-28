"""Optional, manual installation of the pinned Chinese-CLIP model. No footage leaves the PC."""
import concurrent.futures
import hashlib
import os
from pathlib import Path
import time
import urllib.request

from storage import MODELS as BASE
REV="f26904860903e70e050b8f48255e5f48401816e9"
MODEL="Xenova/chinese-clip-vit-base-patch16"
ARTIFACTS={
    "preprocessor_config.json":(546,"61a78fdd2c7ac17b54b6190c0f4cb23423192c535003d52528d01e318a47608b"),
    "tokenizer.json":(439124,"7dfbf1966ebf99d471c3796e9b457329d2b2182b817e144f1e904b957745c839"),
    "onnx/model_quantized.onnx":(190842404,"a2c2849329eafb24100acec5a9421a39f8cb445296444c5c98855b69e5e7a751")
}

def checked(p,size,sha):
    if p.is_file() and p.stat().st_size==size:
        with p.open("rb") as f:
            return hashlib.file_digest(f,"sha256").hexdigest()==sha
    return False

def fetch(name,size,sha,model=MODEL,revision=REV):
    dest=BASE/Path(name).name
    if checked(dest,size,sha):return
    temp=BASE/("parts-"+sha[:10]);temp.mkdir(exist_ok=True)
    step=1024*1024
    files=[temp/str(i) for i in range(0,size,step)]
    def part(f):
        i=int(f.name);end=min(size,i+step)-1
        if f.exists() and f.stat().st_size==end-i+1:return
        for n in range(8):
            host=("huggingface.co","huggingface.co","hf-mirror.com")[n%3]
            ref="main" if n%2==0 else revision
            url=f"https://{host}/{model}/resolve/{ref}/{name}"
            try:
                req=urllib.request.Request(url,headers={"Range":f"bytes={i}-{end}"})
                with urllib.request.urlopen(req,timeout=48) as r:
                    data=r.read(end-i+2)
                    if len(data)!=end-i+1:raise OSError("incomplete block")
                    if i or size>step:
                        if r.status!=206 or r.headers.get("Content-Range")!=f"bytes {i}-{end}/{size}":
                            raise OSError("range unsupported")
                f.write_bytes(data)
                return
            except (OSError,ValueError) as exc:
                if n==7:print("Incomplete block",i,type(exc).__name__,flush=True);return
                time.sleep(.4*(n+1))
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for j,_ in enumerate(pool.map(part,files),1):
            if j%10==0 or j==len(files):print(f"{name} {j}/{len(files)}",flush=True)
    if any(not f.is_file() for f in files):raise RuntimeError("有分块未完成，再运行将从断点继续。")
    packed=temp/"model.part"
    with packed.open("wb") as w:
        for f in files:w.write(f.read_bytes())
    if not checked(packed,size,sha):raise RuntimeError("下载文件校验未通过，没有安装。")
    os.replace(packed,dest)
    for f in files:f.unlink()
    temp.rmdir()
    print("Verified",name,flush=True)
if __name__=="__main__":
    BASE.mkdir(exist_ok=True,parents=True)
    for name,(size,sha) in ARTIFACTS.items():fetch(name,size,sha)
