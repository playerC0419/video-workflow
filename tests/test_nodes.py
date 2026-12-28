"""Isolated regression suite for the local node editor. No user files are imported."""
from __future__ import annotations
import json
import math
from copy import deepcopy
from pathlib import Path
import sys
import subprocess
import tempfile
import time
import unittest
import wave

from PIL import Image,ImageDraw
import numpy as np

STUDIO=Path(__file__).resolve().parents[1]/"studio"
sys.path.insert(0,str(STUDIO))
from spec import TYPES,FlowError,clean,order,preset,templates
from director import arrange,explain,allocate
from engine import execute,srt,signature
from library import add,catalog_of,retag,listing
from workspace import Workspace,Conflict
from common import VERSIONS,read_json,write_json
from encode import silent_inputs
from export import verify_version

def cfg(kind,**extra):
    return dict(deepcopy(TYPES[kind]["defaults"]),**extra)
def ff(*args):
    subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-nostdin","-n",*map(str,args)],
                   stdin=subprocess.DEVNULL,capture_output=True,check=True,timeout=60,
                   creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
def fixture(folder):
    folder.mkdir(exist_ok=True)
    for name,color,shape in [("天空","#549ce5",(480,270)),("公园","#3a9b4f",(200,400)),("晚霞","#f27843",(320,320))]:
        im=Image.new("RGB",shape,color)
        draw=ImageDraw.Draw(im)
        draw.ellipse((50,50,145,145),fill="#fbead2")
        im.save(folder/(name+".png"))
    noise=(np.random.default_rng(123).normal(0,800,48000*4)).astype("<i2")
    with wave.open(str(folder/"环境声.wav"),"wb") as w:
        w.setparams((1,2,48000,len(noise),"NONE","NONE"))
        w.writeframes(noise.tobytes())
    ff("-f","lavfi","-i","color=c=red:size=352x198:rate=25:duration=1",
       "-f","lavfi","-i","color=c=blue:size=352x198:rate=25:duration=1",
       "-filter_complex","[0:v][1:v]concat=n=2:v=1:a=0[v]","-map","[v]","-an",
       "-c:v","libx264","-pix_fmt","yuv420p",folder/"双色.mp4")
    ff("-f","lavfi","-i","anullsrc=r=48000:cl=stereo:d=2","-c:a","pcm_s16le",folder/"静音.wav")

