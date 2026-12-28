"""Search Commons by public terms. Downloads only strictly identified, silent material."""
from __future__ import annotations
import hashlib, html, io, json, re, time
from pathlib import Path
from urllib.parse import urlsplit
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from health import prepare_platform
prepare_platform()
import requests
from PIL import Image, ImageOps
from spec import FlowError
from common import read_json,write_json

UA="VideoFlowDesk/1.1 (local video workflow; https://www.mediawiki.org/wiki/API:Etiquette) requests/"+requests.__version__
API="https://commons.wikimedia.org/w/api.php"
CDN=("thumb.wikimedia.org","upload.wikimedia.org")
LIMIT=96*1024**2
LICENSE=re.compile(r"CC BY(-SA)? [1-4]\.[05]|CC0(?: 1\.0)?|Public domain",re.I)
PAUSES={}
LAST_QUERY=0

class Missing(Exception):pass

def digest(s):return hashlib.sha256(s.encode("utf-8")).hexdigest()
def plain(s):return " ".join(html.unescape(re.sub(r"<[^>]*>"," ",str(s or ""))).split()).replace("\x00","")[:500]
def public_words(s):
    s=" ".join(s.strip().split())
    if not re.fullmatch(r"[\w \-\u3400-\u9fff]{1,72}",s) or not any(c.isalpha() for c in s):
        raise FlowError("公开检索词只接受中英文、数字、空格与连字符，最多 72 字。请勿填写文件名、网址或隐私信息。")
    return s
def trusted(u):
    try:
        p=urlsplit(u)
        return (p.scheme=="https" and p.netloc in CDN and p.path.startswith("/wikipedia/commons/")
            and not p.fragment and not any(c in u for c in "\r\n\\") and "/../" not in p.path and len(u)<2200)
    except (ValueError,TypeError):return False

def wait(seconds,report):
    until=time.monotonic()+seconds
    while time.monotonic()<until:
        report()
        time.sleep(max(0,min(.3,until-time.monotonic())))
def get(url,limit,report=lambda:None,params=None):
    global LAST_QUERY
    if url!=API and not trusted(url):raise Missing("素材地址不在可信来源内")
    host=urlsplit(url).netloc
    for attempt in range(3):
        block=PAUSES.get(host,0)-time.monotonic()
        if block>6:raise Missing(f"素材站限流，约 {int(block)+1} 秒后重试")
        if url==API:block=max(block,1.4-(time.monotonic()-LAST_QUERY))
        if block>0:wait(block,report)
        if url==API:LAST_QUERY=time.monotonic()
        try:
            with requests.get(url,params=params,headers={"User-Agent":UA,"Accept-Encoding":"gzip, deflate" if url==API else "identity"},
                              allow_redirects=False,timeout=(7,15),stream=True) as r:
                if r.status_code in (429,503):
                    try:delay=max(2,int(r.headers.get("Retry-After","45")))
                    except ValueError:
                        try:delay=max(2,(parsedate_to_datetime(r.headers["Retry-After"])-datetime.now(timezone.utc)).total_seconds())
                        except (TypeError,ValueError,OverflowError):delay=60
                    PAUSES[host]=time.monotonic()+delay
                    if delay<=6 and attempt<2:continue
                    raise Missing(f"素材站限流，约 {int(delay)} 秒后重试")
                if r.status_code!=200:
                    if r.status_code in (500,502,504) and attempt<2:wait(1.2,report);continue
                    raise Missing(f"素材站返回 {r.status_code}")
                if int(r.headers.get("Content-Length",0))>limit:raise Missing("超过单个素材大小上限")
                buf=bytearray()
                for part in r.iter_content(128*1024):
                    if len(buf)+len(part)>limit:raise Missing("素材过大，换一个候选或降低清晰度")
                    buf.extend(part)
                    report()
                if url==API:
                    resp=json.loads(buf)
                    if resp.get("error"):
                        code=resp["error"].get("code","")
                        if code in ("cirrussearch-too-busy-error","maxlag","readonly") and attempt<2:
                            wait(2.0+2*attempt,report);continue
                        raise Missing("素材站繁忙，请稍后重试或改用本机素材")
                    return resp
                return bytes(buf)
        except (requests.RequestException,ValueError) as e:
            if attempt==2:raise Missing("无法连接素材站 · "+type(e).__name__) from e
            wait(1.+attempt,report)
    raise Missing("未能获取素材")

