"""Portable graph format. One typed output per node, named single-source input ports."""
from __future__ import annotations
from copy import deepcopy
import json
import math
import re
from pathlib import Path
import sys
BASE = Path(__file__).resolve().parent
ENGINE = BASE.parent/"engine"/"scripts"
if str(ENGINE) not in sys.path:
    sys.path.insert(0,str(ENGINE))
from common import safe_name

SCHEMA=1
TYPES={}
GROUPS=["输入","素材处理","剪辑","画面与声音","交付"]
PORTS={"clips":"素材","intent":"想法","plan":"时间线","sound":"音频","result":"输出","guide":"参考分镜","matches":"相似候选"}

def inp(name,kind,label,optional=False):
    return dict(id=name,type=kind,label=label,optional=optional)
def field(key,label,kind,default,**options):
    return dict(key=key,label=label,kind=kind,default=default,**options)
def choose(key,label,values,default=None,**kw):
    return field(key,label,"select",default if default is not None else next(iter(values)),options=values,**kw)
def slider(key,label,d,lo,hi,step=.1,unit="",**kw):
    return field(key,label,"range",d,min=lo,max=hi,step=step,unit=unit,**kw)
def number(key,label,d,lo,hi,step=.1,unit="秒",**kw):
    return field(key,label,"number",d,min=lo,max=hi,step=step,unit=unit,**kw)
def text(key,label,placeholder="",multi=False,private=False,**kw):
    return field(key,label,"textarea" if multi else "text","",placeholder=placeholder,private=private,**kw)
def flag(key,label,d=False,**kw):
    return field(key,label,"switch",d,**kw)
def define(key,group,name,icon,description,inputs,output,fields):
    TYPES[key]=dict(key=key,group=group,name=name,icon=icon,description=description,inputs=inputs,output=output,
                    fields=fields,defaults={f["key"]:f["default"] for f in fields})
C=inp("clips","clips","素材")
P=inp("plan","plan","时间线")
A=inp("music","sound","配乐",True)
define("media",0,"导入素材","Images","选择视频与照片。原片留在原来的位置。",[],"clips",[
    field("ids","素材选择","media",[],private=True)])
define("idea",0,"创作想法","MessageSquareText","说说开头、结尾、节奏和你想保留的画面。",[],"intent",[
    text("brief","你希望观众看到什么","例如，先看海，再看到人。最后留下落日，节奏舒缓，保留原声。",True,True),
    number("duration","目标时长",0,0,7200,1,hint="0 表示从描述或素材推断。素材不足会提示。"),
    choose("mood","节奏偏好",{"auto":"跟随描述","slow":"舒缓","normal":"自然","fast":"明快"}),
    choose("shape","画幅偏好",{"auto":"跟随描述或原片","16:9":"横屏 16∶9","9:16":"竖屏 9∶16","1:1":"方形 1∶1","4:5":"竖屏 4∶5"}),
    text("sequence","指定画面顺序（可选）","海面\n船上的人\n落日",True,True,hint="每行一个画面，最多 16 条。填写后以这里的顺序为准，仍按上面的描述理解节奏与风格。")])
define("sound",0,"音频素材","Music2","选择一条已导入的音频或视频原声，连接到声音混合节点。",[],"sound",[
    field("id","音频文件","audio","",private=True),
    number("start","从音源第几秒开始",0,0,86400,.1,private=True)])
define("split",1,"镜头分析","ScanLine","识别硬切，按长镜头采样，提取画面缩略图供分镜选择。",[C],"clips",[
    flag("detect","检测场景切换",True),
    slider("threshold","切换阈值",8,2,40,1,hint="数值越小，切点越多。"),
    number("span","长镜头分段上限",12,0,3600,.1,hint="0 保持完整长镜头。"),
    number("minimum","忽略短于",.45,0,20,.05),
    flag("skipBlack","过滤近黑画面",True)])
define("select",1,"素材筛选","ListFilter","按类型、文件名、手动标签或时长保留候选镜头。",[C],"clips",[
    choose("kind","素材类型",{"all":"全部","video":"仅视频","image":"仅照片"}),
    text("match","保留关键词","多个关键词用逗号分开"),text("omit","排除关键词","例如，重复、花絮"),
    number("minSec","视频最短时长",0,0,3600),
    choose("sort","素材顺序",{"keep":"维持输入顺序","name":"文件名顺序","reverse":"反向排列","long":"长片段优先","bright":"由亮到暗"}),
    number("take","最多保留",0,0,2000,1,"段",hint="0 表示全部保留。")])
