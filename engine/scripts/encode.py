"""FFmpeg encoding and independent verification. No shell or untrusted filters."""
from __future__ import annotations
import re
import subprocess as sp
import tempfile
from common import probe, digest
from picture import sequence

def audio_mix(root,catalog,plan):
    args=[]; chain=[]; sources=[]
    sr=48000
    n=round(sr*plan["duration"])
    for j,t in enumerate(plan["tracks"],1):
        m=catalog[t["src"]]
        path=root/m["path"]
        args+=["-threads","1","-ss",f'{t["source_in"]:.8f}',"-t",f'{t["source_out"]-t["source_in"]:.8f}',"-i",str(path)]
        filters=["asetpts=PTS-STARTPTS",f"aresample={sr}","aformat=sample_fmts=fltp:channel_layouts=stereo"]
        speed=t["speed"]
        while speed<.5:
            filters.append("atempo=0.5");speed*=2
        while speed>2:
            filters.append("atempo=2");speed/=2
        if abs(speed-1)>1e-7:
            filters.append(f"atempo={speed:.10f}")
        length=round(sr*t["duration"])
        filters+=[f"volume={t['gain_db']}dB",f"apad=whole_len={length}",f"atrim=end_sample={length}"]
        for tag,fade,start in (("in",t["fade_in"],0),("out",t["fade_out"],t["duration"]-t["fade_out"])):
            if fade>0:
                filters.append(f"afade=t={tag}:st={max(0,start):.8f}:d={fade:.8f}:curve=qsin")
        if t["start"]:
            filters.append(f"adelay={round(sr*t['start'])}S:all=1")
        chain.append(f"[{j}:{m['audio_index']}]"+",".join(filters)+f"[t{j}]")
        sources.append(f"[t{j}]")
    if not sources:
        return [],["-an"]
    chain.append("".join(sources)+f"amix=inputs={len(sources)}:normalize=0:duration=longest,"
                 f"alimiter=limit=0.93:level=false:latency=1,apad=whole_len={n},atrim=end_sample={n},asetpts=PTS-STARTPTS[aout]")
    return args,["-filter_complex_threads","2","-filter_complex",";".join(chain),"-map","[aout]","-c:a","aac",
                 "-b:a","224k","-ar",str(sr),"-ac","2"]

def encode(root,catalog,plan,path,preview=False,progress=None,frames=None):
    audio,mapping=audio_mix(root,catalog,plan)
    args=["ffmpeg","-v","error","-hide_banner","-nostdin","-n","-xerror","-filter_threads","2",
          "-f","rawvideo","-pixel_format","rgb24","-video_size",f'{plan["width"]}x{plan["height"]}',
          "-framerate",str(plan["fps"]),"-i","pipe:0",*audio,"-map","0:v:0",*mapping,
          "-map_metadata","-1","-metadata","title="+plan["title"],
          "-vf","scale=out_color_matrix=bt709:out_range=tv:flags=lanczos,format=yuv420p,setsar=1",
          "-color_primaries","bt709","-color_trc","bt709","-colorspace","bt709","-color_range","tv",
          "-c:v","libx264","-preset","veryfast" if preview else "medium","-crf","20" if preview else "16",
          "-threads","5","-g",str(plan["fps"]*2),"-pix_fmt","yuv420p","-movflags","+faststart",str(path)]
    with tempfile.TemporaryFile() as err:
        p=sp.Popen(args,stdin=sp.PIPE,stdout=sp.DEVNULL,stderr=err,creationflags=getattr(sp,"CREATE_NO_WINDOW",0))
        n=0
        def log():
            err.seek(0)
            return err.read().decode("utf-8","replace")[-2000:]
        try:
            for frame in (sequence(root,catalog,plan) if frames is None else frames):
                p.stdin.write(memoryview(frame))
                n+=1
                if progress and (n==1 or n%5==0 or n==plan["frames"]):
                    progress(n,plan["frames"])
            p.stdin.close()
            if p.wait()!=0:
                raise ValueError("输出编码失败\n"+log())
            if n!=plan["frames"]:
                raise ValueError(f"渲染只写入了 {n} 帧，计划 {plan['frames']} 帧。")
        except BrokenPipeError as e:
            p.wait()
            raise ValueError("编码进程中断\n"+log()) from e
        finally:
            if p.poll() is None:
                p.terminate()
                p.wait()
            if not p.stdin.closed:
                p.stdin.close()