def silent(info):
    md={m["name"]:m.get("value") for m in info.get("metadata",[]) if isinstance(m,dict) and "name" in m}
    if "audio" in md:return False
    if info.get("mime")=="video/webm" and md.get("video"):return True
    streams=md.get("streams",[])
    types=[next((m["value"] for m in row.get("value",[]) if m.get("name")=="type"),"") for row in streams]
    return bool(types) and all(s=="Theora" for s in types)

def parse(page,kind):
    if not page.get("videoinfo" if kind=="video" else "imageinfo"):return
    info=page["videoinfo" if kind=="video" else "imageinfo"][0]
    meta=info.get("extmetadata",{})
    tags=lambda k:plain(meta.get(k,{}).get("value",""))
    license=tags("LicenseShortName")
    author=tags("Attribution") or tags("Artist")
    if not LICENSE.fullmatch(license) or tags("Restrictions"):return
    license_url=tags("LicenseUrl").replace("http://","https://")
    if license.lower().startswith("cc by") and (not author or not license_url.startswith("https://creativecommons.org/licenses/")):return
    if not license_url.startswith("https://creativecommons.org/"):
        license_url="https://creativecommons.org/publicdomain/zero/1.0/" if "cc0" in license.lower() else ""
    id=int(page["pageid"])
    title=plain(page["title"].split(":",1)[-1])
    w=int(info["width"]);h=int(info["height"])
    if not trusted(info.get("thumburl","")) or min(w,h)<100:return
    duration=0.;formats=[]
    if kind=="video":
        duration=float(info.get("duration",0))
        if not .1<=duration<=3600 or not silent(info):return
        for fmt in info.get("derivatives",[]):
            src=fmt.get("src","")
            if not trusted(src) or not src.split("?")[0].lower().endswith((".webm",".mov",".mp4")):continue
            if not (fmt.get("width") and fmt.get("height")):continue
            size=int(duration*int(fmt.get("bandwidth",0))/8)
            if size>LIMIT:continue
            formats.append(dict(url=src,size=size,w=int(fmt["width"]),h=int(fmt["height"])))
        if info.get("mime")=="video/webm" and trusted(info.get("url","")) and info.get("size",LIMIT+1)<=LIMIT:
            formats.append(dict(url=info["url"],size=int(info["size"]),w=w,h=h))
    else:
        if info.get("mime") not in ("image/jpeg","image/png","image/webp"):return
        if trusted(info.get("url","")) and info.get("size",LIMIT+1)<min(LIMIT,20*1024**2) and w*h<45000000:
            formats.append(dict(url=info["url"],size=int(info["size"]),w=w,h=h))
    if not formats:return
    return dict(key="wm"+str(id),title=title,kind=kind,w=w,h=h,duration=round(duration,4),author=author or "见来源页",
                license=license,licenseUrl=license_url,page="https://commons.wikimedia.org/?curid="+str(id),
                thumbUrl=info["thumburl"],formats=formats,source="Commons",index=page.get("index",100))

