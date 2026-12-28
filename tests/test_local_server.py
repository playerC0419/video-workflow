"""HTTP and job tests with throwaway fixtures. The running workbench is never touched."""
import http.client
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
import threading
import time
import unittest
from unittest.mock import patch
from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"studio"))
from server import Server,launch
from workspace import Workspace
from spec import FlowError,preset
from common import probe
import proxy
import workspace

class Local(unittest.TestCase):
    def setUp(self):
        self.temp=TemporaryDirectory()
        self.base=Path(self.temp.name)
        self.ws=Workspace(self.base/"工作台")
        self.pid=self.ws.list_projects()[0]["id"]
        self.folder=self.ws.folder(self.pid)
        self.http=Server(0,self.ws)
        self.thread=threading.Thread(target=self.http.serve_forever,kwargs={"poll_interval":.03},daemon=True)
        self.thread.start()
        self.key=None
        _,doc,headers=self.request("GET","/")
        self.key=re.search(r'name="flow-key" content="([^"]+)"',doc.decode())[1]
    def tearDown(self):
        self.http.shutdown();self.http.server_close()
        self.thread.join(5);self.ws.pool.shutdown()
        self.temp.cleanup()
    def request(self,method,route,body=None,headers=None):
        h={}
        if self.key:h["X-Flow-Key"]=self.key
        if isinstance(body,dict):body=json.dumps(body,ensure_ascii=False).encode();h["Content-Type"]="application/json"
        if headers:h.update(headers)
        conn=http.client.HTTPConnection("127.0.0.1",self.http.server_port,timeout=20)
        try:
            conn.request(method,route,body=body,headers=h)
            res=conn.getresponse()
            return res.status,res.read(),{k.lower():v for k,v in res.getheaders()}
        finally:conn.close()
    def api(self,name,data=None,status=200):
        code,raw,_=self.request("GET" if data is None else "POST","/api/"+name,data)
        self.assertEqual(code,status,raw[:160])
        return json.loads(raw)
    def until(self,job):
        for _ in range(600):
            item=self.api("job?id="+job)
            if item["status"] not in ("queued","running"):return item
            time.sleep(.05)
        self.fail("Job failed to finish")
    def test_local_and_static(self):
        self.assertEqual(self.http.server_address[0],"127.0.0.1")
        for path in ("viewer.js","style.css","brand.svg","ui.js","app.js","projects.js","inspector.js","review.js","graph.js","icons.js","studiofx.js","studiofx.css"):
            self.assertEqual(self.request("GET","/"+path)[0],200)
        self.assertEqual(self.request("GET","/api/bootstrap",headers={"X-Flow-Key":"expired"})[0],403)
        self.assertEqual(self.request("GET","/api/bootstrap",headers={"Sec-Fetch-Site":"cross-site"})[0],403)
        self.assertEqual(self.request("GET","/api/bootstrap",headers={"Origin":"https://example.org"})[0],403)
        self.assertEqual(self.request("GET","/api/bootstrap",headers={"Host":"example.org"})[0],403)
        self.assertEqual(self.request("GET","/server.py")[0],404)
        self.assertEqual(self.request("GET","/models/tokenizer.json")[0],404)
        self.assertEqual(self.request("GET","/")[2]["x-frame-options"],"DENY")
        self.assertEqual(self.api("state?pid="+self.pid)["rev"],1)
    def test_reuse_existing_instance(self):
        base=self.base/"未使用的工作区"
        link=self.base/"打开.txt"
        launch(base,self.http.server_port,link=link)
        self.assertFalse(base.exists());self.assertEqual(link.read_text(),self.http.origin)
    def test_revision_and_project_isolation(self):
        d=self.api("create",dict(name="甲",preset="blank"))
        self.assertNotEqual(d["id"],self.pid)
        body=dict(pid=d["id"],rev=d["rev"],name="乙",graph=d["graph"])
        self.assertEqual(self.api("update",body)["rev"],2)
        self.api("update",body,409)
        self.assertNotEqual(self.api("state?pid="+self.pid)["name"],"乙")
        failed=self.api("start",dict(pid=self.pid,rev=1,kind="plan",target="out"))
        result=self.until(failed["id"])
        self.assertEqual(result["status"],"error")
        self.assertEqual(result["node"],"source")
        self.assertFalse(self.ws.busy)
    def test_drop_open_source_and_ranges(self):
        f=self.base/"带 空格.PNG"
        Image.new("RGB",(640,360),"#ae926d").save(f)
        body=f.read_bytes()
        code,data,_=self.request("POST","/api/drop?pid="+self.pid+"&name=a%20b.PNG",body)
        self.assertEqual(code,200)
        copy=Path(json.loads(data)["path"])
        self.assertTrue(copy.is_relative_to(self.folder))
        self.assertEqual(copy.read_bytes(),body)
        job=self.api("start",dict(pid=self.pid,kind="import",sources=[str(copy)]))
        result=self.until(job["id"])
        self.assertEqual(result["status"],"done",result["message"])
        m=result["result"]["assets"][0]
        url=f'/source/{self.pid}/{m["id"]}'
        code,b,h=self.request("GET",url,headers={"Range":"bytes=3-29"})
        self.assertEqual(code,206);self.assertEqual(b,body[3:30]);self.assertEqual(h["content-range"],f"bytes 3-29/{len(body)}")
        self.assertEqual(self.request("GET",url,headers={"Range":"bytes=-19"})[1],body[-19:])
        self.assertEqual(self.request("GET",url,headers={"Range":"bytes=999999999-"})[0],416)
        self.assertEqual(int(self.request("HEAD",url)[2]["content-length"]),len(body))
        self.assertEqual(self.request("GET",f'/thumb/{self.pid}/{m["thumb"]}')[0],200)
        self.assertEqual(self.request("POST","/api/drop?pid="+self.pid+"&name=test.txt",b"text")[0],400)
        self.assertEqual(f.read_bytes(),body)
    def test_template_content_policy(self):
        raw=preset([("m","media",0,0,{"ids":["M001"]}),("i","idea",0,0,{"brief":"常用要求","sequence":"公园"}),
                    ("s","words",0,0,{"caption":"固定片尾"})],[])
        for keep in [True,False]:
            res=self.api("template",dict(name="模板",graph=raw,retain=keep))
            d=self.api("create",dict(name="新建",preset=res["id"]))
            nodes=d["graph"]["nodes"]
            self.assertEqual(nodes[0]["config"]["ids"],[])
            self.assertEqual(nodes[1]["config"]["brief"],"常用要求" if keep else "")
            self.assertEqual(nodes[2]["config"]["caption"],"固定片尾" if keep else "")
    def test_cancel_and_no_overlap(self):
        entered=threading.Event();release=threading.Event()
        def fake(*args,**kwargs):
            entered.set();release.wait(5)
            args[4]("cut","如果仍在运行",.1,None)
            return {}
        with patch.object(workspace,"execute",fake):
            job=self.api("start",dict(pid=self.pid,kind="preview",target="out",rev=1))["id"]
            self.assertTrue(entered.wait(5))
            self.api("start",dict(pid=self.pid,kind="plan",target="cut",rev=1),400)
            self.api("quit",{},400)
            self.api("cancel",{"id":job});release.set()
            self.assertEqual(self.until(job)["status"],"cancelled")
            self.assertFalse(self.ws.busy)
            self.assertFalse(self.ws.history(self.pid))
    def test_browser_proxy_seeks_inside_long_avi(self):
        f=self.base/"兼容浏览.avi"
        subprocess.run(["ffmpeg","-v","error","-nostdin","-n","-f","lavfi","-i","color=c=blue:s=240x136:r=8:d=49",
                        "-c:v","mjpeg","-threads","2",str(f)],check=True,timeout=60,
                        creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        j=self.api("start",dict(pid=self.pid,kind="import",sources=[str(f)]))
        mid=self.until(j["id"])["result"]["ids"][0]
        make=lambda sec:self.api("sample",dict(pid=self.pid,id=mid,at=sec))
        start=make(0)
        end=make(47.5)
        self.assertNotEqual(start["name"],end["name"])
        self.assertTrue(end["start"]<=47.5<=end["end"])
        dest=self.folder/proxy.CACHE/end["name"]
        report=probe(dest)
        self.assertEqual(report["vcodec"],"h264")
        self.assertLessEqual(report["duration"],21.01)
        mtime=dest.stat().st_mtime_ns
        self.assertEqual(make(47.5),end);self.assertEqual(mtime,dest.stat().st_mtime_ns)
        self.assertEqual(self.request("GET",f'/proxy/{self.pid}/{end["name"]}',headers={"Range":"bytes=0-9"})[0],206)
        self.api("sample",dict(pid=self.pid,id=mid,at=-1),400)
        self.api("sample",dict(pid=self.pid,id="M009",at=1),400)
        self.assertTrue(f.exists())

if __name__=="__main__":unittest.main(verbosity=2)
