"""Local, no-account node editor. Only registered assets and generated outputs are served."""
from __future__ import annotations
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit,parse_qs,unquote,quote
import argparse
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
import urllib.request
from spec import BASE,FlowError
from storage import WORKSPACE,local_temp
from workspace import Workspace,Conflict,uid
from common import SUPPORTED, VERSIONS, safe_name
from library import catalog_of
import proxy

HOST="127.0.0.1"
DEFAULT_PORT=18743
UI=BASE.parent/"docs"/"ui"
APP="cut-video.flow.v1"
STATIC={"index.html","app.js","inspector.js","review.js","projects.js","graph.js","ui.js","icons.js","style.css","brand.svg","viewer.js","studiofx.js","studiofx.css"}
MIMES={".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".svg":"image/svg+xml",".html":"text/html; charset=utf-8",
       ".mp4":"video/mp4",".m4a":"audio/mp4",".wav":"audio/wav",".mov":"video/quicktime",".csv":"text/csv; charset=utf-8",".jpg":"image/jpeg"}

class Server(ThreadingHTTPServer):
    daemon_threads=True
    allow_reuse_address=False
    def __init__(self,port,workspace):
        super().__init__((HOST,port),Handler)
        self.workspace=workspace
        self.origin=f"http://{HOST}:{self.server_port}"
        self.token=secrets.token_urlsafe(28)
        self.active=time.monotonic()
        self.picker=threading.Lock()
        self.proxy_lock=threading.Lock()