define("pool",1,"合并素材","Combine","先接收 A 再接收 B，可从不同文件夹或筛选分支汇合。",[
    inp("a","clips","素材 A"),inp("b","clips","素材 B")],"clips",[flag("unique","去除相同区间",True)])
define("arrange",2,"编排分镜","PanelsTopLeft","结合想法、素材标签和画面特征安排顺序，生成可调整的时间线。",[
    C,inp("idea","intent","想法",True)],"plan",[
    choose("mode","编排依据",{"brief":"按想法编排","source":"按输入顺序","quality":"按画面质量选取","day":"从明亮到夜色"}),
    number("seconds","单镜参考长度",0,0,600,.1,hint="0 跟随节奏，按输入顺序时保留视频原长。"),
    number("limit","镜头上限",0,0,2000,1,"个",hint="0 不限制镜头数。"),
    flag("keep","保留可用原声",True),flag("matched","仅用匹配到的镜头",False,hint="按想法编排时，每条线索最多选一镜。"),
    flag("sourceShape","按第一镜的实际比例构图",False),
    flag("smart","本机语义匹配",True,hint="启用时使用已装的本地模型。未安装时使用标签和画面特征。")])
define("edit",2,"分镜微调","ListVideo","先生成上游分镜，再拖动排序、选取片段、调整时长或移除镜头。",[P],"plan",[
    field("edits","手动调整","shots",[],private=True),field("base","上游内容","hidden","",private=True)])
define("pace",2,"节奏与转场","Timer","调整播放速度、叠化及整片首尾淡入淡出。",[P],"plan",[
    slider("speed","整体速度",1,.5,2,.05,"×"),
    slider("overlap","镜头叠化",0,0,2,.04,"秒"),slider("fadeIn","片头淡入",.36,0,3,.04,"秒"),
    slider("fadeOut","片尾淡出",.56,0,4,.04,"秒"),
    choose("motion","慢速处理",{"nearest":"原帧采样","blend":"混合相邻帧","flow":"光流补帧"})])
define("concat",2,"拼接段落","GitMerge","按 A、B 的顺序拼接两条时间线。字幕及混音会后移。",[
    inp("a","plan","段落 A"),inp("b","plan","段落 B")],"plan",[
    choose("order","拼接顺序",{"ab":"A → B","ba":"B → A"})])
define("grade",3,"画面调色","SlidersHorizontal","按预设或细调参数修改画面色彩。",[P],"plan",[
    choose("look","基础风格",{"natural":"自然原色","warm":"暖调胶片","cool":"清透冷调","soft":"柔和低饱和","bw":"黑白"}),
    slider("warmth","冷暖偏移",0,-1,1,.02),slider("sat","饱和度",1,0,2,.02),
    slider("contrast","对比度",1,.5,1.6,.02),slider("exposure","曝光",0,-2,2,.05," EV")])
define("frame",3,"画幅构图","Crop","控制横竖屏转换、画面填充和主体位置。",[P],"plan",[
    choose("ratio","目标比例",{"auto":"跟随上游","16:9":"横屏 16∶9","9:16":"竖屏 9∶16","1:1":"方形 1∶1","4:5":"竖屏 4∶5","4:3":"横屏 4∶3"}),
    choose("fit","构图",{"contain":"完整保留 · 补边","cover":"填满画幅 · 裁切"}),
    slider("x","水平锚点",.5,0,1,.01),slider("y","垂直锚点",.5,0,1,.01)])
define("words",3,"文字与字幕","Captions","添加片头、片尾、短句或按时间码显示的 SRT 字幕。",[P],"plan",[
    choose("kind","文字类型",{"intro":"片头标题","outro":"片尾标题","custom":"定时字幕","srt":"SRT 字幕"}),
    text("caption","显示文字","输入文字，或粘贴 SRT 字幕",True,True),
    number("at","起始位置",0,0,86400),number("duration","显示时长",2.5,.1,3600),
    choose("face","字体",{"sans":"黑体","serif":"宋体","bold":"粗黑"}),
    slider("size","字号",54,18,160,1," px"),slider("y","垂直位置",.82,.06,.94,.01),
    field("color","文字颜色","color","#fffaf0"),slider("fade","渐显渐隐",.24,0,2,.04,"秒")])
define("mix",3,"声音混合","AudioLines","调整原声与外接音源的音量和入点，不联网下载配乐。",[P,A],"plan",[
    flag("mute","关闭原声"),slider("original","原声音量",0,-50,10,1," dB"),slider("gain","外接音量",-9,-50,10,1," dB"),
    number("delay","外接音源入点",0,0,86400),slider("fade","外接音源淡出",1,0,6,.1,"秒")])
