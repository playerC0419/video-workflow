"""Optional manual installer for the three hash-pinned local video retouch models."""
from health import prepare_platform
prepare_platform()
from storage import MODELS
from install_model import checked,fetch
import urllib.request

def install():
    MODELS.mkdir(exist_ok=True,parents=True)
    name="FSRCNN_x2.pb"
    sha="366b33f0084c7b3f2bf6724f0a2c77bca94fcec9d7b6d72389d330073b380d5c"
    p=MODELS/name
    if not checked(p,38973,sha):
        with urllib.request.urlopen("https://raw.githubusercontent.com/Saafke/FSRCNN_Tensorflow/master/models/"+name,timeout=45) as resp:
            data=resp.read(38974)
        tmp=p.with_suffix(".part")
        tmp.write_bytes(data)
        if not checked(tmp,38973,sha):raise ValueError("细节增强模型未通过校验。")
        tmp.replace(p)
    fetch("migan.onnx",29546882,"593eba0b7e04730f1b61c0a3cbca68d97d8d6a7ff5c6a44a7b9d7fcd880fc5ae",
          model="imagingforgood/mi-gan-512-onnx",revision="b94582e6cb37acab2785e6a3ddb89dc5656ff8e8")
    fetch("u2netp.onnx",4574861,"309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8",
          model="edgetools/u2netp",revision="25dee37ab19c5b6ad64ba6578eba63f1ae07720c")
    print("精修模型已通过文件校验。")
if __name__=="__main__":install()