class Handler(BaseHTTPRequestHandler):
    server_version="CutVideo"
    def log_message(self,*_):pass
    def headers_for(self,status,ct,n):
        self.send_response(status)
        self.send_header("Content-Type",ct)
        self.send_header("Content-Length",str(n))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("X-Frame-Options","DENY")
        self.send_header("Cross-Origin-Resource-Policy","same-origin")
        self.send_header("Referrer-Policy","no-referrer")
        if ct.startswith("text/html"):
            js="'self'" if self.path in ("/","/index.html") or self.path.startswith("/?") else "'unsafe-inline'"
            self.send_header("Content-Security-Policy",f"default-src 'none'; script-src {js}; connect-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
    def send(self,obj,status=200,ct="application/json; charset=utf-8"):
        data=obj if isinstance(obj,bytes) else json.dumps(obj,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode()
        self.headers_for(status,ct,len(data))
        self.end_headers()
        if self.command!="HEAD":self.wfile.write(data)
    def fail(self,exc,status=400):
        self.send(dict(error=str(exc),node=getattr(exc,"node",None)),status)
    def file(self,path,base=None):
        path=path.resolve()
        if (base and not path.is_relative_to(base.resolve())) or not path.is_file():
            raise FileNotFoundError("文件不存在")
        size=path.stat().st_size
        begin=0; end=size-1
        rng=self.headers.get("Range")
        if rng:
            m=re.fullmatch(r"bytes=(\d*)-(\d*)",rng)
            if not m or not (m[1] or m[2]):return self.fail("范围无效",416)
            if m[1]:
                begin=int(m[1]);end=min(int(m[2]),size-1) if m[2] else size-1
            else:begin=max(0,size-int(m[2]))
            if begin>=size or begin>end:return self.fail("范围无效",416)
        ct=MIMES.get(path.suffix.lower()) or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        with path.open("rb") as stream:
            self.headers_for(206 if rng else 200,ct,end-begin+1)
            self.send_header("Accept-Ranges","bytes")
            if rng:self.send_header("Content-Range",f"bytes {begin}-{end}/{size}")
            self.end_headers()
            if self.command=="HEAD":return
            stream.seek(begin);count=end-begin+1
            while count:
                block=stream.read(min(262144,count))
                if not block:break
                self.wfile.write(block);count-=len(block)
    def is_local(self):
        if self.headers.get("Host")!=self.server.origin[7:]:return False
        if self.command=="GET" and self.path=="/" and self.headers.get("Sec-Fetch-Mode")=="navigate":
            return True
        return (self.headers.get("Origin",self.server.origin)==self.server.origin
                and self.headers.get("Sec-Fetch-Site","none") in ("same-origin","none"))
    def process(self):
        if not self.is_local():return self.fail("只允许本机工作台访问。",403)
        parsed=urlsplit(self.path);path=unquote(parsed.path)
        q={k:v[0] for k,v in parse_qs(parsed.query).items()}
        ws=self.server.workspace
        token=self.headers.get("X-Flow-Key","")
        if path.startswith("/api/") and not secrets.compare_digest(token,self.server.token):
            return self.fail("工作台已重启，请刷新页面。",403)
        self.server.active=time.monotonic()
        if self.command in ("GET","HEAD"):
            if path=="/ping":return self.send({"app":APP})
            if path in ("/","/index.html"):
                data=(BASE/"index.html").read_text(encoding="utf-8").replace("__FLOW_KEY__",self.server.token)
                return self.send(data.encode(),200,"text/html; charset=utf-8")
            if path[1:] in STATIC:return self.file(UI/path[1:],UI)
            if path=="/api/bootstrap":return self.send(ws.bootstrap())
            if path=="/api/state":return self.send(ws.state(q["pid"]))
            if path=="/api/job":return self.send(ws.job(q["id"]))
            if path=="/api/record":return self.send(ws.record(q["pid"],q["version"]))
            if path=="/api/health":return self.send({"model":ws.bootstrap()["model"]})
            parts=path.split("/")
            if len(parts)==4 and parts[1]=="proxy":
                _,_,pid,name=parts
                if not re.fullmatch(proxy.NAME,name):raise FileNotFoundError("片段不存在。")
                folder=ws.folder(pid)/proxy.CACHE
                return self.file(folder/name,folder)
            if len(parts)==4 and parts[1]=="thumb":
                _,_,pid,name=parts;root=ws.folder(pid)
                if not re.fullmatch(r"M\d+-[a-f0-9]{12}-\d+\.jpg",name):raise FileNotFoundError("缩略图不存在")
                return self.file(root/"缩略图"/name,root/"缩略图")
            if len(parts)==4 and parts[1]=="source":
                _,_,pid,mid=parts;root=ws.folder(pid)
                item=catalog_of(root).get(mid)
                if not item or item.get("superseded"):raise FileNotFoundError("原片已变更")
                media=(root/item["path"]).resolve()
                if media.suffix.lower() not in SUPPORTED:raise FileNotFoundError("路径无效")
                return self.file(media)
            if len(parts)==5 and parts[1]=="out":
                _,_,pid,tag,name=parts
                if not re.fullmatch(r"v\d{4,8}(-预览)?",tag):raise FileNotFoundError("无效版本")
                folder=ws.folder(pid)/VERSIONS/tag
                if not (Path(name).suffix in {".mp4",".jpg",".csv",".srt"} or name=="审片.html") or "/" in name or "\\" in name:
                    raise FileNotFoundError("无效输出")
                return self.file(folder/name,folder)
            return self.fail("未找到页面",404)
        if self.headers.get("Origin",self.server.origin)!=self.server.origin:return self.fail("来源无效",403)
        length=int(self.headers.get("Content-Length","0"))
        if path=="/api/drop":
            root=ws.folder(q["pid"])
            name=safe_name(q["name"])
            if Path(name).suffix.lower() not in SUPPORTED:raise FlowError("不支持该文件类型。")
            if length<=0 or length+250*1024**2>shutil.disk_usage(root).free:
                raise FlowError("磁盘剩余空间不足，请使用「选择文件」直接引用原片。")
            folder=root/"拖入文件"/uid("d")
            folder.mkdir(parents=True)
            tmp=folder/"上传中.part";dest=folder/name
            try:
                with tmp.open("xb") as f:
                    while length:
                        b=self.rfile.read(min(length,512*1024))
                        if not b:raise FlowError("未能完整读取文件。")
                        f.write(b);length-=len(b)
                tmp.replace(dest)
            finally:tmp.unlink(missing_ok=True)
            return self.send({"path":str(dest)})
        if length<=0 or length>10*1024*1024:raise FlowError("请求体超出范围。")
        if self.headers.get_content_type()!="application/json":raise FlowError("请使用 JSON")
        body=json.loads(self.rfile.read(length).decode("utf-8"))
        if not isinstance(body,dict):raise FlowError("请求内容错误。")
        pid=body.get("pid")
        if path=="/api/create":return self.send(ws.create(body["name"],body.get("preset","story"),body.get("graph")))
        if path=="/api/update":return self.send(ws.update(pid,body["rev"],body["name"],body["graph"]))
        if path=="/api/template":return self.send(ws.template(body["name"],body["graph"],body.get("block",False),body.get("retain") is True))
        if path=="/api/start":return self.send(ws.start(pid,body["kind"],body))
        if path=="/api/cancel":return self.send(ws.cancel(body["id"]))
        if path=="/api/sample":
            with self.server.proxy_lock:
                return self.send(proxy.sample(ws.folder(pid),body["id"],body.get("at",0)))
        if path=="/api/retag":return self.send(ws.label(pid,body["id"],body["tags"]))
        if path=="/api/notes":return self.send(ws.feedback(pid,body["version"],body["notes"]))
        if path=="/api/moment":
            from moment import process
            from retouch import model
            if pid in ws.busy:raise FlowError("请先等待当前处理结束。")
            with self.server.proxy_lock:
                try:r=process(ws.folder(pid),ws.snap(pid,body["version"]),body)
                finally:model.cache_clear()
            return self.send(r)
        if path=="/api/editor":
            import jianying,handoff
            r=ws.snap(pid,body["version"])
            folder=ws.folder(pid)/handoff.FOLDER/r["tag"]
            if not handoff.status(folder):raise FlowError("请先生成此版本的精修包。")
            if body.get("action")=="add":
                if not handoff.status(folder)["draft"]:raise FlowError("这个版本没有通过草稿检查。")
                return self.send(jianying.install_new(folder,r["name"]+"_"+r["tag"]))
            if body.get("action")=="open" and jianying.EXE.is_file():
                os.startfile(str(jianying.EXE))
                return self.send(dict(ok=True))
            raise FlowError("没有找到已安装的剪映专业版。")
        if path=="/api/pick":
            if not self.server.picker.acquire(False):raise FlowError("已经有一个文件选择窗口。")
            try:
                exe=Path(sys.executable)
                if exe.name.lower()=="pythonw.exe":exe=exe.with_name("python.exe")
                p=subprocess.run([str(exe),"-X","utf8",str(BASE/"pick.py"),body.get("pick","files")],
                                 stdin=subprocess.DEVNULL,capture_output=True,timeout=900,
                                 creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
                if p.returncode:raise FlowError("无法打开系统选择器，请改用粘贴本机路径。")
                return self.send({"paths":json.loads(p.stdout.decode("utf-8"))})
            finally:self.server.picker.release()
        if path=="/api/folder":
            folder=ws.folder(pid)
            if body.get("version"):
                r=ws.snap(pid,body["version"])
                if body.get("package"):folder=folder/"精修包"/r["tag"]
                elif body.get("request"):
                    task=body["request"]
                    if not any(t["name"]==task for t in ws.record(pid,body["version"])["requests"]):raise FlowError("未找到精修单。")
                    folder=folder/"精修单"/task
                else:folder=folder/VERSIONS/r["tag"]
            if not folder.is_dir():raise FlowError("找不到项目目录。")
            os.startfile(str(folder))
            return self.send(dict(ok=True))
        if path=="/api/quit":
            if ws.busy:raise FlowError("有正在运行的任务，请等待或先停止。")
            self.send({"ok":True});threading.Thread(target=self.server.shutdown,daemon=True).start();return
        return self.fail("请求不存在",404)
    def dispatch(self):
        try:self.process()
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
        except Conflict as err:self.fail(err,409)
        except FileNotFoundError as err:self.fail(err,404)
        except (KeyError,ValueError,TypeError,RuntimeError,OSError,subprocess.TimeoutExpired) as err:self.fail(err)
        except Exception as err:
            import traceback
            (self.server.workspace.root/"服务错误.log").write_text(traceback.format_exc(),encoding="utf-8")
            self.fail("工作台操作失败，详情已写入工作区。",500)
    do_GET=dispatch
    do_HEAD=dispatch
    do_POST=dispatch

def launch(root,port=DEFAULT_PORT,open_tab=False,link=None):
    if port:
        addr=f"http://{HOST}:{port}"
        try:
            bare=urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with bare.open(addr+"/ping",timeout=1) as r:
                if json.load(r).get("app")==APP:
                    if open_tab:webbrowser.open(addr)
                    if link:link.write_text(addr,encoding="utf-8")
                    return
        except Exception:pass
    ws=Workspace(root)
    try:server=Server(port,ws)
    except OSError:
        if not port:raise
        server=Server(0,ws)
    if link:link.write_text(server.origin,encoding="utf-8")
    if sys.stdout:print(server.origin,flush=True)
    if open_tab:webbrowser.open(server.origin)
    try:server.serve_forever(poll_interval=.3)
    finally:
        server.server_close()
        ws.pool.shutdown(wait=True)
if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",type=Path,default=WORKSPACE)
    parser.add_argument("--port",type=int,default=DEFAULT_PORT)
    parser.add_argument("--open",action="store_true")
    parser.add_argument("--link",type=Path)
    args=parser.parse_args()
    local_temp(args.root)
    launch(args.root,args.port,args.open,args.link)