def catalogue(root,words,kind,offline,report):
    words=public_words(words)
    key=digest("commons-4-"+kind+"-"+words.lower())
    path=root/"相似素材"/"检索"/(key+".json")
    older=read_json(path) if path.is_file() else None
    if offline or (older and (time.time()-path.stat().st_mtime)<86400*7):
        if older is None:raise Missing("还没有此检索词的缓存")
        return older
    code="vi" if kind=="video" else "ii"
    args=dict(action="query",format="json",formatversion=2,generator="search",gsrnamespace=6,
              gsrsearch=words+" filetype:" + ("video" if kind=="video" else "bitmap"),
              gsrlimit=45 if kind=="video" else 20,prop="videoinfo" if kind=="video" else "imageinfo",
              **{code+"prop":"url|size|extmetadata|mime"+("|derivatives|metadata" if kind=="video" else ""),
                 code+"urlwidth":320,code+"extmetadatalanguage":"en",
                 code+"extmetadatafilter":"LicenseShortName|LicenseUrl|Artist|Attribution|Restrictions"})
    try:answer=get(API,8*1024**2,report,args)
    except Missing:
        if older:return older
        raise
    rows=[]
    for page in answer.get("query",{}).get("pages",[]):
        try:
            row=parse(page,kind)
            if row:rows.append(row)
        except (KeyError,AttributeError,ValueError,TypeError):continue
    rows.sort(key=lambda v:v["index"])
    write_json(path,rows)
    return rows

def poster(root,candidate,offline=False,report=lambda:None):
    url=candidate["thumbUrl"]
    name="M0000-"+digest(url)[:12]+"-0.jpg"
    path=root/"缩略图"/name
    if not path.exists():
        if offline:raise Missing("未缓存缩略图")
        data=get(url,3*1024**2,report)
        try:
            with Image.open(io.BytesIO(data)) as im:
                if im.width*im.height>4000000:raise Missing("缩略图尺寸异常")
                copy=ImageOps.exif_transpose(im).convert("RGB")
                copy.thumbnail((512,512))
                path.parent.mkdir(exist_ok=True)
                tmp=path.with_suffix(".writing")
                copy.save(tmp,"JPEG",quality=89);tmp.replace(path)
        except (Image.DecompressionBombError,OSError,ValueError) as e:raise Missing("无法读取候选缩略图") from e
    return name
def format_for(row,resolution):
    def key(f):
        height=min(f["h"],f["w"])
        return (height>int(resolution),abs(height-int(resolution)),f["size"] or LIMIT)
    return min(row["formats"],key=key)

def fetch_asset(url,dest,report):
    """Resume a partial transfer if the host permits byte ranges. Keep the partial file private."""
    if not trusted(url):raise Missing("素材地址无效")
    host=urlsplit(url).netloc
    part=dest.with_suffix(".part")
    marker=part.with_suffix(".validator")
    for attempt in range(3):
        if PAUSES.get(host,0)>time.monotonic():raise Missing("素材站限流，请稍后再试。")
        validator=marker.read_text("utf-8") if marker.is_file() else ""
        offset=part.stat().st_size if validator and part.is_file() else 0
        headers={"User-Agent":UA,"Accept-Encoding":"identity"}
        if offset:
            headers.update({"Range":f"bytes={offset}-","If-Range":validator})
        try:
            report(" · 正在连接素材站",0)
            with requests.get(url,headers=headers,allow_redirects=False,timeout=(7,20),stream=True) as res:
                if res.status_code in (429,503):
                    delay=res.headers.get("Retry-After","60")
                    if not delay.isdigit():
                        try:delay=(parsedate_to_datetime(delay)-datetime.now(timezone.utc)).total_seconds()
                        except (TypeError,ValueError,OverflowError):delay=60
                    PAUSES[host]=time.monotonic()+max(1,int(delay))
                    raise Missing("素材站限流，请稍后继续下载。")
                if res.status_code==416 and offset:marker.write_text("",encoding="utf8");continue
                if res.status_code not in (200,206):raise Missing(f"下载请求返回 {res.status_code}")
                if res.status_code==206:
                    m=re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)",res.headers.get("Content-Range",""))
                    if not m or int(m[1])!=offset or int(m[2])+1!=int(m[3]):raise Missing("素材站返回的区间无效")
                    total=int(m[3])
                else:
                    offset=0;total=int(res.headers.get("Content-Length",0))
                if total>LIMIT:raise Missing("所选文件超过 96 MB")
                token=res.headers.get("ETag") or res.headers.get("Last-Modified") or ""
                marker.write_text(token,encoding="utf8")
                got=offset
                with part.open("ab" if offset else "wb") as f:
                    for block in res.iter_content(16384):
                        got+=len(block)
                        if got>LIMIT:raise Missing("所选文件超过 96 MB")
                        f.write(block)
                        label=f" · {got/1048576:.2f}"+(f" / {total/1048576:.2f}" if total else "")+" MB"
                        report(label,min(.95,got/max(1,total or LIMIT)))
                if total and got!=total:raise Missing("素材未完整下载，请重试。")
                return part
        except (requests.RequestException,ValueError) as e:
            if attempt==2:raise Missing("下载连接中断，可稍后重试") from e
            wait(attempt+1,report)
    raise Missing("无法取得完整文件")