define("reference",0,"参考视频拆镜","Aperture","选择一条视频，提取镜头时长、画幅和通用场景词。参考画面和原声留在本机。",[],"guide",[
    field("id","参考视频","video","",private=True),
    number("fromSec","起始时间",0,0,86400,.01,private=True),
    number("toSec","结束时间",0,0,86400,.01,hint="0 表示直到片尾。",private=True),
    slider("threshold","切换阈值",8,2,40,1,hint="调小数值能识别更多切点。"),
    number("minimum","最短一镜",.45,.08,30,.01),
    number("limit","最多拆成",16,1,100,1,"镜",hint="超出上限时合并较短的相邻镜头，保留总时长。"),
    text("cuts","手动指定切点（可选）","如 1.8, 3.5, 6.2",False,True,hint="填写原片中的绝对秒数，覆盖自动拆镜。")])
define("seek",1,"相似素材搜索","Search","对每一镜分别搜索和排序。仅将通用场景词或下方自填的检索词发送给素材站。",[
    inp("guide","guide","参考分镜"),inp("clips","clips","本机备选",True)],"matches",[
    choose("scope","检索来源",{"web":"联网找视频 · 可混用本机素材","local":"仅本机素材","prefer":"本机优先 · 无候选再联网"}),
    text("queries","公开检索词（可选）","第 1 行对应第 1 镜，例如 university campus",True,True,hint="每行对应一镜，空行自动识别。不要输入隐私信息。优先用英文短词。"),
    number("take","每镜展示",5,1,10,1,"个"),
    flag("photos","视频不足时也找照片",False,hint="照片会标明类型，采用后静止显示。"),
    flag("share","接受 CC BY-SA 相同方式共享",False,hint="需遵守所选许可的署名及相同方式共享条件。"),
    flag("cacheOnly","只读取已缓存的搜索结果",False)])
define("conform",2,"同款编排","GalleryHorizontalEnd","沿用参考镜头的顺序、时长和画幅。只下载选中的画面，不复制参考原声。",[
    inp("matches","matches","相似候选")],"plan",[
    field("picks","逐镜选用","shots",[],private=True),
    choose("resolution","下载清晰度上限",{"480":"480p · 试剪","720":"720p · 标准","1080":"1080p · 高清","240":"240p · 快速"}),
    number("budget","自动选片单个文件上限",12,1,96,1,"MB",hint="按站点预估大小筛选，手动指定可超过此值，最高 96 MB。"),
    flag("inside","在长素材里寻找最相似的区间",True,hint="比较多处实际画面，尽量避免重复取段。"),
    choose("fit","画幅处理",{"cover":"填满 · 居中裁切","contain":"完整保留 · 补边"}),
    flag("variety","尽量避免重复",True),flag("keep","保留本机备选原声",False)])
define("repair",3,"精修这一刻","WandSparkles","在预览里暂停并框选区域。按输出帧定位，可串联多次，关闭节点可比较原画。",[P],"plan",[
    choose("action","处理方式",{"auto":"根据描述选择","detail":"AI 细节增强","erase":"AI 消除与补全","background":"AI 更换背景","replace":"叠入精修图","blur":"局部模糊","light":"局部提亮","dark":"局部压暗","warm":"局部暖色","cool":"局部冷色"}),
    text("instruction","这一处怎样改","例如 去掉框里的路人、让脸清晰一点、背景换成浅蓝色",True,True),
    number("at","从第几秒开始",0,0,86400,.001,private=True),
    number("duration","持续时间",0,0,3600,.001,hint="0 只处理当前一帧。",private=True),
    slider("power","强度",1,.01,1,.01),slider("soft","边缘羽化",.08,0,.45,.01),
    flag("track","短片段跟随选框",False,hint="跟随画面运动，切镜或追踪失败时停止。"),
    field("box","作用区域","hidden","",private=True),field("mask","涂抹区域","hidden","",private=True),
    field("image","精修图或背景图","image","",private=True),
    field("color","纯色背景","color","#bedef4"),
    field("bind","定位版本","hidden","",private=True)])
define("out",4,"预览与导出","MonitorPlay","将连接到这里的时间线输出为 MP4，同时保存审片页和质检记录。",[P],"result",[
    choose("size","分辨率",{"1080":"1080p · 高清","720":"720p · 轻量","2160":"2160p · 4K"}),
    choose("fps","帧率",{"25":"25 fps","auto":"跟随参考片或首镜 · 整数帧率","24":"24 fps","30":"30 fps","50":"50 fps","60":"60 fps"}),
    text("title","文件名","默认使用项目名称",private=True),
    flag("handoff","导出时同时生成剪映精修包",False,hint="也可以在任一预览或成片的审片页单独生成。")])

