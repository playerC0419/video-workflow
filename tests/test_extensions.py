"""Synthetic, offline tests for reference guides, local retouching and continuation packages."""
from __future__ import annotations
from pathlib import Path
import json,sys,tempfile,unittest
from unittest.mock import patch
from xml.etree import ElementTree
import numpy as np
from PIL import Image
from test_nodes import fixture,ff,cfg
from spec import TYPES,FlowError,templates,preset,clean
from engine import execute
from library import add,catalog_of
from common import VERSIONS,read_json
from timeline import timeline
import reference,stock,retouch,vision,handoff,jianying,moment,health

def flow(name):return next(t["graph"] for t in templates() if t["id"]==name)

class Extensions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        cls.base=Path(cls.tmp.name);cls.root=cls.base/"project";cls.root.mkdir()
        cls.media=cls.base/"source";fixture(cls.media)
        ff("-i",cls.media/"双色.mp4","-i",cls.media/"环境声.wav","-t","2","-c:v","copy","-c:a","aac",cls.media/"test.mp4")
        cls.ids=add(cls.root,[cls.media])["ids"]
        cls.cat=catalog_of(cls.root);cls.files={m["name"]:m["id"] for m in cls.cat.values()}
        def mid(name):return next(m["id"] for m in cls.cat.values() if Path(m["path"]).name==name)
        cls.ref=mid("双色.mp4");cls.clip=mid("test.mp4");cls.sky=mid("天空.png");cls.park=mid("公园.png")
        cls.audio=mid("环境声.wav")
    @classmethod
    def tearDownClass(cls):cls.tmp.cleanup()

    def test_file_links_and_private_portability(self):
        graph=flow("remake")
        graph["nodes"][0]["config"].update(id=self.ref,cuts="1")
        graph["nodes"][1]["config"]["queries"]="private words"
        graph["nodes"][2]["config"]["picks"]=[dict(ref="b",key="wm111")]
        result=clean(graph,portable=True,retain_text=True)
        self.assertEqual(result,flow("remake"))
        g=preset([("r","repair",0,0,dict(at=2.3,box="[.1,.2,.3,.4]",instruction="私人要求",image=self.sky))],[])
        self.assertEqual(clean(g,True,True)["nodes"][0]["config"],TYPES["repair"]["defaults"])

    def test_guide_and_picks(self):
        g=flow("remake")
        g["nodes"][0]["config"].update(id=self.ref,cuts="0.8,1.3")
        g["nodes"][1]["config"].update(scope="local")
        g["nodes"].append(dict(id="alt",x=0,y=250,type="media",config=dict(ids=[self.sky,self.park,self.ref])))
        g["edges"].append({"from":"alt","to":"seek","port":"clips"})
        with patch("reference.vision.ready",return_value=False),patch("stock.get",side_effect=AssertionError("unexpected network")):
            r=execute(self.root,g,"seek","test")["nodes"]
            self.assertEqual([f["sec"] for f in r["reference"]["references"]],[.8,.5,.7])
            m=r["seek"]
            self.assertEqual(len(m["options"]),2)
            row=m["rows"][0];key=row["candidates"][-1]["key"]
            g["nodes"][2]["config"]["picks"]=[dict(ref=row["ref"]["fingerprint"],key=key)]
            output=execute(self.root,g,"out","test")["nodes"]["out"]
            self.assertEqual(output["seconds"],2.)
            self.assertEqual(output["shots"][0]["matched"],key)
            self.assertNotIn(self.ref,[s["src"] for s in output["shots"]])
            g["nodes"][0]["config"]["cuts"]="1"
            with self.assertRaisesRegex(FlowError,"切点已变动"):execute(self.root,g,"out","test")

    def test_auto_cuts_keep_entire_span(self):
        with patch("reference.vision.ready",return_value=False):
            guide,_=reference.analyze(self.root,self.cat,cfg("reference",id=self.ref),lambda *_:None)
        self.assertEqual(len(guide["references"]),2)
        self.assertEqual(guide["references"][0]["end"],guide["references"][1]["start"])
        self.assertAlmostEqual(sum(s["sec"] for s in guide["references"]),2.)
        with self.assertRaises(FlowError):
            reference.analyze(self.root,self.cat,cfg("reference",id=self.ref,cuts="1.2,1"),lambda *_:None)

    def test_search_privacy_and_license(self):
        for value in ["https://example.org","C:/本地素材","天.png","私人@邮箱","", "路"*85]:
            with self.assertRaises(FlowError):stock.public_words(value)
        info=dict(mime="video/webm",width=1280,height=720,duration=3,size=500,
                  metadata=[{"name":"video","value":"yes"}],
                  url="https://upload.wikimedia.org/wikipedia/commons/a/b.webm",
                  thumburl="https://thumb.wikimedia.org/wikipedia/commons/a/b.jpg",
                  extmetadata={"LicenseShortName":{"value":"CC0"},"Artist":{"value":"<a>姓名</a>"}})
        p=dict(videoinfo=[info],pageid=41,title="File:footage.webm")
        self.assertEqual(stock.parse(p,"video")["author"],"姓名")
        info["metadata"].append({"name":"audio","value":"yes"})
        self.assertIsNone(stock.parse(p,"video"))
        info["metadata"].pop()
        info["extmetadata"]["LicenseShortName"]["value"]="CC BY-NC 3.0"
        self.assertIsNone(stock.parse(p,"video"))
        for u in ["http://upload.wikimedia.org/wikipedia/commons/a", "https://127.0.0.1/a.jpg",
                  "https://upload.wikimedia.org@example.org/wikipedia/commons/", "https://upload.wikimedia.org/other"]:
            self.assertFalse(stock.trusted(u))
        self.assertFalse(stock.silent({"metadata":[dict(name="streams",value=[
            dict(value=[dict(name="type",value="Theora")]),dict(value=[dict(name="type",value="Vorbis")])])]}))

    def test_no_hidden_network(self):
        with patch("stock.get",side_effect=AssertionError("unexpected network")):
            with self.assertRaises(stock.Missing):stock.catalogue(self.root,"ocean","video",True,lambda:None)
            with self.assertRaises(stock.Missing):stock.poster(self.root,{"thumbUrl":"test"},True)

    def test_word_intent_and_frame_coordinates(self):
        for s,expected in [("把背景换成浅蓝色","background"),("去掉路人","erase"),("让这块更清晰","detail"),("给脸打码","blur")]:
            self.assertEqual(retouch.interpret(s),expected)
        with self.assertRaises(ValueError):retouch.interpret("把树换成一艘红色帆船")
        with self.assertRaises(ValueError):retouch.configure(cfg("repair",instruction="去掉路人"),"",{},2)
        with self.assertRaises(ValueError):retouch.configure(cfg("repair",bind="changed"),"new",{},2)
        with self.assertRaises(ValueError):retouch.region([.8,.1,.45,.1],[])
        with self.assertRaises(ValueError):retouch.region([0,0,1,1],[{"pts":[[2,4]],"size":.05}])
        for fps in [24,25,30,50,60]:
            c=cfg("repair",at=round(17/fps,6),action="light",box="[0.2,0.2,0.5,0.5]")
            op,_=retouch.configure(c,"",{},2)
            x=retouch.compile_ops([op],{},fps,fps*2,set())[0]
            self.assertEqual((x["first"],x["stop"]),(17,18))

    def test_video_filters_only_change_requested_pixels(self):
        img=np.random.default_rng(55).integers(0,255,(128,224,3),dtype=np.uint8)
        for action in ["light","warm","blur","cool","dark","replace","detail","erase","background"]:
            if action in retouch.FILES and not retouch.ready(action):continue
            c=cfg("repair",action=action,at=.32,duration=.08,box="[0.12,0.22,0.32,0.65]",
                  image=self.sky if action=="background" else "")
            if action=="replace":
                c["image"]=self.sky
                img=np.random.default_rng(55).integers(0,255,(126,224,3),dtype=np.uint8)
            op,_=retouch.configure(c,"",self.cat,2.)
            compiled=retouch.compile_ops([op],self.cat,25,50,set())
            draw=retouch.FrameRepair(self.root,self.cat,dict(repairs=compiled))
            self.assertIs(draw(7,img),img)
            changed=draw(8,img)
            area=retouch.paint_mask(op["box"],[],img.shape[1],img.shape[0])
            self.assertTrue(np.array_equal(changed[area==0],img[area==0]))
            if action!="background":self.assertTrue(np.any(changed!=img),action)
            self.assertIs(draw(10,img),img)
        retouch.model.cache_clear()

    def test_tracking_and_cut(self):
        rng=np.random.default_rng(6);im=rng.integers(20,240,(128,180,3),np.uint8)
        cfg0=cfg("repair",action="light",at=0,duration=.4,track=True,box="[0.2,0.2,0.5,0.5]")
        op,_=retouch.configure(cfg0,"",{},2)
        plan=dict(shots=[dict(start=0),dict(start=2)],repairs=retouch.compile_ops([op],{},25,50,set()))
        f=retouch.FrameRepair(self.root,self.cat,plan)
        a=f(0,im);moved=np.roll(im,4,axis=1);b=f(1,moved)
        self.assertGreater(np.count_nonzero(a!=im),0)
        self.assertGreater(np.count_nonzero(b!=moved),0)
        self.assertIs(f(2,moved),moved)
        self.assertIn("跟踪",plan["warnings"][0])

    def test_two_shots_audio_text_and_roundtrip(self):
        g=preset([("media","media",0,0,dict(ids=[self.clip])),("scan","split",100,0),
                  ("cut","arrange",200,0,dict(mode="source",sourceShape=True)),
                  ("pace","pace",300,0,dict(overlap=.2)),("text","words",400,0,dict(caption="一行",duration=1.4)),
                  ("another","words",500,0,dict(caption="第二行",kind="outro",duration=1)),
                  ("audio","sound",500,200,dict(id=self.audio)),("mix","mix",600,0),
                  ("repair","repair",700,0,dict(action="light",at=.44,box="[0.1,0.1,0.5,0.5]")),
                  ("out","out",800,0,dict(fps="auto",size="720"))],
                 [("media","scan","clips"),("scan","cut","clips"),("cut","pace","plan"),("pace","text","plan"),
                  ("text","another","plan"),("another","mix","plan"),("audio","mix","music"),
                  ("mix","repair","plan"),("repair","out","plan")])
        r=execute(self.root,g,"out","精修包检查",mode="preview",version="v1101")
        self.assertTrue(r["quality"]["full_decode"])
        a=handoff.package(self.root,r["tag"],[dict(at=.42,text="看这里")])
        self.assertEqual((a["frames"],a["clips"],a["audio"],a["text"]),(45,2,2,2))
        path=Path(a["path"]);doc=read_json(path/"接续编辑.json")
        self.assertEqual(len(ElementTree.parse(path/"时间线.xml").findall(".//clipitem")),4)
        self.assertEqual(doc["repairs"][0]["first"],11)
        self.assertTrue((path/"03 字幕.srt").is_file())
        self.assertTrue(all((path/c["file"]).is_file() for c in doc["clips"]+doc["audio"]))
        if jianying.state()["writer"]:
            self.assertTrue(a["draft"])
            d=read_json(path/jianying.NAME/"draft_content.json")
            self.assertEqual(d["duration"],1800000)
            self.assertEqual(len(d["tracks"]),5)
            self.assertTrue(all(Path(x["path"]).exists() for k in ("videos","audios") for x in d["materials"][k]))
        rec=dict(version="v1101",mode="preview",target="out",summary=r["nodes"]["out"],tag=r["tag"],name="检查")
        req=moment.process(self.root,rec,dict(frame=13,config=dict(instruction="把树换成一艘红色帆船"),task="request"))
        with Image.open(Path(req["path"])/"原帧.png") as im:self.assertEqual(im.size,(1280,720))
        self.assertTrue((Path(req["path"])/"选区.png").is_file())
        self.assertEqual(handoff.package(self.root,r["tag"],[])["path"],a["path"])

    def test_windows_version_fallback(self):
        import platform
        if not hasattr(platform,"_wmi_query"):return
        with patch.object(platform,"_wmi_query",side_effect=AssertionError("unexpected WMI")) as stub:
            health.prepare_platform()
            self.assertIs(platform._wmi_query,stub)
            self.assertEqual(platform.system(),"Windows")

    def test_export_and_independent_draft_copies(self):
        from workspace import Workspace
        import time
        ws=Workspace(self.base/"separate")
        try:
            item=ws.create("无损接续检查","polish")
            pid=item["id"];root=ws.folder(pid)
            mid=add(root,[self.media/"test.mp4"])["ids"][0]
            g=item["graph"];n={e["type"]:e["config"] for e in g["nodes"]}
            self.assertTrue(n["out"]["handoff"])
            n["media"].update(ids=[mid]);n["arrange"]["seconds"]=.6
            n["out"]["size"]="720"
            version=ws.update(pid,item["rev"],item["name"],g)["rev"]
            jid=ws.start(pid,"export",{"rev":version,"target":"out"})["id"]
            for _ in range(900):
                job=ws.job(jid)
                if job["status"] not in ("running","queued"):break
                time.sleep(.1)
            self.assertEqual(job["status"],"done",job.get("message"))
            pkg=job["result"]["handoff"]
            self.assertEqual((pkg["width"],pkg["height"],pkg["frames"]),(1280,720,15))
            self.assertEqual(ws.record(pid,"v0001")["handoff"]["path"],pkg["path"])
            if jianying.state()["writer"]:
                self.assertTrue(pkg["draft"])
                folder=self.base/"mock-drafts"
                folder.mkdir()
                sentinel=folder/"先前项目";sentinel.mkdir()
                f=sentinel/"keep.txt";f.write_text("original",encoding="utf8")
                with patch.object(jianying,"DRAFTS",folder):
                    a,b=[jianying.install_new(Path(pkg["path"]),"同名") for _ in range(2)]
                self.assertNotEqual(a["name"],b["name"])
                self.assertEqual(f.read_text(encoding="utf8"),"original")
                self.assertEqual(len(list(folder.iterdir())),3)
                for d in [a,b]:
                    p=Path(d["path"])
                    self.assertTrue((p/"draft_content.json").is_file())
                    self.assertEqual(read_json(p/"draft_meta_info.json")["draft_name"],d["name"])
        finally:ws.pool.shutdown(wait=True)

    def test_budget_respects_manual_choices(self):
        option=dict(key="wm9",source="Commons",title="Test",license="CC0",kind="video",duration=2,
                    formats=[dict(h=720,w=1280,size=20*1024**2)])
        ref=dict(fingerprint="abc",thumb="a",sec=1.)
        row=dict(ref=ref,query="ocean",candidates=[dict(key="wm9")])
        matches=dict(rows=[row],options={"wm9":option},guide=dict(src=self.ref,shape="16:9",fps=25),
                     method="test",offline=False)
        with patch("stock.obtain",return_value=self.cat[self.clip]) as grab:
            with self.assertRaisesRegex(FlowError,"下载上限"):
                reference.conform(self.root,matches,cfg("conform"),self.cat,lambda *_:None)
            grab.assert_not_called()
            opts=cfg("conform",picks=[dict(ref="abc",key="wm9")],inside=False)
            plan,_=reference.conform(self.root,matches,opts,self.cat,lambda *_:None)
            self.assertEqual(plan["shots"][0]["src"],self.clip)
            grab.assert_called_once()
if __name__=="__main__":unittest.main()