def obtain(root,candidate,resolution,offline,report):
    from library import add,available,catalog_of,INDEX
    fmt=format_for(candidate,resolution)
    url=fmt["url"]
    if not trusted(url):raise Missing("素材地址无效")
    folder=root/"相似素材"/"已选用"
    folder.mkdir(exist_ok=True,parents=True)
    ext=Path(urlsplit(url).path).suffix.lower()
    if ext not in (".webm",".mp4",".mov",".jpg",".jpeg",".png",".webp"):
        raise Missing("素材容器不支持")
    dest=folder/("Commons-"+candidate["key"][2:]+"-"+digest(url)[:12]+ext)
    credit={key:candidate[key] for key in ("key","title","author","page","license","licenseUrl")}
    known=catalog_of(root)
    for m in known.values():
        if (root/m["path"]).resolve()==dest.resolve() and m.get("credit")==credit and available(root,m):
            return m
    if not dest.exists():
        if offline:raise Missing("尚未缓存所选素材，请联网采用一次")
        tmp=fetch_asset(url,dest,report)
        if candidate["kind"]=="video":
            with tmp.open("rb") as f:data=f.read(16)
            if not (data.startswith(b"\x1aE\xdf\xa3") or data[4:8]==b"ftyp"):raise Missing("下载内容不是有效视频")
        else:
            try:
                with Image.open(tmp) as img:
                    if img.width*img.height>45000000:raise Missing("图片尺寸过大")
                    img.verify()
            except (OSError,ValueError,Image.DecompressionBombError) as e:raise Missing("下载内容不是有效图片") from e
        tmp.replace(dest)
    from catalog import inspect_file
    meta=inspect_file(root,dest)
    if "error" in meta or meta.get("kind")!=candidate["kind"] or meta.get("acodec"):
        raise Missing("下载的素材音轨或类型与声明不符，已拒绝使用")
    meta_ids=add(root,[dest],False,lambda *_:report())["ids"]
    if not meta_ids:raise Missing("下载的素材没有通过解码检查")
    known=catalog_of(root)
    m=known[meta_ids[0]]
    m.update(credit=credit)
    write_json(root/INDEX,dict(schema=1,items=list(known.values())))
    return m

def credits(cat,recipe):
    ids=list(dict.fromkeys([s["src"] for s in recipe["shots"]]+[e["image"] for e in recipe.get("repairs",[]) if e.get("image")]))
    out=[]
    for mid in ids:
        m=cat[mid]
        if not m.get("credit"):continue
        c=m["credit"]
        out.append("\n".join([mid+" · "+c["title"],"作者或要求的署名　"+c["author"],"来源　"+c["page"],
                              "许可　"+c["license"]+"  "+c["licenseUrl"],"本次使用涉及选段、构图或调色等剪辑处理。"]))
    if not out:return ""
    return ("本版使用的网络素材\n请逐项检查原始说明页，保留要求的署名和许可链接。"
            "采用 CC BY-SA 素材时请注意相同方式共享条件。\n\n"+"\n\n".join(out)+"\n")