class FlowError(ValueError):
    def __init__(self,msg,node=None):
        self.node=node
        super().__init__(msg)

def config(kind,data):
    if not isinstance(data,dict):
        raise FlowError("节点设置格式错误")
    result={}
    for field in TYPES[kind]["fields"]:
        k=field["key"]
        value=data.get(k,deepcopy(field["default"]))
        fmt=field["kind"]
        if fmt in ("number","range"):
            ok=type(value) in (int,float) and math.isfinite(value) and field["min"]<=value<=field["max"]
            if field["step"]==1 and ok:
                ok=int(value)==value
                value=int(value)
        elif fmt=="select":
            ok=isinstance(value,str) and value in field["options"]
        elif fmt=="switch":ok=type(value) is bool
        elif fmt=="media":ok=isinstance(value,list) and len(value)<=5000 and all(re.fullmatch(r"M\d{3,8}",str(s)) for s in value)
        elif fmt=="shots":ok=isinstance(value,list) and len(value)<=2500 and all(isinstance(s,dict) for s in value)
        elif fmt=="color":ok=isinstance(value,str) and bool(re.fullmatch("#[0-9a-fA-F]{6}",value))
        elif fmt in ("audio","video","image"):ok=isinstance(value,str) and (not value or re.fullmatch(r"M\d{3,8}",value))
        else:ok=isinstance(value,str) and len(value)<=50000
        if not ok:raise FlowError(f'请检查「{field["label"]}」')
        result[k]=deepcopy(value)
    return result

def clean(raw,portable=False,retain_text=False):
    if not isinstance(raw,dict) or raw.get("schema")!=SCHEMA:
        raise FlowError("请选择本工作台导出的流程文件")
    nodes=raw.get("nodes");edges=raw.get("edges")
    if not isinstance(nodes,list) or not isinstance(edges,list) or len(nodes)>120 or len(edges)>360:
        raise FlowError("流程结构无效或节点太多")
    out={"schema":SCHEMA,"nodes":[],"edges":[]}
    known={}
    for item in nodes:
        if not isinstance(item,dict):raise FlowError("节点格式异常")
        nid=item.get("id"); kind=item.get("type")
        if not isinstance(nid,str) or not re.fullmatch("[a-zA-Z][a-zA-Z0-9_-]{0,48}",nid) or nid in known or nid in ("constructor","prototype","toString","valueOf"):
            raise FlowError("节点编号重复或不合法")
        if not isinstance(kind,str) or kind not in TYPES:raise FlowError(f"不支持节点 {kind}")
        try:cfg=config(kind,item.get("config",{}))
        except FlowError as e:raise FlowError(str(e),nid) from e
        if portable:
            for f in TYPES[kind]["fields"]:
                if f.get("private") and not (retain_text and f["key"] in ("brief","sequence","caption")):
                    cfg[f["key"]]=deepcopy(f["default"])
        coords=[item.get(k,0) for k in ("x","y")]
        if any(type(v) not in (int,float) or not math.isfinite(v) or abs(v)>1e5 for v in coords):
            raise FlowError("节点位置不合法",nid)
        n={"id":nid,"type":kind,"x":round(coords[0],2),"y":round(coords[1],2),"config":cfg}
        if item.get("label"):
            n["label"]=str(item["label"])[:42]
        if item.get("bypass") is True:
            if not can_bypass(kind):raise FlowError("该节点不能旁路",nid)
            n["bypass"]=True
        out["nodes"].append(n);known[nid]=n
    seen=set()
    for e in edges:
        if not isinstance(e,dict):raise FlowError("连线格式异常")
        a,b,port=e.get("from"),e.get("to"),e.get("port")
        if not all(isinstance(v,str) for v in (a,b,port)) or a not in known or b not in known or a==b:
            raise FlowError("连线缺少节点或连接到了自身")
        dest=[p for p in TYPES[known[b]["type"]]["inputs"] if p["id"]==port]
        if not dest or dest[0]["type"]!=TYPES[known[a]["type"]]["output"]:raise FlowError("端口类型不匹配",b)
        if (b,port) in seen:raise FlowError("同一输入端口不能重复连线",b)
        seen.add((b,port))
        out["edges"].append({"from":a,"to":b,"port":port})
    order(out,check=False)
    return out

def can_bypass(kind):
    desc=TYPES[kind]
    return bool(desc["inputs"] and desc["inputs"][0]["type"]==desc["output"] and len([i for i in desc["inputs"] if not i["optional"]])==1)

