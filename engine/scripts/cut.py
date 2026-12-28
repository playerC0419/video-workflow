"""cut-video CLI. A plan is an edit decision list, never executable code."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import subprocess
import sys
from common import check_tools, safe_name

def cli():
    ap=argparse.ArgumentParser(description="从素材与创作想法剪出一条可回改的影片。")
    subs=ap.add_subparsers(dest="action",required=True)
    def sub(name,help):
        p=subs.add_parser(name,help=help)
        p.add_argument("project",type=Path)
        return p
    scan=sub("scan","只读扫描素材并制作带编号的预览")
    scan.add_argument("sources",type=Path,nargs="+")
    scan.add_argument("--match",default="*")
    scan.add_argument("--recursive",action="store_true")
    scan.add_argument("--brief")
    frames=sub("frames","按时间加密抽帧")
    frames.add_argument("id")
    frames.add_argument("--start",type=float,default=0)
    frames.add_argument("--end",type=float)
    frames.add_argument("--every",type=float,default=2)
    scenes=sub("scenes","按长素材的硬切候选和时间间隔建立预览")
    scenes.add_argument("id")
    scenes.add_argument("--start",type=float,default=0)
    scenes.add_argument("--end",type=float)
    scenes.add_argument("--threshold",type=float,default=8)
    scenes.add_argument("--span",type=float,default=10)
    scenes.add_argument("--max-boards",type=int,default=12)
    locate=sub("locate","按成片时间定位原镜头，叠化区同时列出两镜")
    locate.add_argument("version")
    locate.add_argument("time")
    for key in ("revise","diff"):
        branch=sub(key,"从旧版建立修改副本" if key=="revise" else "对照旧版和修改稿")
        branch.add_argument("base")
        branch.add_argument("version")
        if key=="revise":
            branch.add_argument("--note")
            branch.add_argument("--feedback",type=Path)
    for name,help in (("check","检查时间线、素材和配乐"),("render","渲染并解码验收"),("verify","复核已生成文件")):
        s=sub(name,help)
        s.add_argument("version",help="例如 v01，对应项目/剪辑/v01.json")
        if name=="render":
            s.add_argument("--preview",action="store_true",help="单独输出小尺寸试片")
    args=ap.parse_args()
    root=args.project.expanduser().resolve()
    check_tools()
    if args.action=="scan":
        from catalog import ingest
        return ingest(root,args.sources,pattern=args.match,recursive=args.recursive,brief=args.brief)
    if args.action=="frames":
        from catalog import details
        return details(root,args.id,args.start,args.end,args.every)
    if args.action=="scenes":
        from scenes import scenes
        return scenes(root,args.id,args.start,args.end,args.threshold,args.span,args.max_boards)
    if args.action in ("revise","locate","diff"):
        from revision import fork,locate,get_plan,diff
        if args.action=="revise":
            return fork(root,args.base,args.version,args.note,args.feedback)
        if args.action=="diff":
            return diff(root,args.base,args.version)
        return locate(get_plan(root,args.version),args.time)
    from export import build,verify_version
    if args.action=="verify":
        return verify_version(root,safe_name(args.version))
    return build(root,safe_name(args.version),check=args.action=="check",preview=getattr(args,"preview",False))

if __name__=="__main__":
    try:
        result=cli()
        print(json.dumps(result,ensure_ascii=False,indent=2))
        if isinstance(result,dict) and result.get("issues"):
            sys.exit(2)
    except (ValueError,OSError,KeyError,TypeError,subprocess.TimeoutExpired) as e:
        print(f"未完成 · {e}",file=sys.stderr)
        sys.exit(1)