class Structure(unittest.TestCase):
    def test_factory_recipes(self):
        samples=templates()
        self.assertEqual(len(samples),7)
        expected={"story","remake","polish","mood","long","photo","blank"}
        self.assertEqual({s["id"] for s in samples},expected)
        for s in samples:
            g=clean(s["graph"])
            self.assertEqual(g,clean(g,True))
            if g["nodes"]:self.assertEqual(order(g,"out")[-1][0]["type"],"out")
    def test_types_loops_and_ports(self):
        for nodes,edges in [
         ([("m","media"),("c","arrange")],[("m","c","idea")]),
         ([("c","grade"),("x","pace")],[("x","c","plan"),("c","x","plan")]),
         ([("a","media"),("b","media"),("c","arrange")],[("a","c","clips"),("b","c","clips")]),
         ([("a","out")],[("missing","a","plan")])]:
            with self.assertRaises(FlowError):preset([(n,t,0,0) for n,t in nodes],edges)
        g=preset([("m","media",0,0),("x","out",0,0)],[])
        self.assertEqual(len(order(g,"m")),1)
        with self.assertRaises(FlowError) as err:order(g,"x")
        self.assertEqual(err.exception.node,"x")
    def test_unknown_shapes(self):
        with self.assertRaises(FlowError):preset([("m","grade",0,0,{"sat":math.inf})],[])
        with self.assertRaises(FlowError):preset([("m","idea",0,0,{"mood":"none"})],[])
        with self.assertRaises(FlowError):preset([("m","out",0,0,{"size":540})],[])
        with self.assertRaises(FlowError):preset([("m","mix",0,0,{"mute":"false"})],[])
        with self.assertRaises(FlowError):preset([("m","frame",0,0,{"x":-.001})],[])
    def test_private_fields_cleared(self):
        raw=preset([("m","media",0,0,{"ids":["M001"]}),("i","idea",0,0,{"brief":"旧想法","duration":12,"sequence":"旧顺序"}),
            ("w","words",0,0,{"caption":"旧字幕"}),("s","sound",0,0,{"id":"M123","start":4}),
            ("e","edit",0,0,{"base":"旧版本","edits":[{"index":0}]}),
            ("o","out",0,0,{"title":"私有名称","size":"720"})],[])
        g=clean(raw,True)
        self.assertNotIn("旧",json.dumps(g,ensure_ascii=False))
        self.assertNotIn("M001",str(g))
        self.assertNotIn("M123",str(g))
        self.assertEqual(g["nodes"][1]["config"]["duration"],12)
        self.assertEqual(g["nodes"][-1]["config"]["size"],"720")
        self.assertEqual(raw["nodes"][0]["config"]["ids"],["M001"])
    def test_chinese_intent(self):
        c=explain({"brief":"从晨光到夜色，温暖舒缓"})
        self.assertEqual(c["cues"],["晨光","夜色"])
        self.assertTrue(c["first"] and c["last"])
        self.assertEqual(c["style"],"warm");self.assertEqual(c["mood"],"slow")
        c=explain({"brief":"先看海，再看到人。最后留下落日，节奏舒缓，保留原声。竖屏，一分半。"})
        self.assertEqual(c["cues"],["海","人","落日"])
        self.assertEqual(c["duration"],90)
        self.assertEqual(c["shape"],"9:16")
        self.assertEqual(explain({"brief":"夜景结尾，二十秒"})["duration"],20)
        self.assertEqual(explain({"brief":"最后3秒保留原声，总时长1分15秒"})["duration"],75)
        self.assertEqual(explain({"brief":"横屏，去掉原声，不要雨天","sequence":"大海\n回家"})["omit"],["雨天"])
        self.assertEqual(explain({"brief":"横屏，去掉原声，不要雨天","sequence":"大海\n回家"})["cues"],["大海","回家"])
        self.assertTrue(explain({"brief":"静音"})["mute"])
        self.assertFalse(explain({"brief":"不要静音"})["mute"])
        self.assertEqual(explain({"brief":"竖屏，快剪，20秒","duration":7,"mood":"slow","shape":"4:5"})["duration"],7)
    def test_typical_srt(self):
        self.assertEqual(srt("1\n00:00:00,200 --> 00:00:01,200\n字幕一\n第二行\n\n2\n00:00:02.000 --> 00:00:03.040\n字幕二")[-1],(2,3.04,"字幕二"))
        with self.assertRaises(FlowError):srt("00:00:05,200 --> 00:00:01,200\n错误")
        with self.assertRaises(FlowError):srt("无时间码")
    def test_duration_budget(self):
        self.assertEqual(allocate([1000,2000,5000],7300),[1000,2000,4300])
        self.assertEqual(sum(allocate([200,22,100,21],25)),25)
        self.assertEqual(allocate([100,200,300],2000),[100,200,300])
    def test_project_conflict_and_template(self):
        with tempfile.TemporaryDirectory() as t:
            w=Workspace(Path(t));self.addCleanup(w.pool.shutdown)
            d=w.create("测试","blank");pid=d["id"]
            self.assertEqual(w.update(pid,1,"修改标题",d["graph"])["rev"],2)
            with self.assertRaises(Conflict):w.update(pid,1,"过期窗口",d["graph"])
            block=w.template("冷色",preset([("g","grade",10,10,{"look":"cool"})],[]),True)
            self.assertTrue(any(t.get("block") for t in w.presets()))
            d2=w.create("重复使用",block["id"])
            self.assertNotEqual(d2["id"],pid)
            self.assertEqual(d2["graph"]["nodes"][0]["config"]["look"],"cool")
            with self.assertRaises(FlowError):w.folder("../" + pid)
            with self.assertRaises(FlowError):w.start(pid,"unknown",{})

class Pipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory()
        cls.folder=Path(cls.temp.name)/"原素材"
        cls.root=Path(cls.temp.name)/"工程";cls.root.mkdir()
        fixture(cls.folder)
        result=add(cls.root,[cls.folder])
        assert len(result["ids"])==6,result
        cls.src={Path(m["name"]).stem:m["id"] for m in result["assets"]}
        cls.img=[cls.src[k] for k in ("天空","公园","晚霞")]
        cls.fps=25
    @classmethod
    def tearDownClass(cls):cls.temp.cleanup()
    def runplan(self,g,k="o"):return execute(self.root,g,k,"测试题")["nodes"][k]
    def test_rewire_is_binding(self):
        g=preset([("m","media",0,0,{"ids":self.img[:2]}),("other","media",0,0,{"ids":self.img[2:]}),
                  ("c","arrange",0,0),("o","out",0,0),("stray","words",0,0,{"kind":"srt","caption":"unparseable"})],
                [("m","c","clips"),("c","o","plan")])
        a=execute(self.root,g,"o","测试题")
        self.assertEqual(list(a["nodes"]),["m","c","o"])
        self.assertEqual([s["src"] for s in a["recipe"]["shots"]],self.img[:2])
        g["edges"][0]["from"]="other"
        self.assertEqual([s["src"] for s in self.runplan(g)["shots"]],self.img[2:])
    def test_story_order_and_matching_mode(self):
        rows=[("m","media",0,0,{"ids":self.img}),("i","idea",0,0,{"brief":"先看晚霞，最后是天空，时长5秒"}),
              ("c","arrange",0,0,{"smart":False,"matched":True}),("o","out",0,0)]
        edges=[("m","c","clips"),("i","c","idea"),("c","o","plan")]
        r=self.runplan(preset(rows,edges))
        self.assertEqual([s["src"] for s in r["shots"]],[self.img[2],self.img[0]])
        self.assertEqual(r["seconds"],5)
        rows[1]=("i","idea",0,0,{"brief":"天空结尾"})
        rows[2]=("c","arrange",0,0,{"smart":False})
        self.assertEqual(self.runplan(preset(rows,edges))["shots"][-1]["src"],self.img[0])
        rows[1]=("i","idea",0,0,{"brief":"排除公园，先看天空"})
        self.assertNotIn(self.img[1],[s["src"] for s in self.runplan(preset(rows,edges))["shots"]])
    def test_split_scene_and_filter_and_pool(self):
        ids=[self.src["双色"]]
        g=preset([("m","media",0,0,{"ids":ids}),("s","split",0,0,{"span":0,"minimum":.35,"threshold":2}),
                  ("f","select",0,0,{"kind":"video","minSec":.4,"take":1}),("p","pool",0,0)],
              [("m","s","clips"),("s","f","clips"),("s","p","a"),("f","p","b")])
        r=execute(self.root,g,"p","测试")["nodes"]
        self.assertEqual(r["s"]["total"],2)
        self.assertEqual(r["p"]["total"],2)
        self.assertEqual(r["f"]["total"],1)
        g["nodes"][-1]["config"]["unique"]=False
        self.assertEqual(self.runplan(g,"p")["total"],3)
        g["nodes"][1]["config"].update(detect=False,span=.5)
        self.assertEqual(self.runplan(g,"s")["total"],4)
    def test_plan_snapshot_and_stale_edit(self):
        g=preset([("m","media",0,0,{"ids":self.img}),("c","arrange",0,0),("e","edit",0,0),("o","out",0,0)],
                 [("m","c","clips"),("c","e","plan"),("e","o","plan")])
        c=self.runplan(g,"c")
        g["nodes"][2]["config"].update(edits=[{"index":2,"sec":.64},{"index":0,"sec":1.2}],base=c["base"])
        r=self.runplan(g)
        self.assertEqual([s["src"] for s in r["shots"]],[self.img[2],self.img[0]])
        self.assertAlmostEqual(r["seconds"],1.84)
        old_order=self.img[:]
        g["nodes"][0]["config"]["ids"].reverse()
        self.assertEqual(self.img,old_order)
        with self.assertRaisesRegex(FlowError,"上游分镜") as err:self.runplan(g)
        self.assertEqual(err.exception.node,"e")
        g["nodes"][2]["bypass"]=True
        self.assertEqual(len(self.runplan(g)["shots"]),3)
    def test_bypass_optional_sound_execution(self):
        g=preset([("m","media",0,0,{"ids":self.img[:1]}),("c","arrange",0,0),("s","sound",0,0),
                  ("x","mix",0,0),("o","out",0,0)],
                 [("m","c","clips"),("c","x","plan"),("s","x","music"),("x","o","plan")])
        with self.assertRaisesRegex(FlowError,"音频节点"):self.runplan(g)
        g["nodes"][3]["bypass"]=True
        r=execute(self.root,g,"o","直接跳过")
        self.assertNotIn("s",r["nodes"])
        self.assertFalse(r["nodes"]["o"]["music"])
    def test_concat_offsets(self):
        g=preset([("m","media",0,0,{"ids":self.img[:1]}),("c","arrange",0,0,{"seconds":1}),
                  ("t","words",0,0,{"caption":"第二段","kind":"custom","at":.2,"duration":.4}),
                  ("x","concat",0,0),("o","out",0,0)],
                 [("m","c","clips"),("c","t","plan"),("c","x","a"),("t","x","b"),("x","o","plan")])
        r=self.runplan(g)
        self.assertEqual(len(r["shots"]),2);self.assertAlmostEqual(r["text"][0]["start"],1.2)
        g["nodes"][3]["config"]["order"]="ba"
        self.assertAlmostEqual(self.runplan(g)["text"][0]["start"],.2)
    def test_insert_unused_candidate(self):
        g=preset([("m","media",0,0,{"ids":self.img}),("c","arrange",0,0,{"limit":1}),
                  ("x","edit",0,0),("o","out",0,0)],
                 [("m","c","clips"),("c","x","plan"),("x","o","plan")])
        record=self.runplan(g,"c")
        self.assertEqual(len(record["choices"]),2)
        add=record["choices"][0]
        g["nodes"][2]["config"].update(edits=[{"index":0},{"candidate":add["key"]}],base=record["base"])
        self.assertEqual(self.runplan(g)["shots"][1]["src"],add["src"])
        g["nodes"][2]["config"]["edits"][1]["candidate"]="M999@0-1"
        with self.assertRaisesRegex(FlowError,"候选镜头已变动"):self.runplan(g)
    def test_render_portrait_subtitles_audio_speed_and_grade(self):
        chain=[("m","media",0,0,{"ids":self.img}),("c","arrange",0,0,{"mode":"source","seconds":.8}),
               ("p","pace",0,0,{"speed":1.25,"overlap":.12,"motion":"blend"}),
               ("g","grade",0,0,{"look":"cool","warmth":-.05,"sat":.9}),
               ("f","frame",0,0,{"ratio":"9:16","fit":"cover","x":.3}),
               ("w","words",0,0,{"kind":"srt","caption":"1\n00:00:00,080 --> 00:00:01,300\n片段字幕"}),
               ("x","mix",0,0,{"gain":-5,"delay":.04}),("o","out",0,0,{"size":"720","fps":"25"})]
        g=preset(chain+[("r","sound",0,0,{"id":self.src["环境声"],"start":.2})],
            [("m","c","clips")]+[(a[0],b[0],"plan") for a,b in zip(chain[1:],chain[2:])]+[("r","x","music")])
        notes=[]
        result=execute(self.root,g,"o","测试导出",lambda *a:notes.append(a),"preview","v0031")
        r=result["nodes"]["o"]
        self.assertEqual(r["shape"],"9:16")
        self.assertEqual(r["height"],960);self.assertEqual(r["width"],540)
        self.assertEqual(len(r["text"]),1);self.assertEqual(len(r["music"]),1)
        self.assertAlmostEqual(r["seconds"],1.68)
        self.assertTrue(result["quality"]["full_decode"])
        self.assertEqual(result["quality"]["media"]["acodec"],"aac")
        self.assertTrue((self.root/VERSIONS/result["tag"]/"字幕.srt").exists())
        self.assertTrue(verify_version(self.root,result["tag"])["full_decode"])
        self.assertTrue(any("渲染" in m for _,m,_,_ in notes))
        with self.assertRaisesRegex(FlowError,"同名版本"):execute(self.root,g,"o","测试导出",mode="preview",version="v0031")
    def test_silent_original_and_independent_audio(self):
        cat=catalog_of(self.root)
        def testsrc(name):
            return silent_inputs(self.root,cat,{"tracks":[dict(src=self.src[name],source_in=.06,source_out=.9)]})
        self.assertFalse(testsrc("环境声"))
        self.assertTrue(testsrc("静音"))
    def test_missing_and_relink(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)/"project";root.mkdir()
            path=Path(t)/"a.png";path.write_bytes((self.folder/"晚霞.png").read_bytes())
            ids=add(root,[path])["ids"]
            retag(root,ids[0],"昏黄 傍晚")
            new=path.with_name("改名.png")
            path.rename(new)
            self.assertTrue(listing(root)[0]["missing"])
            result=add(root,[new]);self.assertEqual(result["ids"],ids)
            self.assertFalse(result["assets"][0]["missing"])
            self.assertEqual(result["assets"][0]["tags"],"昏黄 傍晚")
            self.assertEqual(len(result["assets"]),1)
    def test_duration_shortage(self):
        g=preset([("m","media",0,0,{"ids":[self.src["双色"]]}),("i","idea",0,0,{"duration":10}),
                  ("c","arrange",0,0),("o","out",0,0)],
                  [("m","c","clips"),("i","c","idea"),("c","o","plan")])
        result=execute(self.root,g,"o","测试题")
        self.assertIn("短于目标",str(result["warnings"]))
        self.assertAlmostEqual(result["nodes"]["o"]["seconds"],2)
    def test_optional_semantic_model(self):
        import vision
        if not vision.ready():self.skipTest("Local CLIP model has not been installed")
        cat=catalog_of(self.root)
        frames=[{"thumb":cat[mid]["thumb"]} for mid in self.img]
        out=vision.similarities(self.root,frames,["蓝色背景","绿色背景","橙色背景"])
        self.assertEqual(out.shape,(3,3))
        self.assertTrue(np.isfinite(out).all())
        self.assertGreaterEqual(int((np.argmax(out,axis=1)==np.arange(3)).sum()),2,out)
        np.testing.assert_allclose(out,vision.similarities(self.root,frames,["蓝色背景","绿色背景","橙色背景"]))
        subset=vision.similarities(self.root,frames[:2],["蓝色","绿色"])
        self.assertEqual(subset.shape,(2,2))

if __name__=="__main__":unittest.main(verbosity=2)
