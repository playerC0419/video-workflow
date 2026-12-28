"""Versioned, isolated projects, portable graph templates, jobs and render history."""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import threading
import time
import traceback
from spec import BASE,TYPES,PORTS,GROUPS,FlowError,clean,templates
from common import EDITS,VERSIONS,read_json,write_json,safe_name
from library import listing,add,retag
from engine import execute,signature

def uid(prefix):return prefix+secrets.token_hex(6)
def is_id(value,prefix):
    return isinstance(value,str) and bool(re.fullmatch(prefix+r"[0-9a-f]{12}",value))
def stamp():return time.strftime("%Y-%m-%d %H:%M:%S")
def model_ready():
    try:
        from vision import ready
        return ready()
    except ImportError:return False

class Cancelled(Exception):pass
class Conflict(Exception):pass

class Workspace:
    def __init__(self,root):
        self.root=Path(root).resolve()
        self.projects=self.root/"项目"
        self.templates=self.root/"模板"
        self.uploads=self.root/"临时导入"
        for p in [self.projects,self.templates,self.uploads]:p.mkdir(parents=True,exist_ok=True)
        self.lock=threading.RLock()
        self.jobs={}
        self.busy={}
        self.pool=ThreadPoolExecutor(max_workers=1,thread_name_prefix="flow")
        self.factory=templates()
        if not self.list_projects():self.create("我的工作流","story")
    def folder(self,pid):
        if not is_id(pid,"p"):raise FlowError("项目编号无效。")
        p=self.projects/pid
        if not (p/"流程.json").is_file():raise FlowError("找不到该项目。")
        return p
    def list_projects(self):
        items=[]
        for file in self.projects.glob("p*/流程.json"):
            try:
                data=read_json(file)
                items.append(dict(id=file.parent.name,name=data["name"],modified=data["modified"],count=len(data["graph"]["nodes"])))
            except (KeyError,ValueError,OSError):continue
        return sorted(items,key=lambda p:p["modified"],reverse=True)
    def presets(self):
        out=deepcopy(self.factory)
        for path in sorted(self.templates.glob("t*.json"),key=lambda p:p.stat().st_mtime,reverse=True):
            try:
                raw=read_json(path)
                out.append(dict(id=path.stem,name=raw["name"],graph=clean(raw["graph"],True,raw.get("retain",False)),
                                retain=bool(raw.get("retain")),icon="Workflow",
                                hint=("可复用模块" if raw.get("block") else "自定义模板")+" · "+raw["modified"][:10],own=True,block=bool(raw.get("block"))))
            except (ValueError,KeyError,OSError):continue
        return out
    def bootstrap(self):
        with self.lock:
            import jianying,retouch
            projects=self.list_projects()
            return dict(spec=TYPES,groups=GROUPS,ports=PORTS,templates=self.presets(),projects=projects,
                        model=model_ready(),free=shutil.disk_usage(self.root).free,root=str(self.root),
                        version="1.2",jy=jianying.state(),repair=retouch.status(),engine=bool(shutil.which("ffmpeg") and shutil.which("ffprobe")))
    def create(self,name,preset="story",raw=None):
        with self.lock:
            name=safe_name(str(name).strip()[:60] or "未命名流程")
            retain=False
            if raw is None:
                matches=[t for t in self.presets() if t["id"]==preset]
                if not matches:raise FlowError("该模板不存在。")
                raw=matches[0]["graph"]
                retain=matches[0].get("retain",False)
            graph=clean(raw,portable=True,retain_text=retain)
            pid=uid("p")
            folder=self.projects/pid
            folder.mkdir()
            (folder/EDITS).mkdir()
            d=dict(id=pid,name=name,created=stamp(),modified=stamp(),rev=1,graph=graph)
            write_json(folder/"流程.json",d)
            return self.state(pid)
    def state(self,pid):
        root=self.folder(pid)
        state=read_json(root/"流程.json")
        state["graph"]=clean(state["graph"])
        state.update(assets=listing(root),busy=self.busy.get(pid),history=self.history(pid))
        return state
    def update(self,pid,rev,name,graph):
        with self.lock:
            root=self.folder(pid)
            d=read_json(root/"流程.json")
            if d["rev"]!=rev:
                raise Conflict("其他窗口已更新该项目。请先下载当前流程，再重新载入，避免覆盖另一份修改。")
            graph=clean(graph)
            title=safe_name(str(name).strip()[:60] or "未命名流程")
            if graph!=d["graph"] or title!=d["name"]:
                d.update(graph=graph,name=title,modified=stamp(),rev=rev+1)
                write_json(root/"流程.json",d)
            return {"rev":d["rev"],"modified":d["modified"]}
    def template(self,name,graph,block=False,retain=False):
        with self.lock:
            d=dict(name=safe_name(str(name).strip()[:60]),modified=stamp(),graph=clean(graph,True,retain),
                   block=bool(block),retain=bool(retain))
            tid=uid("t")
            write_json(self.templates/(tid+".json"),d)
            return dict(id=tid,templates=self.presets(),graph=d["graph"])
    def history(self,pid):
        root=self.folder(pid);rows=[]
        for path in sorted((root/"记录").glob("v*.json"),reverse=True):
            try:
                r=read_json(path)
                if (root/VERSIONS/r["tag"]/r["file"]).is_file():
                    rows.append({k:r[k] for k in ("tag","mode","file","time","seconds","width","height","shots","target","version")})
            except (KeyError,ValueError,OSError):continue
        return rows
    def snap(self,pid,version):
        if not re.fullmatch(r"v\d{4,8}",version):raise FlowError("版本号不符合要求")
        root=self.folder(pid)
        return read_json(root/"记录"/(version+".json"))
    def feedback(self,pid,version,notes):
        self.snap(pid,version)
        if not isinstance(notes,list) or len(notes)>500:raise FlowError("修改清单无效")
        result=[]
        for item in notes:
            if not isinstance(item,dict) or not isinstance(item.get("text"),str) or not 0<=float(item["at"])<864000:
                raise FlowError("标记内容有误")
            result.append(dict(at=round(float(item["at"]),3),text=item["text"][:1500]))
        write_json(self.folder(pid)/"反馈"/(version+".json"),result)
        return result
    def record(self,pid,version):
        r=self.snap(pid,version)
        import handoff
        r["handoff"]=handoff.status(self.folder(pid)/handoff.FOLDER/r["tag"])
        tasks=self.folder(pid)/"精修单"
        r["requests"]=[dict(name=path.name,ready=(path/"精修图.png").is_file()) for path in sorted(tasks.glob(version+"-f*"))
                       if (path/"精修单.json").is_file() and re.fullmatch(r"v\d{4,8}-f\d{7,9}-[a-f0-9]{6}",path.name)]
        notes=self.folder(pid)/"反馈"/(version+".json")
        r["notes"]=read_json(notes) if notes.exists() else []
        return r
    def label(self,pid,mid,tags):
        with self.lock:
            if pid in self.busy:raise FlowError("当前项目正在运行。完成后再修改标签。")
            return retag(self.folder(pid),mid,tags)
    def start(self,pid,kind,body):
        with self.lock:
            if self.busy.get(pid):raise FlowError("该项目已有任务，请先等待或停止上次运行。")
            if kind not in ("import","plan","preview","export","handoff","fill"):raise FlowError("未知操作")
            root=self.folder(pid);doc=read_json(root/"流程.json")
            if kind!="import" and body.get("rev")!=doc["rev"]:raise Conflict("流程有更新，请重新载入项目。")
            jid=uid("j")
            for k in list(self.jobs):
                if len(self.jobs)<24:break
                if self.jobs[k]["status"] not in ("queued","running"):self.jobs.pop(k,None)
            self.busy[pid]=jid
            self.jobs[jid]=dict(id=jid,pid=pid,kind=kind,status="queued",node="",message="已排队",
                               progress=0,cancel=False,done={},started=stamp())
            self.pool.submit(self._run,jid,root,doc,body)
            return {"id":jid}
    def cancel(self,jid):
        with self.lock:
            job=self.jobs.get(jid)
            if not job:raise FlowError("任务不存在")
            if job["status"] in ("queued","running"):
                job.update(cancel=True,message="正在停止，请等当前步骤结束…")
            return {"ok":True}
    def job(self,jid):
        with self.lock:
            if jid not in self.jobs:raise FlowError("任务已结束或工作台已重新启动。")
            return deepcopy(self.jobs[jid])
    def _run(self,jid,root,doc,body):
        j=self.jobs[jid];pid=j["pid"];kind=j["kind"]
        partial={}
        def progress(node,msg,p,record=None):
            with self.lock:
                if j["cancel"]:raise Cancelled()
                j.update(node=node,message=msg,progress=round(min(1,max(p,0)),4))
                if record:j["done"][node]=record["summary"]
                if record and record["type"] in ("guide","matches"):partial[node]=record
        def done(**kwargs):
            import sys
            if "vision" in sys.modules:sys.modules["vision"].release()
            if "retouch" in sys.modules:sys.modules["retouch"].model.cache_clear()
            with self.lock:
                self.busy.pop(pid,None);j.update(finished=stamp(),**kwargs)
        try:
            j["status"]="running"
            progress("","正在准备",0)
            if kind=="handoff":
                import handoff
                rec=self.record(pid,body["version"])
                pkg=handoff.package(root,rec["tag"],rec["notes"],lambda m,p:progress("",m,p))
                result=dict(handoff=pkg,version=rec["version"])
            elif kind=="fill":
                rec=self.record(pid,body["version"])
                name=body["request"]
                if not any(s["name"]==name and s["ready"] for s in rec["requests"]):raise FlowError("精修图还没有放入这份精修单。")
                p=root/"精修单"/name
                if p.is_symlink() or (p/"精修图.png").is_symlink():raise FlowError("仅支持本机精修图文件。")
                cfg=read_json(p/"精修单.json")["config"]
                result=add(root,[p/"精修图.png"],False,lambda m,p:progress("",m,p))
                if not result["ids"]:raise FlowError("精修图无法读入，请确认 PNG 格式。")
                result.update(config={**cfg,"action":"replace","image":result["ids"][0]},version=rec["version"])
            elif kind=="import":
                result=add(root,body["sources"],bool(body.get("recursive",False)),lambda m,p:progress("",m,p))
                if not result["ids"]:
                    raise FlowError((result["issues"] or [{"error":"没有找到可用素材"}])[0]["error"])
            else:
                target=body.get("target")
                if not isinstance(target,str):raise FlowError("请指定运行终点。")
                largest=max([0]+[int(p.stem[1:]) for p in (root/EDITS).glob("v*.json") if p.stem[1:].isdigit()])
                version=f"v{largest+1:04}"
                result=execute(root,doc["graph"],target,doc["name"],progress,kind,version)
                if "tag" in result:
                    last=result["nodes"][target];tag=result["tag"]
                    snap=dict(version=version,tag=tag,file=result["file"],time=stamp(),mode=kind,target=target,name=doc["name"],
                              width=last["width"],height=last["height"],seconds=last["seconds"],shots=len(last["shots"]),
                              graph=doc["graph"],summary=last,quality=result["quality"],warnings=result["warnings"])
                    write_json(root/"记录"/(version+".json"),snap)
                    result["history"]=self.history(pid);result["version"]=version
                    if kind=="export" and any(n["id"]==target and n["config"].get("handoff") for n in doc["graph"]["nodes"]):
                        import handoff
                        try:
                            result["handoff"]=handoff.package(root,tag,[],lambda m,p:progress(target,m,.94+.059*p))
                        except Cancelled:raise
                        except Exception as exc:
                            result["warnings"].append("成片已保留，精修包可重试 · "+str(exc)[:200])
                            write_json(root/"记录"/(version+".json"),snap)
                else:
                    write_json(root/"最近运行.json",dict(graph=signature(doc["graph"]),result=result))
            done(status="done",progress=1,result=result,message="已完成")
        except Cancelled:
            done(status="cancelled",message="已停止，已生成的版本不受影响。")
        except Exception as ex:
            if not isinstance(ex,(FlowError,ValueError,FileNotFoundError)):
                try:(root/"最近错误.log").write_text(traceback.format_exc(),encoding="utf-8")
                except Exception:pass
            extra=dict(partial=partial,assets=listing(root)) if partial else {}
            done(status="error",message=str(ex)[:1200],node=getattr(ex,"node",None) or j.get("node",""),**extra)
