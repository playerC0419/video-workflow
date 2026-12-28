"""Local image/text features for shot selection. Never starts a downloader."""
from __future__ import annotations
from functools import lru_cache
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import numpy as np
from PIL import Image
from install_model import ARTIFACTS, BASE, checked

@lru_cache(maxsize=3)
def _valid(path, mtime, size, sha):
    return checked(path, size, sha)

def ready():
    if any(importlib.util.find_spec(k) is None for k in ("onnxruntime","tokenizers")):
        return False
    for rel,(size,sha) in ARTIFACTS.items():
        path=BASE/Path(rel).name
        if not path.is_file() or not _valid(path,path.stat().st_mtime_ns,size,sha):
            return False
    return True

@lru_cache(maxsize=1)
def _load():
    if not ready():raise RuntimeError("画面匹配模型文件尚未就绪。")
    from health import prepare_platform
    prepare_platform()
    import onnxruntime as ort
    from tokenizers import Tokenizer
    config=json.loads((BASE/"preprocessor_config.json").read_text(encoding="utf-8"))
    mean=np.array(config["image_mean"],dtype=np.float32)
    std=np.array(config["image_std"],dtype=np.float32)
    tokenizer=Tokenizer.from_file(str(BASE/"tokenizer.json"))
    tokenizer.enable_truncation(max_length=52)
    tokenizer.enable_padding(pad_id=tokenizer.token_to_id("[PAD]") or 0,pad_token="[PAD]")
    opt=ort.SessionOptions()
    opt.enable_cpu_mem_arena=False
    opt.enable_mem_pattern=False
    opt.intra_op_num_threads=min(4,os.cpu_count() or 2)
    opt.inter_op_num_threads=1
    opt.add_session_config_entry("session.intra_op.allow_spinning","0")
    opt.add_session_config_entry("session.inter_op.allow_spinning","0")
    opt.log_severity_level=3
    session=ort.InferenceSession(str(BASE/"model_quantized.onnx"),sess_options=opt,providers=["CPUExecutionProvider"])
    return tokenizer,session,mean,std

def release():
    # Feature vectors are already persisted. Do not hold the image model during encoding.
    _load.cache_clear()

def _features(cues,files,want_text,want_image):
    try:
        tokenizer,session,mean,std=_load()
        encoded=tokenizer.encode_batch(cues or ["画面"])
        inputs={"input_ids":np.array([s.ids for s in encoded],dtype=np.int64),
                "attention_mask":np.array([s.attention_mask for s in encoded],dtype=np.int64),
                "token_type_ids":np.array([s.type_ids for s in encoded],dtype=np.int64)}
        pictures=[]
        for path in files:
            with Image.open(path) as im:
                arr=np.asarray(im.convert("RGB").resize((224,224),Image.Resampling.BICUBIC),dtype=np.float32)
                pictures.append(((arr/np.float32(255.)-mean)/std).transpose(2,0,1))
        inputs["pixel_values"]=np.ascontiguousarray(pictures) if pictures else np.zeros((1,3,224,224),dtype=np.float32)
        feed={s.name:inputs[s.name] for s in session.get_inputs()}
        names=(["text_embeds"] if want_text else [])+(["image_embeds"] if want_image else [])
        result=session.run(names,feed)
        normalized={}
        for k,val in zip(names,result):
            if val.ndim!=2 or not np.isfinite(val).all():raise ValueError("模型输出格式异常")
            normalized[k]=val/np.maximum(1.e-8,np.linalg.norm(val,axis=1,keepdims=True))
        return normalized
    except Exception as exc:
        raise RuntimeError("本机画面匹配失败 · "+type(exc).__name__+" "+str(exc)[:120]) from exc

def embeddings(root,ordered,cues=(),progress=lambda *args:None):
    """Project-only cache. Return (text, image) L2-normalized embedding matrices."""
    revision=ARTIFACTS["onnx/model_quantized.onnx"][1][:12]
    store=Path(root)/"分析缓存"/("clip-"+revision)
    store.mkdir(exist_ok=True,parents=True)
    vectors={}
    def path(k):return store/(hashlib.sha256(k.encode("utf-8")).hexdigest()+".npy")
    def collect(keys):
        missing=[]
        for k in dict.fromkeys(keys):
            v=path(k)
            if v.is_file() and v.stat().st_size<65536:
                try:
                    feature=np.load(v,allow_pickle=False)
                    if feature.shape==(512,) and feature.dtype==np.float32 and np.isfinite(feature).all():
                        vectors[k]=feature;continue
                except (ValueError,OSError,EOFError):pass
            missing.append(k)
        return missing
    def put(k,row):
        vectors[k]=row
        save=path(k)
        tmp=save.with_suffix(".new")
        with tmp.open("wb") as f:np.save(f,row,allow_pickle=False)
        tmp.replace(save)
    strings=["q:"+s for s in cues]
    frames=["i:"+s["thumb"] for s in ordered]
    texts=collect(strings);images=collect(frames)
    size=4
    for batch in range(max((len(texts)+23)//24,(len(images)+size-1)//size)):
        off=batch*size
        group=images[off:off+size]
        terms=texts[batch*24:batch*24+24]
        progress("匹配画面 "+str(min(len(images),off+size))+" / "+str(len(images)) if images else "理解画面线索",.05+.8*off/max(len(images),1))
        result=_features([s[2:] for s in terms],[Path(root)/"缩略图"/s[2:] for s in group],bool(terms),bool(group))
        for k,row in zip(terms,result.get("text_embeds",())):put(k,row)
        for k,row in zip(group,result.get("image_embeds",())):put(k,row)
    def matrix(keys):
        return np.stack([vectors[k] for k in keys]) if keys else np.zeros((0,512),np.float32)
    return matrix(strings),matrix(frames)

def similarities(root,ordered,cues,progress=lambda *args:None):
    """Cosine similarities in cue × clip order."""
    if not cues or not ordered:return np.zeros((len(cues),len(ordered)),dtype=np.float32)
    texts,images=embeddings(root,ordered,cues,progress)
    return texts @ images.T
