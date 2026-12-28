"""End-to-end tests on short local, synthetic fixtures. No user originals are changed."""
import sys, tempfile, unittest
from pathlib import Path

HERE=Path(__file__).resolve().parent
TOOLS=HERE.parent/"engine/scripts"
sys.path.insert(0,str(TOOLS))
from common import EDITS, VERSIONS, load_catalog, read_json, write_json, ff, digest, probe, safe_name
from timeline import timeline
from revision import diff, fork, get_plan, locate
from export import build, verify_version
from catalog import ingest, details
from picture import make_texts
from scenes import scenes

class EDL(unittest.TestCase):
    def setUp(self):
        self.cat={"M001":dict(id="M001",kind="video",name="示例",duration=3,fps=25,acodec=None),
                  "M002":dict(id="M002",kind="video",name="B",duration=2,fps=25,acodec=None)}
        self.plan={"title":"剪辑","fps":25,"shots":[{"src":"M001","in":.2,"out":1.2},{"src":"M002","frames":50,"overlap":5}]}
    def test_exact_frames_and_transition(self):
        t=timeline(self.plan,self.cat)
        self.assertEqual(t["frames"],70)
        self.assertEqual([s["number"] for s in locate(t,"00:00.88")],[1,2])
        self.assertEqual(locate(t,1)[0]["src"],"M002")
        self.assertEqual(locate(t,"00:00:00.0")[0]["approximate_source"],"00:00:00.200")
        with self.assertRaises(ValueError):locate(t,"-2")
        with self.assertRaises(ValueError):locate(t,2.8)
    def test_bad_inputs_stop_before_encoding(self):
        for patch in [{"src":"M999"},{"frames":-1},{"in":4},{"out":.1},{"overlap":6},{"original":True},
                      {"anchor":[0,-.1]},{"script":"run"},{"grade":{"warmth":99}},{"interpolation":"magical"}]:
            with self.subTest(patch=patch),self.assertRaises(ValueError):
                timeline({**self.plan,"shots":[{**self.plan["shots"][0],**patch}]},self.cat)
        for patch in [{"title":"../abc"},{"width":301},{"target_frames":90},{"text":[{"start":0,"end":4,"text":"x"}]}]:
            with self.subTest(patch=patch),self.assertRaises(ValueError):timeline({**self.plan,**patch},self.cat)
        for name in ("LPT1","CON.v","../新版","v03.","a\\b","..","bad?"):
            with self.assertRaises(ValueError):safe_name(name)
    def test_caption_overflow(self):
        t=timeline({**self.plan,"text":[{"start":.1,"end":.7,"text":"字"*160}]},self.cat)
        with self.assertRaises(ValueError):make_texts(t)
    def test_intersection(self):
        with self.assertRaises(ValueError):
            timeline({**self.plan,"shots":[{"src":"M001","frames":30},{"src":"M002","frames":12,"overlap":8},
                                            {"src":"M001","frames":26,"overlap":5}]},self.cat)
    def test_wrong_audio_source(self):
        with self.assertRaises(ValueError):
            timeline({**self.plan,"audio":[{"src":"M001"}]},self.cat)

class Workflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory(prefix="影片 测试 ")
        cls.base=Path(cls.temp.name)
        cls.media=cls.base/"原片 (校对)"
        cls.media.mkdir()
        cls.project=cls.base/"样例"
        cls.v=cls.media/"01 竖屏.mp4"
        cls.image=cls.media/"02 测试.png"
        cls.wav=cls.media/"03 原声.wav"
        ff("-f","lavfi","-i","testsrc2=size=216x384:rate=30000/1001:duration=1.7",
           "-f","lavfi","-i","anoisesrc=color=pink:seed=43:amplitude=0.06:duration=1.7",
           "-c:v","libx264","-threads","2","-pix_fmt","yuv420p","-c:a","aac",cls.v)
        ff("-f","lavfi","-i","color=c=0x6288ac:s=480x270:d=0.1","-frames:v","1","-threads","1",cls.image)
        ff("-f","lavfi","-i","anoisesrc=color=brown:seed=21:amplitude=0.08:duration=4.2:r=44100",cls.wav)
        (cls.media/"04 副本.png").write_bytes(cls.image.read_bytes())
        (cls.media/"05 损坏.mov").write_bytes(b"invalid")
        cls.orig={p:digest(p) for p in cls.media.iterdir()}
        cls.report=ingest(cls.project,[cls.media],brief="先动，后静。")
        cls.plan=dict(title="校对",brief="只在本机测试",note="安全显示 </script><script> 不执行",
                      width=360,height=640,fps=25,target_frames=50,
                      shots=[dict(src="M001",**{"in":.12,"out":1.32},frames=34,interpolation="flow",fit="cover",label="第一镜"),
                             dict(src="M002",frames=20,overlap=4,fit="contain",label="照片")],
                      audio=[dict(src="M003",start=.15,**{"in":.2,"out":1.95},gain_db=-6,fade_out=.15)],
                      text=[dict(text="字幕测试",start=.1,end=1.3,fade=.16,role="subtitle")])
        write_json(cls.project/EDITS/"v01.json",cls.plan)
        cls.v1=build(cls.project,"v01")
    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()
    def test_index(self):
        self.assertEqual(self.report["total"],3)
        self.assertEqual(len(self.report["issues"]),1)
        self.assertEqual(len(self.report["duplicates"]),1)
        self.assertEqual([v["kind"] for v in load_catalog(self.project).values()],["video","image","audio"])
        self.assertEqual(ingest(self.project,[self.v])["new"],[])
        self.assertTrue(Path(details(self.project,"M001",.1,.75,.25)[0]).is_file())
    def test_integrated(self):
        p=self.project/VERSIONS/"v01"
        qc=verify_version(self.project,"v01")
        self.assertTrue(qc["full_decode"])
        self.assertEqual(qc["media"]["frames"],50)
        self.assertEqual((qc["media"]["width"],qc["media"]["height"]),(360,640))
        self.assertEqual(qc["media"]["sample_rate"],48000)
        self.assertAlmostEqual(qc["media"]["audio_duration"],2,delta=.045)
        self.assertEqual(len(read_json(p/"时间线.json")["tracks"]),2)
        self.assertIn("00:00:00,100 --> 00:00:01,300",(p/"字幕.srt").read_text(encoding="utf-8-sig"))
        self.assertIn("字幕测试",(p/"字幕.srt").read_text(encoding="utf-8-sig"))
        html=(p/"审片.html").read_text(encoding="utf-8")
        self.assertNotIn("</script><script>",html)
        self.assertEqual(html.count("</script>"),1)
        self.assertNotIn("/*CUT_DATA*/null",html)
        self.assertTrue((p/"封面.jpg").is_file() and (p/"镜头表-01.jpg").is_file())
        self.assertEqual(self.orig,{p:digest(p) for p in self.media.iterdir()})
    def test_revision(self):
        root=self.project
        old=digest(Path(self.v1["file"]))
        feedback=self.base/"反馈.txt"
        feedback.write_text("请基于《校对》v01 剪出新版，保留其余部分。\n1. 00:01.28（第 02 镜）去掉字幕，静音。",encoding="utf-8-sig")
        info=fork(root,"v01","v02",feedback=feedback)
        self.assertEqual(len(info["locations"][0]["shots"]),2)
        draft=Path(info["draft"])
        data=read_json(draft)
        self.assertEqual(data["parent"],"v01")
        data.update(text=[],audio=[],original=False)
        write_json(draft,data)
        changes=diff(root,"v01","v02")
        self.assertEqual(set(changes["settings"]),{"text","tracks"})
        self.assertEqual(changes["shots"][0]["changes"],["original"])
        output=build(root,"v02")
        self.assertIsNone(probe(Path(output["file"]))["acodec"])
        self.assertFalse((Path(output["file"]).parent/"字幕.srt").exists())
        self.assertEqual(old,digest(Path(self.v1["file"])))
        with self.assertRaises(ValueError):build(root,"v01")
        with self.assertRaises(ValueError):fork(root,"v01","v02",note="重复")
        with self.assertRaises(ValueError):fork(root,"v02","v03",feedback=feedback)
    def test_source_changes_caught(self):
        p=self.base/"复验"
        copy=self.base/"临时测试.mp4"
        copy.write_bytes(self.v.read_bytes());ingest(p,[copy])
        write_json(p/EDITS/"vtest.json",{"title":"仅验证","shots":[{"src":"M001"}]})
        copy.write_bytes(b"changing")
        with self.assertRaisesRegex(ValueError,"源文件已改变"):build(p,"vtest")
        self.assertFalse((p/VERSIONS/"vtest").exists())
    def test_directories(self):
        project=self.base/"新项目"
        receipt=ingest(project,[self.media],pattern="*.mp4")
        self.assertEqual(receipt["total"],1)
        with self.assertRaisesRegex(ValueError,"项目已有"):
            ingest(self.project,[self.v],brief="不应覆盖原始想法")
        with self.assertRaisesRegex(ValueError,"没有找到"):
            ingest(project,[self.media],pattern="not-here*.mov")
    def test_moving_files(self):
        project=self.base/"重新绑定"
        a=self.base/"old.png";b=self.base/"new.png"
        a.write_bytes(self.image.read_bytes())
        ingest(project,[a]);a.rename(b)
        receipt=ingest(project,[b])
        self.assertEqual(receipt["new"],[])
        self.assertEqual(load_catalog(project)["M001"]["name"],b.name)
        self.assertEqual(receipt["missing"],[])
    def test_shot_detection_and_coverage(self):
        work=self.base/"镜头定位"
        source=self.base/"fixture.mp4"
        ff("-f","lavfi","-i","color=black:size=160x90:rate=25:d=1",
           "-f","lavfi","-i","color=white:size=160x90:rate=25:d=1.4",
           "-f","lavfi","-i","color=red:size=160x90:rate=25:d=0.8",
           "-filter_complex","[0:v][1:v][2:v]concat=n=3:v=1:a=0","-c:v","libx264","-threads","1",source)
        ingest(work,[source])
        report=scenes(work,"M001",start=.2,span=1)
        data=read_json(Path(report["output"])/"分镜.json")
        self.assertEqual(data["cuts"],[1.,2.4])
        self.assertEqual(report["frames_shown"],4)
        self.assertEqual(len(data["intervals"]),3)
        self.assertTrue((Path(report["output"])/report["boards"][0]).is_file())
    def test_changed_path_new_id_and_original_relink(self):
        work=self.base/"同名换片"
        a=self.base/"替换.png"
        old=self.base/"找到原片.png"
        a.write_bytes(self.image.read_bytes())
        self.assertEqual(ingest(work,[a])["new"],["M001"])
        a.unlink()
        ff("-f","lavfi","-i","color=red:size=160x90:rate=25:d=0.1","-frames:v","1","-threads","1",a)
        check=ingest(work,[a])
        self.assertEqual(check["new"],["M002"])
        self.assertEqual(check["missing"],["M001"])
        self.assertEqual(check["boards"],["M002-M002.jpg"])
        old.write_bytes(self.image.read_bytes())
        fixed=ingest(work,[old])
        self.assertEqual(fixed["rebound"],["M001"])
        self.assertEqual(fixed["missing"],[])
        self.assertEqual(load_catalog(work)["M001"]["name"],old.name)
    def test_phone_rotation_and_no_audio(self):
        work=self.base/"手机"
        rotated=self.base/"旋转视频.mp4"
        ff("-display_rotation:v:0","90","-i",self.v,"-an","-c:v","copy",rotated)
        ingest(work,[rotated])
        c=load_catalog(work)["M001"]
        self.assertEqual((c["width"],c["height"]),(384,216))
        plan={"title":"手机","width":384,"height":216,"fps":30,"target_frames":30,
              "shots":[{"src":"M001","in":.1,"out":1.1}]}
        write_json(work/EDITS/"v01.json",plan)
        r=build(work,"v01")
        m=probe(Path(r["file"]))
        self.assertEqual((m["width"],m["height"],m["frames"],m["rotation"]),(384,216,30,0))
        self.assertFalse(m["acodec"])

if __name__=="__main__":
    unittest.main(verbosity=2)