def order(graph,target=None,check=True):
    nodes={n["id"]:n for n in graph["nodes"]}
    wires={(e["to"],e["port"]):e["from"] for e in graph["edges"]}
    result=[];visiting=set();done=set()
    def visit(key):
        if key in visiting:raise FlowError("连线形成循环，请断开回到上游的连线",key)
        if key in done:return
        if key not in nodes:raise FlowError("请选择要运行的节点")
        visiting.add(key)
        n=nodes[key];info=TYPES[n["type"]];ins={}
        for p in info["inputs"][:1 if n.get("bypass") and check else None]:
            parent=wires.get((key,p["id"]))
            if parent:
                visit(parent);ins[p["id"]]=parent
            elif check and not p["optional"]:
                raise FlowError(f'「{n.get("label") or info["name"]}」还没有连接「{p["label"]}」',key)
        visiting.remove(key);done.add(key)
        result.append((n,ins))
    for k in ([target] if target is not None else nodes):visit(k)
    return result

def preset(rows,wires):
    return clean({"schema":SCHEMA,"nodes":[dict(id=n[0],type=n[1],x=n[2],y=n[3],config=n[4] if len(n)>4 else {}) for n in rows],
             "edges":[dict(zip(("from","to","port"),w)) for w in wires]})

def templates():
    return [
      dict(id="story",name="想法成片",hint="根据描述选镜、编排，输出一条短片。",icon="Sparkles",graph=preset([
        ("source","media",0,0),("scan","split",278,0),("idea","idea",278,258),
        ("cut","arrange",556,100),("out","out",834,100)],
        [("source","scan","clips"),("scan","cut","clips"),("idea","cut","idea"),("cut","out","plan")])),
      dict(id="remake",name="参考视频同款",hint="拆镜 → 联网找相似画面 → 逐镜替换，可选接入自己的素材。",icon="Aperture",graph=preset([
        ("reference","reference",0,0),("seek","seek",278,0),("conform","conform",556,0),
        ("edit","edit",834,0),("out","out",1112,0,{"fps":"auto"})],
        [("reference","seek","guide"),("seek","conform","matches"),("conform","edit","plan"),("edit","out","plan")])),
      dict(id="polish",name="已有视频精修",hint="导入原片，预览时框选一帧或一小段，保留剪映接续编辑所需文件。",icon="WandSparkles",graph=preset([
        ("source","media",0,0),("cut","arrange",278,0,{"mode":"source","sourceShape":True}),("out","out",556,0,{"fps":"auto","handoff":True})],
        [("source","cut","clips"),("cut","out","plan")])),
      dict(id="mood",name="氛围短片",hint="画面调色、慢节奏叠化，另接音乐。",icon="Sunset",graph=preset([
        ("source","media",0,0),("idea","idea",0,248,{"mood":"slow"}),("cut","arrange",278,84),
        ("grade","grade",556,84,{"look":"warm"}),("pace","pace",834,84,{"overlap":.32}),
        ("sound","sound",834,334),("mix","mix",1112,144),("out","out",1390,144)],
        [("source","cut","clips"),("idea","cut","idea"),("cut","grade","plan"),("grade","pace","plan"),
         ("pace","mix","plan"),("sound","mix","music"),("mix","out","plan")])),
      dict(id="long",name="长视频精选",hint="拆分长素材，筛掉短镜头，手动调整顺序。",icon="Scissors",graph=preset([
        ("source","media",0,0),("scan","split",278,0),("filter","select",556,0,{"minSec":1.2,"kind":"video"}),
        ("idea","idea",556,244,{"duration":30}),("cut","arrange",834,100,{"seconds":3}),
        ("edit","edit",1112,100),("out","out",1390,100)],
        [("source","scan","clips"),("scan","filter","clips"),("filter","cut","clips"),("idea","cut","idea"),
         ("cut","edit","plan"),("edit","out","plan")])),
      dict(id="photo",name="照片叙事",hint="按输入顺序播放照片，叠化并添加片尾文字。",icon="GalleryHorizontalEnd",graph=preset([
        ("source","media",0,40),("cut","arrange",278,40,{"mode":"source","seconds":3.5}),
        ("pace","pace",556,40,{"overlap":.52}),("words","words",834,40,{"kind":"outro","y":.5,"face":"serif"}),
        ("out","out",1112,40)],
        [("source","cut","clips"),("cut","pace","plan"),("pace","words","plan"),("words","out","plan")])),
      dict(id="blank",name="空白画布",hint="从节点库开始搭建。",icon="Plus",graph=preset([],[]))
    ]
