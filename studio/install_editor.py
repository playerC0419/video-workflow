"""Optional creation of new drafts. Installs packages only in the local data folder."""
from pathlib import Path
import subprocess
import sys

from storage import DATA

if __name__=="__main__":
    if sys.platform!="win32":
        raise SystemExit("此安装项仅用于 Windows 的剪映草稿写入。")
    dest=DATA/"剪映支持"
    dest.mkdir(exist_ok=True,parents=True)
    subprocess.run([sys.executable,"-m","pip","install","--target",str(dest),"--no-deps",
                    "pyJianYingDraft==0.3.1","pymediainfo==8.0.0","imageio==2.39.0",
                    "uiautomation==2.0.29","comtypes==1.5.1"],check=True)
    sys.path.insert(0,str(dest))
    import pyJianYingDraft
    print("剪映草稿写入支持已就绪。请重启工作台。")
