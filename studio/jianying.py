"""Build a new standalone, user-owned draft. Never read, replace, or decode an existing app draft."""
from __future__ import annotations
from pathlib import Path
import json,os,shutil,sys,subprocess,uuid
from storage import DATA
from spec import FlowError
from common import read_json,write_json

SUPPORT=DATA/"剪映支持"
APP=Path(os.environ.get("LOCALAPPDATA","."))/"JianyingPro"
EXE=APP/"Apps"/"JianyingPro.exe"
DRAFTS=APP/"User Data"/"Projects"/"com.lveditor.draft"
NAME="剪映草稿"
def state():
    return dict(installed=EXE.is_file(),drafts=DRAFTS.is_dir(),writer=(SUPPORT/"pyJianYingDraft").is_dir())

def build(stage,final,manifest):
    if not state()["writer"]:return False,"未安装草稿写入支持，可用分镜、音轨和字幕继续剪。"
    try:
        args=[sys.executable,"-B","-X","utf8",str(Path(__file__).resolve()),str(stage),str(final)]
        proc=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,encoding="utf-8",errors="replace",
                            timeout=max(100,6*len(manifest["clips"])),creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        if proc.returncode or not (stage/NAME/"draft_content.json").exists():
            (stage/"草稿检查.log").write_text((proc.stderr or proc.stdout)[-3500:],encoding="utf-8")
            return False,"草稿未通过生成检查，可用分镜、音轨和字幕继续剪。"
        return True,"已生成并回读剪映草稿。不同软件版本的实际打开效果请在剪映中复核。"
    except (OSError,subprocess.SubprocessError) as e:
        return False,"草稿生成未完成 · "+type(e).__name__+"。请使用分轨文件。"

def write_draft(stage,final):
    # Import the public authoring API in an isolated process. Never drive the editor here.
    from health import prepare_platform
    prepare_platform()
    sys.path.insert(0,str(SUPPORT))
    import pyJianYingDraft as jy
    info=read_json(stage/"接续编辑.json")
    w,h,fps=info["width"],info["height"],info["fps"]
    folder=jy.DraftFolder(str(stage))
    script=folder.create_draft(NAME,w,h,fps,allow_replace=False)
    track=script.append_track(jy.TrackSpec(jy.TrackType.video,"画面"))
    stamp=lambda n:round(n*1000000/fps)
    for shot in info["clips"]:
        begin=stamp(shot["first"]);duration=stamp(shot["stop"])-begin
        media=jy.VideoMaterial(str(stage/shot["file"]))
        if abs(media.duration-duration)>max(4000,1000000/fps):raise ValueError("视频片段时长核对失败")
        # Container durations may be rounded to milliseconds. We already verified every encoded frame.
        media.duration=duration
        segment=jy.VideoSegment(media,jy.Timerange(begin,duration),volume=0.)
        script.add_segment(segment,track)
    for audio in info["audio"]:
        ref=script.append_track(jy.TrackSpec(jy.TrackType.audio,audio["title"]))
        media=jy.AudioMaterial(str(stage/audio["file"]))
        duration=stamp(info["frames"])
        if abs(media.duration-duration)>5000:raise ValueError("分轨时长核对失败")
        media.duration=duration
        script.add_segment(jy.AudioSegment(media,jy.Timerange(0,duration)),ref)
    lanes=[]
    for t in sorted(info["text"],key=lambda t:t["start"]):
        start=round(t["start"]*1.e6);end=round(t["end"]*1.e6)
        available=next((i for i,(_,occupied) in enumerate(lanes) if occupied<=start),None)
        if available is None:
            available=len(lanes)
            lanes.append([script.append_track(jy.TrackSpec(jy.TrackType.text,"文字 "+str(available+1))),0])
        ref=lanes[available][0];lanes[available][1]=end
        color=tuple(n/255. for n in bytes.fromhex(t["color"][1:]))
        style=jy.TextStyle(size=max(2,min(80,t["size"]/6.75)),color=color,bold=t["face"]=="bold",align=1)
        position=jy.ClipSettings(transform_x=2*t.get("x",.5)-1,transform_y=1-2*t["y"])
        script.add_segment(jy.TextSegment(t["text"],jy.Timerange(start,end-start),style=style,clip_settings=position),ref)
    script.save()
    # Roundtrip only the files we have just generated, prior to publishing the package.
    saved=folder.load_template(NAME)
    if saved.duration!=stamp(info["frames"]):raise ValueError("草稿起止时间回读失败")
    path=stage/NAME/"draft_content.json"
    doc=read_json(path)
    clips=[seg for t in doc["tracks"] if t["type"]=="video" for seg in t["segments"]]
    if len(clips)!=len(info["clips"]):raise ValueError("回读视频分段不符")
    for group in ["videos","audios"]:
        for asset in doc["materials"].get(group,[]):
            if asset.get("path"):
                rel=Path(asset["path"]).relative_to(stage)
                if not (stage/rel).is_file():raise ValueError("草稿素材路径不符")
                asset["path"]=str(final/rel)
    write_json(path,doc)
    meta=read_json(stage/NAME/"draft_meta_info.json")
    meta["draft_id"]=str(uuid.uuid4()).upper()
    meta["draft_name"]=NAME
    meta["tm_duration"]=stamp(info["frames"])
    write_json(stage/NAME/"draft_meta_info.json",meta)
    if (stage/"封面.jpg").is_file():shutil.copyfile(stage/"封面.jpg",stage/NAME/"draft_cover.jpg")

def install_new(package,name):
    # Called only by the explicit "add a copy" button. Never enumerate the user's drafts.
    if not DRAFTS.is_dir():raise FlowError("未找到剪映默认草稿箱。请在设置中查看草稿目录，或导入精修包中的分轨文件。")
    if not (package/NAME/"draft_content.json").is_file():raise FlowError("此包没有可用草稿。")
    if shutil.disk_usage(DRAFTS).free<64*1024**2:raise FlowError("剪映草稿盘可用空间不足，已保留 E 盘精修包。")
    from common import safe_name
    entry=safe_name(name[:35]+"_"+uuid.uuid4().hex[:6])
    target=DRAFTS/entry
    target.mkdir(exist_ok=False)
    for file in ("draft_content.json","draft_cover.jpg"):
        if (package/NAME/file).is_file():shutil.copyfile(package/NAME/file,target/file)
    meta=read_json(package/NAME/"draft_meta_info.json")
    meta.update(draft_name=entry,draft_id=str(uuid.uuid4()).upper(),draft_fold_path=str(target),draft_root_path=str(DRAFTS))
    write_json(target/"draft_meta_info.json",meta)
    return dict(name=entry,path=str(target))

if __name__=="__main__":write_draft(Path(sys.argv[1]),Path(sys.argv[2]))
