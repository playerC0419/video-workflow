"""A recoverable, track-separated hand-off for manual editing, independent of the review MP4."""
from __future__ import annotations
import csv,itertools,json,shutil,tempfile,wave
from pathlib import Path
from xml.etree import ElementTree as XML
from common import VERSIONS,read_json,write_json,verify_sources,ff,cmd
from encode import encode,audio_mix
from picture import sequence
from export import cell
from spec import FlowError
import jianying

FOLDER="精修包"
MANIFEST="接续编辑.json"
def srt_stamp(t):
    sec,ms=divmod(round(t*1000),1000);minutes,s=divmod(sec,60);h,m=divmod(minutes,60)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

def cuts(plan):
    return [0]+[s["start"]+s["overlap"]//2 for s in plan["shots"][1:]]+[plan["frames"]]

def verify_frames(path,n):
    s=cmd(["ffprobe","-v","error","-count_frames","-select_streams","v:0","-show_entries","stream=nb_read_frames",
           "-of","csv=p=0",str(path)])
    if s.strip()!=str(n):raise ValueError("分段解码帧数不符 · "+path.name)

def split_frames(stage,root,cat,plan,progress):
    folder=stage/"01 分镜";folder.mkdir()
    boundaries=cuts(plan)
    stream=sequence(root,cat,{**plan,"text":[]})
    clips=[]
    for i,s in enumerate(plan["shots"]):
        lo,hi=boundaries[i:i+2];n=hi-lo
        path=folder/f"{i+1:04d}.mp4"
        def report(j,total):progress(f"保留精修并拆分无字幕画面 {i+1} / {len(plan['shots'])}",.05+.66*(lo+j)/plan["frames"])
        report(0,n)
        encode(root,cat,{**plan,"title":path.stem,"frames":n,"duration":n/plan["fps"],"tracks":[],"text":[]},
               path,progress=report,frames=itertools.islice(stream,n))
        verify_frames(path,n)
        clips.append(dict(file=path.relative_to(stage).as_posix(),label=s["label"],first=lo,stop=hi,src=s["src"],
                          sourceIn=s["source_in"],sourceOut=s["source_out"],speed=s["speed"],overlap=s["overlap"]))
    if next(stream,None) is not None:raise FlowError("拆分时发现未分配的画面")
    return clips

def audio_stems(stage,root,cat,plan,progress):
    groups=[]
    original=[t for t in plan["tracks"] if t["role"]=="原声"]
    if original:groups.append(("原声",original))
    for j,t in enumerate([t for t in plan["tracks"] if t["role"]!="原声"]):
        groups.append((f"外接音频 {j+1}",[t]))
    if not groups:return []
    folder=stage/"02 声音";folder.mkdir()
    out=[]
    for i,(name,group) in enumerate(groups):
        progress("分离 "+name,.71+.13*i/len(groups))
        path=folder/f"{i+1:02d} {name}.wav"
        args,mapping=audio_mix(root,cat,{**plan,"tracks":group})
        # Keep the same input indexes as the main render. Output only the requested stem.
        ff("-f","lavfi","-i","anullsrc=channel_layout=stereo:sample_rate=48000:d=0.01",*args,
           *mapping[:mapping.index("-c:a")],"-c:a","pcm_s16le","-ar","48000","-ac","2",path)
        with wave.open(str(path),"rb") as wav:
            if wav.getnframes()!=round(48000*plan["duration"]) or wav.getframerate()!=48000:raise FlowError("音频时长校验失败")
        out.append(dict(title=name,file=path.relative_to(stage).as_posix()))
    return out

def xml_timeline(stage,final,info):
    """Final Cut Pro 7 XML with discrete video clips and aligned stereo stems."""
    def tag(parent,key,value=None,**attrs):
        e=XML.SubElement(parent,key,**attrs)
        if value is not None:e.text=str(value)
        return e
    def rate(parent):
        r=tag(parent,"rate");tag(r,"timebase",info["fps"]);tag(r,"ntsc","FALSE")
    root=XML.Element("xmeml",version="5");seq=tag(root,"sequence",id="sequence-1")
    tag(seq,"name",info["title"]);tag(seq,"duration",info["frames"]);rate(seq)
    media=tag(seq,"media");video=tag(media,"video")
    def geometry(s):
        rate(s);tag(s,"width",info["width"]);tag(s,"height",info["height"]);tag(s,"anamorphic","FALSE")
        tag(s,"pixelaspectratio","square");tag(s,"fielddominance","none")
    geometry(tag(tag(video,"format"),"samplecharacteristics"))
    v=tag(video,"track")
    def add(track,path,first,stop,index,is_video=True):
        clip=tag(track,"clipitem",id="clip-"+str(index))
        tag(clip,"name",Path(path).name);tag(clip,"duration",stop-first);rate(clip)
        for k,x in (("start",first),("end",stop),("in",0),("out",stop-first)):tag(clip,k,x)
        f=tag(clip,"file",id="file-"+str(index));tag(f,"name",Path(path).name);tag(f,"pathurl",(final/path).as_uri())
        rate(f);tag(f,"duration",stop-first);fm=tag(f,"media")
        if is_video:geometry(tag(tag(fm,"video"),"samplecharacteristics"))
        else:
            au=tag(fm,"audio");sc=tag(au,"samplecharacteristics");tag(sc,"depth",16);tag(sc,"samplerate",48000);tag(au,"channelcount",2)
        src=tag(clip,"sourcetrack");tag(src,"mediatype","video" if is_video else "audio");tag(src,"trackindex",1)
    for i,c in enumerate(info["clips"]):add(v,c["file"],c["first"],c["stop"],"v"+str(i))
    audio=tag(media,"audio");tag(audio,"numOutputChannels",2)
    for i,c in enumerate(info["audio"]):add(tag(audio,"track"),c["file"],0,info["frames"],"a"+str(i),False)
    XML.indent(root)
    (stage/"时间线.xml").write_bytes(b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n'+XML.tostring(root,encoding="utf-8"))

def notes_csv(stage,notes,info):
    with (stage/"回改标记.csv").open("w",newline="",encoding="utf-8-sig") as f:
        table=csv.writer(f);table.writerow(["时间","第几帧（从 1 开始）","回改意见"])
        for r in notes:table.writerow([srt_stamp(r["at"]),1+round(r["at"]*info["fps"]),cell(r["text"])])

def status(folder):
    if not (folder/MANIFEST).is_file():return None
    data=read_json(folder/MANIFEST)
    return dict(path=str(folder),clips=len(data["clips"]),audio=len(data["audio"]),text=len(data["text"]),frames=data["frames"],
                draft=data.get("draft",False),message=data.get("message",""),tag=data["tag"],width=data["width"],height=data["height"])

def package(root,tag,notes,progress=lambda *_:None):
    folder=root/VERSIONS/tag
    final=root/FOLDER/tag
    prior=status(final)
    if prior:
        notes_csv(final,notes,read_json(final/MANIFEST))
        return prior
    plan=read_json(folder/"时间线.json")
    cat=read_json(folder/"来源.json")
    progress("核对版本和素材",.01)
    verify_sources(root,cat,plan["used"])
    final.parent.mkdir(parents=True,exist_ok=True)
    if final.exists():raise FlowError("精修包目录已有其他文件，已保留。请从新版本生成。")
    reserve=(160*1024**2+int((plan["width"]*plan["height"]*2.+192000*len(plan["tracks"]))*plan["duration"]))
    if shutil.disk_usage(final.parent).free<reserve:raise FlowError("精修包所在磁盘空间不足。")
    with tempfile.TemporaryDirectory(prefix=".分轨-",dir=final.parent) as d:
        stage=Path(d)/tag;stage.mkdir()
        clips=split_frames(stage,root,cat,plan,progress)
        tracks=audio_stems(stage,root,cat,plan,progress)
        info={k:plan[k] for k in ("width","height","frames","fps","title","text","duration")}
        info.update(clips=clips,audio=tracks,tag=tag,repairs=plan.get("repairs",[]))
        if info["text"]:
            rows=[f'{i}\n{srt_stamp(t["start"])} --> {srt_stamp(t["end"])}\n{t["text"]}\n' for i,t in enumerate(
                  sorted(plan["text"],key=lambda r:r["start"]),1)]
            (stage/"03 字幕.srt").write_text("\n".join(rows),encoding="utf-8-sig")
        notes_csv(stage,notes,info)
        for name in ["封面.jpg","时间线.csv","来源与署名.txt"]:
            if (folder/name).is_file():shutil.copyfile(folder/name,stage/name)
        xml_timeline(stage,final,info)
        progress("写入可编辑草稿",.86)
        write_json(stage/MANIFEST,info)
        info["draft"],info["message"]=jianying.build(stage,final,info)
        write_json(stage/MANIFEST,info)
        guide=[f"{info['title']} · {tag}　{info['width']} × {info['height']}　{info['fps']} 帧/秒　{info['duration']:.3f} 秒",
               "",info["message"],"精修包由当前版本生成，预览版保留预览分辨率。正式剪辑建议从高清导出版生成。",""]
        if info["draft"]:
            guide+=["剪映草稿","在工作台选择「添加副本到剪映草稿箱」，回到剪映首页打开新副本。软件版本和自定义草稿位置可能影响识别。",
                    "草稿引用本精修包内的文件，请保留本目录。现有剪映项目保持不变。",""]
        guide+=["手动导入","1. 在剪映中新建项目，设置上面标明的画幅、帧率。将「01 分镜」内的视频按文件名顺序接到主轨。",
                "2. 将「02 声音」内的每个 WAV 分别放到单独音轨的零秒位置。没有音源的版本不含声音目录。",
                "3. 有字幕时，从文本面板的本地字幕入口导入「03 字幕.srt」。软件版本不同，入口名称可能略有差异。",
                "4. 参考「回改标记.csv」逐条检查。字幕外观、音量和转场边界建议播放复核。",
                "5. 其他支持 Final Cut Pro 7 XML 的剪辑软件可试用「时间线.xml」。文字另行导入。",
                "","画面文件已完成变速、构图、调色和局部精修，转场在中点分镜。剪辑参数保存在工作台原流程。",
                "原声合成一轨，每条外接声音各占一轨，分轨重新相加时响度可能与混音成片略有差别。",
                "如要更换底片或调整处理参数，请返回工作台另存新版本。网络素材的来源记录随包保存。"]
        (stage/"从这里开始.txt").write_text("\n".join(guide),encoding="utf-8-sig")
        progress("核对镜头和时间线",.98)
        if sum(c["stop"]-c["first"] for c in clips)!=plan["frames"]:raise FlowError("分段总时长不符")
        stage.rename(final)
    return status(final)
