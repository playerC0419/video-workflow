"""Double-click launcher for the local editor. No persistent system registration."""
from pathlib import Path
import sys
import traceback

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode=True
sys.path.insert(0,str(HERE))

def start():
    from storage import WORKSPACE,local_temp
    local_temp()
    from server import launch
    import shutil
    if not all(shutil.which(s) for s in ("ffmpeg","ffprobe")):
        raise RuntimeError("找不到 FFmpeg 或 FFprobe，请检查本机的 PATH。")
    launch(WORKSPACE,open_tab="--no-open" not in sys.argv)

if __name__=="__main__":
    try:
        start()
    except Exception as exc:
        report=HERE.parent/"工作台启动错误.log"
        try:report.write_text(traceback.format_exc(),encoding="utf-8")
        except OSError:pass
        if sys.platform=="win32" and "--no-open" not in sys.argv:
            import ctypes
            ctypes.windll.user32.MessageBoxW(None,f"启动失败。{exc}\n\n{report}","视频工作流",16)
        else:raise