def silent_inputs(root,catalog,plan):
    """Verify source intervals independently before accepting a silent encoded track."""
    if root is None or not catalog or not plan["tracks"]:return False
    seen=set()
    for t in plan["tracks"]:
        k=(t["src"],t["source_in"],t["source_out"])
        if k in seen:continue
        seen.add(k)
        m=catalog[t["src"]]
        cmd=["ffmpeg","-hide_banner","-nostats","-nostdin","-xerror","-v","info",
             "-ss",str(t["source_in"]),"-t",str(t["source_out"]-t["source_in"]),
             "-i",str(root/m["path"]),"-map",f'0:{m["audio_index"]}',"-vn","-af",
             "astats=measure_perchannel=none:measure_overall=Peak_level+Number_of_samples","-f","null","-"]
        p=sp.run(cmd,stdin=sp.DEVNULL,capture_output=True,creationflags=getattr(sp,"CREATE_NO_WINDOW",0))
        log=p.stderr.decode("utf-8","replace")
        peaks=re.findall(r"Peak level dB:\s*(-?[\d.]+|-inf)",log)
        samples=re.findall(r"Number of samples:\s*(\d+)",log)
        if p.returncode or not peaks or not samples or int(samples[-1])<1 or float(peaks[-1])>=-85:
            return False
    return True

def quality(path,plan,root=None,catalog=None):
    meta=probe(path)
    for k,expected in [("vcodec","h264"),("frames",plan["frames"]),("width",plan["width"]),
                       ("height",plan["height"]),("pix_fmt","yuv420p"),("fps",plan["fps"]),
                       ("acodec","aac" if plan["tracks"] else None)]:
        if meta[k]!=expected:
            raise ValueError(f"{k} 检查失败，实测 {meta[k]}，预期 {expected}")
    if abs(meta["duration"]-plan["duration"])>.0015:
        raise ValueError("视频时长与时间线不一致")
    if plan["tracks"] and (abs(meta["audio_duration"]-plan["duration"])>.045 or meta["sample_rate"]!=48000):
        raise ValueError("音频长度或采样率不符")
    cmd=["ffmpeg","-v","info","-nostdin","-xerror","-nostats","-hide_banner","-threads","4","-i",str(path),
         "-filter_threads","2","-map","0:v:0","-map","0:a?","-vf",
         "scale=320:-2:flags=area,blackdetect=d=0.36:pic_th=0.98:pix_th=0.07,freezedetect=n=-50dB:d=1.0"]
    if plan["tracks"]:
        cmd+=["-af","ebur128=peak=true:framelog=verbose"]
    p=sp.run(cmd+["-f","null","-"],stdin=sp.DEVNULL,capture_output=True,
             creationflags=getattr(sp,"CREATE_NO_WINDOW",0))
    log=p.stderr.decode("utf-8","replace")
    if p.returncode:
        raise ValueError("完整解码失败\n"+log[-1100:])
    flags=re.findall(r"black_start:[^\r\n]+|freeze_(?:start|duration|end): [\d\.]+",log)
    extra={}
    if plan["tracks"]:
        loud=re.findall(r"\bI:\s+(-?[\d.]+|-inf) LUFS",log)
        peaks=re.findall(r"\bPeak:\s+(-?[\d.]+|-inf) dBFS",log)
        if not loud or not peaks:
            raise ValueError("没有读到成片音频检测结果")
        if peaks[-1]=="-inf" or float(peaks[-1])<-85:
            if not silent_inputs(root,catalog,plan):
                raise ValueError("指定了音轨，但成片只有静音")
            flags.append("已核对原片，选取区间的音轨本身为静音。")
        extra={"integrated_lufs":float(loud[-1]) if loud[-1]!="-inf" else None,
               "true_peak_dbtp":float(peaks[-1]) if peaks[-1]!="-inf" else None}
        if extra["true_peak_dbtp"] is not None and extra["true_peak_dbtp"]>-.2:
            flags.append("真峰值接近或超过满幅，请降低音量")
    return dict(full_decode=True,bytes=path.stat().st_size,sha256=digest(path),media=meta,**extra,review_flags=flags)
