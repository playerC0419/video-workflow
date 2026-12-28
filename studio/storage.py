"""Keep media, previews, model data and temporary files on the configured data volume."""
import json
import os
from pathlib import Path
import tempfile

BASE=Path(__file__).resolve().parent
CONFIG=BASE/"本机设置.json"
def data_folder():
    folder=os.getenv("VIDEO_WORKFLOW_DATA")
    if not folder and not CONFIG.is_file():return BASE.parent/"data"
    if not folder:folder=json.loads(CONFIG.read_text(encoding="utf-8-sig"))["data"]
    root=Path(folder).expanduser()
    if not root.is_absolute() or not root.drive or str(root).startswith(("\\\\","//")) or root.parent==root:
        raise ValueError("请选择本机磁盘中的具体目录作为工作区。")
    if not Path(root.anchor).exists():
        raise FileNotFoundError(f"无法访问数据盘 {root.anchor}。请接入磁盘，或检查 {CONFIG.name}。")
    return root.resolve()
DATA=data_folder()
WORKSPACE=DATA/"工作区"
MODELS=DATA/"模型"

def local_temp(root=DATA):
    scratch=Path(root)/"临时任务"
    scratch.mkdir(exist_ok=True,parents=True)
    tempfile.tempdir=str(scratch)
    os.environ["TEMP"]=os.environ["TMP"]=str(scratch)
