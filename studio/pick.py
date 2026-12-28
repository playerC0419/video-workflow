"""A user-invoked Windows picker passes file references without copying originals."""
import tkinter as tk
from tkinter import filedialog
import sys,json
from spec import BASE
from common import VIDEO, IMAGE, AUDIO

if __name__=="__main__":
    root=tk.Tk();root.withdraw();root.attributes("-topmost",True)
    mode=sys.argv[1]
    try:
        if mode=="folder":
            s=filedialog.askdirectory(title="选择素材文件夹",mustexist=True,parent=root)
            paths=[s] if s else []
        else:
            exts=VIDEO | (AUDIO if mode=="audio" else IMAGE)
            ftypes=[("视频或音频" if mode=="audio" else "视频或照片"," ".join("*"+s for s in sorted(exts))),("全部文件","*.*")]
            opts=dict(parent=root,filetypes=ftypes,title="选择本机音源" if mode=="audio" else "选择素材，可多选")
            if mode=="audio":
                p=filedialog.askopenfilename(**opts);paths=[p] if p else []
            else:paths=list(filedialog.askopenfilenames(**opts))
    finally:root.destroy()
    print(json.dumps(paths,ensure_ascii=True))
