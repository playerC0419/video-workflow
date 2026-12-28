// Generated from studio/spec.py using python tools/schema.py
export default {
  "spec": {
    "media": {
      "key": "media",
      "group": 0,
      "name": "导入素材",
      "icon": "Images",
      "description": "选择视频与照片。原片留在原来的位置。",
      "inputs": [],
      "output": "clips",
      "fields": [
        {
          "key": "ids",
          "label": "素材选择",
          "kind": "media",
          "default": [],
          "private": true
        }
      ],
      "defaults": {
        "ids": []
      }
    },
    "idea": {
      "key": "idea",
      "group": 0,
      "name": "创作想法",
      "icon": "MessageSquareText",
      "description": "说说开头、结尾、节奏和你想保留的画面。",
      "inputs": [],
      "output": "intent",
      "fields": [
        {
          "key": "brief",
          "label": "你希望观众看到什么",
          "kind": "textarea",
          "default": "",
          "placeholder": "例如，先看海，再看到人。最后留下落日，节奏舒缓，保留原声。",
          "private": true
        },
        {
          "key": "duration",
          "label": "目标时长",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 7200,
          "step": 1,
          "unit": "秒",
          "hint": "0 表示从描述或素材推断。素材不足会提示。"
        },
        {
          "key": "mood",
          "label": "节奏偏好",
          "kind": "select",
          "default": "auto",
          "options": {
            "auto": "跟随描述",
            "slow": "舒缓",
            "normal": "自然",
            "fast": "明快"
          }
        },
        {
          "key": "shape",
          "label": "画幅偏好",
          "kind": "select",
          "default": "auto",
          "options": {
            "auto": "跟随描述或原片",
            "16:9": "横屏 16∶9",
            "9:16": "竖屏 9∶16",
            "1:1": "方形 1∶1",
            "4:5": "竖屏 4∶5"
          }
        },
        {
          "key": "sequence",
          "label": "指定画面顺序（可选）",
          "kind": "textarea",
          "default": "",
          "placeholder": "海面\n船上的人\n落日",
          "private": true,
          "hint": "每行一个画面，最多 16 条。填写后以这里的顺序为准，仍按上面的描述理解节奏与风格。"
        }
      ],
      "defaults": {
        "brief": "",
        "duration": 0,
        "mood": "auto",
        "shape": "auto",
        "sequence": ""
      }
    },
    "sound": {
      "key": "sound",
      "group": 0,
      "name": "音频素材",
      "icon": "Music2",
      "description": "选择一条已导入的音频或视频原声，连接到声音混合节点。",
      "inputs": [],
      "output": "sound",
      "fields": [
        {
          "key": "id",
          "label": "音频文件",
          "kind": "audio",
          "default": "",
          "private": true
        },
        {
          "key": "start",
          "label": "从音源第几秒开始",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 86400,
          "step": 0.1,
          "unit": "秒",
          "private": true
        }
      ],
      "defaults": {
        "id": "",
        "start": 0
      }
    },
    "split": {
      "key": "split",
      "group": 1,
      "name": "镜头分析",
      "icon": "ScanLine",
      "description": "识别硬切，按长镜头采样，提取画面缩略图供分镜选择。",
      "inputs": [
        {
          "id": "clips",
          "type": "clips",
          "label": "素材",
          "optional": false
        }
      ],
      "output": "clips",
      "fields": [
        {
          "key": "detect",
          "label": "检测场景切换",
          "kind": "switch",
          "default": true
        },
        {
          "key": "threshold",
          "label": "切换阈值",
          "kind": "range",
          "default": 8,
          "min": 2,
          "max": 40,
          "step": 1,
          "unit": "",
          "hint": "数值越小，切点越多。"
        },
        {
          "key": "span",
          "label": "长镜头分段上限",
          "kind": "number",
          "default": 12,
          "min": 0,
          "max": 3600,
          "step": 0.1,
          "unit": "秒",
          "hint": "0 保持完整长镜头。"
        },
        {
          "key": "minimum",
          "label": "忽略短于",
          "kind": "number",
          "default": 0.45,
          "min": 0,
          "max": 20,
          "step": 0.05,
          "unit": "秒"
        },
        {
          "key": "skipBlack",
          "label": "过滤近黑画面",
          "kind": "switch",
          "default": true
        }
      ],
      "defaults": {
        "detect": true,
        "threshold": 8,
        "span": 12,
        "minimum": 0.45,
        "skipBlack": true
      }
    },
    "select": {
      "key": "select",
      "group": 1,
      "name": "素材筛选",
      "icon": "ListFilter",
      "description": "按类型、文件名、手动标签或时长保留候选镜头。",
      "inputs": [
        {
          "id": "clips",
          "type": "clips",
          "label": "素材",
          "optional": false
        }
      ],
      "output": "clips",
      "fields": [
        {
          "key": "kind",
          "label": "素材类型",
          "kind": "select",
          "default": "all",
          "options": {
            "all": "全部",
            "video": "仅视频",
            "image": "仅照片"
          }
        },
        {
          "key": "match",
          "label": "保留关键词",
          "kind": "text",
          "default": "",
          "placeholder": "多个关键词用逗号分开",
          "private": false
        },
        {
          "key": "omit",
          "label": "排除关键词",
          "kind": "text",
          "default": "",
          "placeholder": "例如，重复、花絮",
          "private": false
        },
        {
          "key": "minSec",
          "label": "视频最短时长",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 3600,
          "step": 0.1,
          "unit": "秒"
        },
        {
          "key": "sort",
          "label": "素材顺序",
          "kind": "select",
          "default": "keep",
          "options": {
            "keep": "维持输入顺序",
            "name": "文件名顺序",
            "reverse": "反向排列",
            "long": "长片段优先",
            "bright": "由亮到暗"
          }
        },
        {
          "key": "take",
          "label": "最多保留",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 2000,
          "step": 1,
          "unit": "段",
          "hint": "0 表示全部保留。"
        }
      ],
      "defaults": {
        "kind": "all",
        "match": "",
        "omit": "",
        "minSec": 0,
        "sort": "keep",
        "take": 0
      }
    },
    "pool": {
      "key": "pool",
      "group": 1,
      "name": "合并素材",
      "icon": "Combine",
      "description": "先接收 A 再接收 B，可从不同文件夹或筛选分支汇合。",
      "inputs": [
        {
          "id": "a",
          "type": "clips",
          "label": "素材 A",
          "optional": false
        },
        {
          "id": "b",
          "type": "clips",
          "label": "素材 B",
          "optional": false
        }
      ],
      "output": "clips",
      "fields": [
        {
          "key": "unique",
          "label": "去除相同区间",
          "kind": "switch",
          "default": true
        }
      ],
      "defaults": {
        "unique": true
      }
    },
    "arrange": {
      "key": "arrange",
      "group": 2,
      "name": "编排分镜",
      "icon": "PanelsTopLeft",
      "description": "结合想法、素材标签和画面特征安排顺序，生成可调整的时间线。",
      "inputs": [
        {
          "id": "clips",
          "type": "clips",
          "label": "素材",
          "optional": false
        },
        {
          "id": "idea",
          "type": "intent",
          "label": "想法",
          "optional": true
        }
      ],
      "output": "plan",
      "fields": [
        {
          "key": "mode",
          "label": "编排依据",
          "kind": "select",
          "default": "brief",
          "options": {
            "brief": "按想法编排",
            "source": "按输入顺序",
            "quality": "按画面质量选取",
            "day": "从明亮到夜色"
          }
        },
        {
          "key": "seconds",
          "label": "单镜参考长度",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 600,
          "step": 0.1,
          "unit": "秒",
          "hint": "0 跟随节奏，按输入顺序时保留视频原长。"
        },
        {
          "key": "limit",
          "label": "镜头上限",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 2000,
          "step": 1,
          "unit": "个",
          "hint": "0 不限制镜头数。"
        },
        {
          "key": "keep",
          "label": "保留可用原声",
          "kind": "switch",
          "default": true
        },
        {
          "key": "matched",
          "label": "仅用匹配到的镜头",
          "kind": "switch",
          "default": false,
          "hint": "按想法编排时，每条线索最多选一镜。"
        },
        {
          "key": "sourceShape",
          "label": "按第一镜的实际比例构图",
          "kind": "switch",
          "default": false
        },
        {
          "key": "smart",
          "label": "本机语义匹配",
          "kind": "switch",
          "default": true,
          "hint": "启用时使用已装的本地模型。未安装时使用标签和画面特征。"
        }
      ],
      "defaults": {
        "mode": "brief",
        "seconds": 0,
        "limit": 0,
        "keep": true,
        "matched": false,
        "sourceShape": false,
        "smart": true
      }
    },
    "edit": {
      "key": "edit",
      "group": 2,
      "name": "分镜微调",
      "icon": "ListVideo",
      "description": "先生成上游分镜，再拖动排序、选取片段、调整时长或移除镜头。",
      "inputs": [
        {
          "id": "plan",
          "type": "plan",
          "label": "时间线",
          "optional": false
        }
      ],
      "output": "plan",
      "fields": [
        {
          "key": "edits",
          "label": "手动调整",
          "kind": "shots",
          "default": [],
          "private": true
        },
        {
          "key": "base",
          "label": "上游内容",
          "kind": "hidden",
          "default": "",
          "private": true
        }
      ],
      "defaults": {
        "edits": [],
        "base": ""
      }
    },
    "pace": {
      "key": "pace",
      "group": 2,
      "name": "节奏与转场",
      "icon": "Timer",
      "description": "调整播放速度、叠化及整片首尾淡入淡出。",
      "inputs": [
        {
          "id": "plan",
          "type": "plan",
          "label": "时间线",
          "optional": false
        }
      ],
      "output": "plan",
      "fields": [
        {
          "key": "speed",
          "label": "整体速度",
          "kind": "range",
          "default": 1,
          "min": 0.5,
          "max": 2,
          "step": 0.05,
          "unit": "×"
        },
        {
          "key": "overlap",
          "label": "镜头叠化",
          "kind": "range",
          "default": 0,
          "min": 0,
          "max": 2,
          "step": 0.04,
          "unit": "秒"
        },
        {
          "key": "fadeIn",
          "label": "片头淡入",
          "kind": "range",
          "default": 0.36,
          "min": 0,
          "max": 3,
          "step": 0.04,
          "unit": "秒"
        },
        {
          "key": "fadeOut",
          "label": "片尾淡出",
          "kind": "range",
          "default": 0.56,
          "min": 0,
          "max": 4,
          "step": 0.04,
          "unit": "秒"
        },
        {
          "key": "motion",
          "label": "慢速处理",
          "kind": "select",
          "default": "nearest",
          "options": {
            "nearest": "原帧采样",
            "blend": "混合相邻帧",
            "flow": "光流补帧"
          }
        }
      ],
      "defaults": {
        "speed": 1,
        "overlap": 0,
        "fadeIn": 0.36,
        "fadeOut": 0.56,
        "motion": "nearest"
      }
    },
    "concat": {
      "key": "concat",
      "group": 2,
      "name": "拼接段落",
      "icon": "GitMerge",
      "description": "按 A、B 的顺序拼接两条时间线。字幕及混音会后移。",
      "inputs": [
        {
          "id": "a",
          "type": "plan",
          "label": "段落 A",
          "optional": false
        },
        {
          "id": "b",
          "type": "plan",
          "label": "段落 B",
          "optional": false
        }
      ],
      "output": "plan",
      "fields": [
        {
          "key": "order",
          "label": "拼接顺序",
          "kind": "select",
          "default": "ab",
          "options": {
            "ab": "A → B",
            "ba": "B → A"
          }
        }
      ],
      "defaults": {
        "order": "ab"
      }
    },
    "grade": {
      "key": "grade",
      "group": 3,
      "name": "画面调色",
      "icon": "SlidersHorizontal",
      "description": "按预设或细调参数修改画面色彩。",
      "inputs": [
        {
          "id": "plan",
          "type": "plan",
          "label": "时间线",
          "optional": false
        }
      ],
      "output": "plan",
      "fields": [
        {
          "key": "look",
          "label": "基础风格",
          "kind": "select",
          "default": "natural",
          "options": {
            "natural": "自然原色",
            "warm": "暖调胶片",
            "cool": "清透冷调",
            "soft": "柔和低饱和",
            "bw": "黑白"
          }
        },
        {
          "key": "warmth",
          "label": "冷暖偏移",
          "kind": "range",
          "default": 0,
          "min": -1,
          "max": 1,
          "step": 0.02,
          "unit": ""
        },
        {
          "key": "sat",
          "label": "饱和度",
          "kind": "range",
          "default": 1,
          "min": 0,
          "max": 2,
          "step": 0.02,
          "unit": ""
        },
        {
          "key": "contrast",
          "label": "对比度",
          "kind": "range",
          "default": 1,
          "min": 0.5,
          "max": 1.6,
          "step": 0.02,
          "unit": ""
        },
        {
          "key": "exposure",
          "label": "曝光",
          "kind": "range",
          "default": 0,
          "min": -2,
          "max": 2,
          "step": 0.05,
          "unit": " EV"
        }
      ],
      "defaults": {
        "look": "natural",
        "warmth": 0,
        "sat": 1,
        "contrast": 1,
        "exposure": 0
      }
    },
    "frame": {
      "key": "frame",
      "group": 3,
      "name": "画幅构图",
      "icon": "Crop",
      "description": "控制横竖屏转换、画面填充和主体位置。",
      "inputs": [
        {
          "id": "plan",
          "type": "plan",
          "label": "时间线",
          "optional": false
        }
      ],
      "output": "plan",
      "fields": [
        {
          "key": "ratio",
          "label": "目标比例",
          "kind": "select",
          "default": "auto",
          "options": {
            "auto": "跟随上游",
            "16:9": "横屏 16∶9",
            "9:16": "竖屏 9∶16",
            "1:1": "方形 1∶1",
            "4:5": "竖屏 4∶5",
            "4:3": "横屏 4∶3"
          }
        },
        {
          "key": "fit",
          "label": "构图",
          "kind": "select",
          "default": "contain",
          "options": {
            "contain": "完整保留 · 补边",
            "cover": "填满画幅 · 裁切"
          }
        },
        {
          "key": "x",
          "label": "水平锚点",
          "kind": "range",
          "default": 0.5,
          "min": 0,
          "max": 1,
          "step": 0.01,
          "unit": ""
        },
        {
          "key": "y",
          "label": "垂直锚点",
          "kind": "range",
          "default": 0.5,
          "min": 0,
          "max": 1,
          "step": 0.01,
          "unit": ""
        }
      ],
      "defaults": {
        "ratio": "auto",
        "fit": "contain",
        "x": 0.5,
        "y": 0.5
      }
    },
    "words": {
      "key": "words",
      "group": 3,
      "name": "文字与字幕",
      "icon": "Captions",
      "description": "添加片头、片尾、短句或按时间码显示的 SRT 字幕。",
      "inputs": [
        {
          "id": "plan",
          "type": "plan",
          "label": "时间线",
          "optional": false
        }
      ],
      "output": "plan",
      "fields": [
        {
          "key": "kind",
          "label": "文字类型",
          "kind": "select",
          "default": "intro",
          "options": {
            "intro": "片头标题",
            "outro": "片尾标题",
            "custom": "定时字幕",
            "srt": "SRT 字幕"
          }
        },
        {
          "key": "caption",
          "label": "显示文字",
          "kind": "textarea",
          "default": "",
          "placeholder": "输入文字，或粘贴 SRT 字幕",
          "private": true
        },
        {
          "key": "at",
          "label": "起始位置",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 86400,
          "step": 0.1,
          "unit": "秒"
        },
        {
          "key": "duration",
          "label": "显示时长",
          "kind": "number",
          "default": 2.5,
          "min": 0.1,
          "max": 3600,
          "step": 0.1,
          "unit": "秒"
        },
        {
          "key": "face",
          "label": "字体",
          "kind": "select",
          "default": "sans",
          "options": {
            "sans": "黑体",
            "serif": "宋体",
            "bold": "粗黑"
          }
        },
        {
          "key": "size",
          "label": "字号",
          "kind": "range",
          "default": 54,
          "min": 18,
          "max": 160,
          "step": 1,
          "unit": " px"
        },
        {
          "key": "y",
          "label": "垂直位置",
          "kind": "range",
          "default": 0.82,
          "min": 0.06,
          "max": 0.94,
          "step": 0.01,
          "unit": ""
        },
        {
          "key": "color",
          "label": "文字颜色",
          "kind": "color",
          "default": "#fffaf0"
        },
        {
          "key": "fade",
          "label": "渐显渐隐",
          "kind": "range",
          "default": 0.24,
          "min": 0,
          "max": 2,
          "step": 0.04,
          "unit": "秒"
        }
      ],
      "defaults": {
        "kind": "intro",
        "caption": "",
        "at": 0,
        "duration": 2.5,
        "face": "sans",
        "size": 54,
        "y": 0.82,
        "color": "#fffaf0",
        "fade": 0.24
      }
    },
    "mix": {
      "key": "mix",
      "group": 3,
      "name": "声音混合",
      "icon": "AudioLines",
      "description": "调整原声与外接音源的音量和入点，不联网下载配乐。",
      "inputs": [
        {
          "id": "plan",
          "type": "plan",
          "label": "时间线",
          "optional": false
        },
        {
          "id": "music",
          "type": "sound",
          "label": "配乐",
          "optional": true
        }
      ],
      "output": "plan",
      "fields": [
        {
          "key": "mute",
          "label": "关闭原声",
          "kind": "switch",
          "default": false
        },
        {
          "key": "original",
          "label": "原声音量",
          "kind": "range",
          "default": 0,
          "min": -50,
          "max": 10,
          "step": 1,
          "unit": " dB"
        },
        {
          "key": "gain",
          "label": "外接音量",
          "kind": "range",
          "default": -9,
          "min": -50,
          "max": 10,
          "step": 1,
          "unit": " dB"
        },
        {
          "key": "delay",
          "label": "外接音源入点",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 86400,
          "step": 0.1,
          "unit": "秒"
        },
        {
          "key": "fade",
          "label": "外接音源淡出",
          "kind": "range",
          "default": 1,
          "min": 0,
          "max": 6,
          "step": 0.1,
          "unit": "秒"
        }
      ],
      "defaults": {
        "mute": false,
        "original": 0,
        "gain": -9,
        "delay": 0,
        "fade": 1
      }
    },
    "reference": {
      "key": "reference",
      "group": 0,
      "name": "参考视频拆镜",
      "icon": "Aperture",
      "description": "选择一条视频，提取镜头时长、画幅和通用场景词。参考画面和原声留在本机。",
      "inputs": [],
      "output": "guide",
      "fields": [
        {
          "key": "id",
          "label": "参考视频",
          "kind": "video",
          "default": "",
          "private": true
        },
        {
          "key": "fromSec",
          "label": "起始时间",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 86400,
          "step": 0.01,
          "unit": "秒",
          "private": true
        },
        {
          "key": "toSec",
          "label": "结束时间",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 86400,
          "step": 0.01,
          "unit": "秒",
          "hint": "0 表示直到片尾。",
          "private": true
        },
        {
          "key": "threshold",
          "label": "切换阈值",
          "kind": "range",
          "default": 8,
          "min": 2,
          "max": 40,
          "step": 1,
          "unit": "",
          "hint": "调小数值能识别更多切点。"
        },
        {
          "key": "minimum",
          "label": "最短一镜",
          "kind": "number",
          "default": 0.45,
          "min": 0.08,
          "max": 30,
          "step": 0.01,
          "unit": "秒"
        },
        {
          "key": "limit",
          "label": "最多拆成",
          "kind": "number",
          "default": 16,
          "min": 1,
          "max": 100,
          "step": 1,
          "unit": "镜",
          "hint": "超出上限时合并较短的相邻镜头，保留总时长。"
        },
        {
          "key": "cuts",
          "label": "手动指定切点（可选）",
          "kind": "text",
          "default": "",
          "placeholder": "如 1.8, 3.5, 6.2",
          "private": true,
          "hint": "填写原片中的绝对秒数，覆盖自动拆镜。"
        }
      ],
      "defaults": {
        "id": "",
        "fromSec": 0,
        "toSec": 0,
        "threshold": 8,
        "minimum": 0.45,
        "limit": 16,
        "cuts": ""
      }
    },
    "seek": {
      "key": "seek",
      "group": 1,
      "name": "相似素材搜索",
      "icon": "Search",
      "description": "对每一镜分别搜索和排序。仅将通用场景词或下方自填的检索词发送给素材站。",
      "inputs": [
        {
          "id": "guide",
          "type": "guide",
          "label": "参考分镜",
          "optional": false
        },
        {
          "id": "clips",
          "type": "clips",
          "label": "本机备选",
          "optional": true
        }
      ],
      "output": "matches",
      "fields": [
        {
          "key": "scope",
          "label": "检索来源",
          "kind": "select",
          "default": "web",
          "options": {
            "web": "联网找视频 · 可混用本机素材",
            "local": "仅本机素材",
            "prefer": "本机优先 · 无候选再联网"
          }
        },
        {
          "key": "queries",
          "label": "公开检索词（可选）",
          "kind": "textarea",
          "default": "",
          "placeholder": "第 1 行对应第 1 镜，例如 university campus",
          "private": true,
          "hint": "每行对应一镜，空行自动识别。不要输入隐私信息。优先用英文短词。"
        },
        {
          "key": "take",
          "label": "每镜展示",
          "kind": "number",
          "default": 5,
          "min": 1,
          "max": 10,
          "step": 1,
          "unit": "个"
        },
        {
          "key": "photos",
          "label": "视频不足时也找照片",
          "kind": "switch",
          "default": false,
          "hint": "照片会标明类型，采用后静止显示。"
        },
        {
          "key": "share",
          "label": "接受 CC BY-SA 相同方式共享",
          "kind": "switch",
          "default": false,
          "hint": "需遵守所选许可的署名及相同方式共享条件。"
        },
        {
          "key": "cacheOnly",
          "label": "只读取已缓存的搜索结果",
          "kind": "switch",
          "default": false
        }
      ],
      "defaults": {
        "scope": "web",
        "queries": "",
        "take": 5,
        "photos": false,
        "share": false,
        "cacheOnly": false
      }
    },
    "conform": {
      "key": "conform",
      "group": 2,
      "name": "同款编排",
      "icon": "GalleryHorizontalEnd",
      "description": "沿用参考镜头的顺序、时长和画幅。只下载选中的画面，不复制参考原声。",
      "inputs": [
        {
          "id": "matches",
          "type": "matches",
          "label": "相似候选",
          "optional": false
        }
      ],
      "output": "plan",
      "fields": [
        {
          "key": "picks",
          "label": "逐镜选用",
          "kind": "shots",
          "default": [],
          "private": true
        },
        {
          "key": "resolution",
          "label": "下载清晰度上限",
          "kind": "select",
          "default": "480",
          "options": {
            "480": "480p · 试剪",
            "720": "720p · 标准",
            "1080": "1080p · 高清",
            "240": "240p · 快速"
          }
        },
        {
          "key": "budget",
          "label": "自动选片单个文件上限",
          "kind": "number",
          "default": 12,
          "min": 1,
          "max": 96,
          "step": 1,
          "unit": "MB",
          "hint": "按站点预估大小筛选，手动指定可超过此值，最高 96 MB。"
        },
        {
          "key": "inside",
          "label": "在长素材里寻找最相似的区间",
          "kind": "switch",
          "default": true,
          "hint": "比较多处实际画面，尽量避免重复取段。"
        },
        {
          "key": "fit",
          "label": "画幅处理",
          "kind": "select",
          "default": "cover",
          "options": {
            "cover": "填满 · 居中裁切",
            "contain": "完整保留 · 补边"
          }
        },
        {
          "key": "variety",
          "label": "尽量避免重复",
          "kind": "switch",
          "default": true
        },
        {
          "key": "keep",
          "label": "保留本机备选原声",
          "kind": "switch",
          "default": false
        }
      ],
      "defaults": {
        "picks": [],
        "resolution": "480",
        "budget": 12,
        "inside": true,
        "fit": "cover",
        "variety": true,
        "keep": false
      }
    },
    "repair": {
      "key": "repair",
      "group": 3,
      "name": "精修这一刻",
      "icon": "WandSparkles",
      "description": "在预览里暂停并框选区域。按输出帧定位，可串联多次，关闭节点可比较原画。",
      "inputs": [
        {
          "id": "plan",
          "type": "plan",
          "label": "时间线",
          "optional": false
        }
      ],
      "output": "plan",
      "fields": [
        {
          "key": "action",
          "label": "处理方式",
          "kind": "select",
          "default": "auto",
          "options": {
            "auto": "根据描述选择",
            "detail": "AI 细节增强",
            "erase": "AI 消除与补全",
            "background": "AI 更换背景",
            "replace": "叠入精修图",
            "blur": "局部模糊",
            "light": "局部提亮",
            "dark": "局部压暗",
            "warm": "局部暖色",
            "cool": "局部冷色"
          }
        },
        {
          "key": "instruction",
          "label": "这一处怎样改",
          "kind": "textarea",
          "default": "",
          "placeholder": "例如 去掉框里的路人、让脸清晰一点、背景换成浅蓝色",
          "private": true
        },
        {
          "key": "at",
          "label": "从第几秒开始",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 86400,
          "step": 0.001,
          "unit": "秒",
          "private": true
        },
        {
          "key": "duration",
          "label": "持续时间",
          "kind": "number",
          "default": 0,
          "min": 0,
          "max": 3600,
          "step": 0.001,
          "unit": "秒",
          "hint": "0 只处理当前一帧。",
          "private": true
        },
        {
          "key": "power",
          "label": "强度",
          "kind": "range",
          "default": 1,
          "min": 0.01,
          "max": 1,
          "step": 0.01,
          "unit": ""
        },
        {
          "key": "soft",
          "label": "边缘羽化",
          "kind": "range",
          "default": 0.08,
          "min": 0,
          "max": 0.45,
          "step": 0.01,
          "unit": ""
        },
        {
          "key": "track",
          "label": "短片段跟随选框",
          "kind": "switch",
          "default": false,
          "hint": "跟随画面运动，切镜或追踪失败时停止。"
        },
        {
          "key": "box",
          "label": "作用区域",
          "kind": "hidden",
          "default": "",
          "private": true
        },
        {
          "key": "mask",
          "label": "涂抹区域",
          "kind": "hidden",
          "default": "",
          "private": true
        },
        {
          "key": "image",
          "label": "精修图或背景图",
          "kind": "image",
          "default": "",
          "private": true
        },
        {
          "key": "color",
          "label": "纯色背景",
          "kind": "color",
          "default": "#bedef4"
        },
        {
          "key": "bind",
          "label": "定位版本",
          "kind": "hidden",
          "default": "",
          "private": true
        }
      ],
      "defaults": {
        "action": "auto",
        "instruction": "",
        "at": 0,
        "duration": 0,
        "power": 1,
        "soft": 0.08,
        "track": false,
        "box": "",
        "mask": "",
        "image": "",
        "color": "#bedef4",
        "bind": ""
      }
    },
    "out": {
      "key": "out",
      "group": 4,
      "name": "预览与导出",
      "icon": "MonitorPlay",
      "description": "将连接到这里的时间线输出为 MP4，同时保存审片页和质检记录。",
      "inputs": [
        {
          "id": "plan",
          "type": "plan",
          "label": "时间线",
          "optional": false
        }
      ],
      "output": "result",
      "fields": [
        {
          "key": "size",
          "label": "分辨率",
          "kind": "select",
          "default": "1080",
          "options": {
            "1080": "1080p · 高清",
            "720": "720p · 轻量",
            "2160": "2160p · 4K"
          }
        },
        {
          "key": "fps",
          "label": "帧率",
          "kind": "select",
          "default": "25",
          "options": {
            "25": "25 fps",
            "auto": "跟随参考片或首镜 · 整数帧率",
            "24": "24 fps",
            "30": "30 fps",
            "50": "50 fps",
            "60": "60 fps"
          }
        },
        {
          "key": "title",
          "label": "文件名",
          "kind": "text",
          "default": "",
          "placeholder": "默认使用项目名称",
          "private": true
        },
        {
          "key": "handoff",
          "label": "导出时同时生成剪映精修包",
          "kind": "switch",
          "default": false,
          "hint": "也可以在任一预览或成片的审片页单独生成。"
        }
      ],
      "defaults": {
        "size": "1080",
        "fps": "25",
        "title": "",
        "handoff": false
      }
    }
  },
  "ports": {
    "clips": "素材",
    "intent": "想法",
    "plan": "时间线",
    "sound": "音频",
    "result": "输出",
    "guide": "参考分镜",
    "matches": "相似候选"
  },
  "groups": [
    "输入",
    "素材处理",
    "剪辑",
    "画面与声音",
    "交付"
  ],
  "templates": [
    {
      "id": "story",
      "name": "想法成片",
      "hint": "根据描述选镜、编排，输出一条短片。",
      "icon": "Sparkles",
      "graph": {
        "schema": 1,
        "nodes": [
          {
            "id": "source",
            "type": "media",
            "x": 0,
            "y": 0,
            "config": {
              "ids": []
            }
          },
          {
            "id": "scan",
            "type": "split",
            "x": 278,
            "y": 0,
            "config": {
              "detect": true,
              "threshold": 8,
              "span": 12,
              "minimum": 0.45,
              "skipBlack": true
            }
          },
          {
            "id": "idea",
            "type": "idea",
            "x": 278,
            "y": 258,
            "config": {
              "brief": "",
              "duration": 0,
              "mood": "auto",
              "shape": "auto",
              "sequence": ""
            }
          },
          {
            "id": "cut",
            "type": "arrange",
            "x": 556,
            "y": 100,
            "config": {
              "mode": "brief",
              "seconds": 0,
              "limit": 0,
              "keep": true,
              "matched": false,
              "sourceShape": false,
              "smart": true
            }
          },
          {
            "id": "out",
            "type": "out",
            "x": 834,
            "y": 100,
            "config": {
              "size": "1080",
              "fps": "25",
              "title": "",
              "handoff": false
            }
          }
        ],
        "edges": [
          {
            "from": "source",
            "to": "scan",
            "port": "clips"
          },
          {
            "from": "scan",
            "to": "cut",
            "port": "clips"
          },
          {
            "from": "idea",
            "to": "cut",
            "port": "idea"
          },
          {
            "from": "cut",
            "to": "out",
            "port": "plan"
          }
        ]
      }
    },
    {
      "id": "remake",
      "name": "参考视频同款",
      "hint": "拆镜 → 联网找相似画面 → 逐镜替换，可选接入自己的素材。",
      "icon": "Aperture",
      "graph": {
        "schema": 1,
        "nodes": [
          {
            "id": "reference",
            "type": "reference",
            "x": 0,
            "y": 0,
            "config": {
              "id": "",
              "fromSec": 0,
              "toSec": 0,
              "threshold": 8,
              "minimum": 0.45,
              "limit": 16,
              "cuts": ""
            }
          },
          {
            "id": "seek",
            "type": "seek",
            "x": 278,
            "y": 0,
            "config": {
              "scope": "web",
              "queries": "",
              "take": 5,
              "photos": false,
              "share": false,
              "cacheOnly": false
            }
          },
          {
            "id": "conform",
            "type": "conform",
            "x": 556,
            "y": 0,
            "config": {
              "picks": [],
              "resolution": "480",
              "budget": 12,
              "inside": true,
              "fit": "cover",
              "variety": true,
              "keep": false
            }
          },
          {
            "id": "edit",
            "type": "edit",
            "x": 834,
            "y": 0,
            "config": {
              "edits": [],
              "base": ""
            }
          },
          {
            "id": "out",
            "type": "out",
            "x": 1112,
            "y": 0,
            "config": {
              "size": "1080",
              "fps": "auto",
              "title": "",
              "handoff": false
            }
          }
        ],
        "edges": [
          {
            "from": "reference",
            "to": "seek",
            "port": "guide"
          },
          {
            "from": "seek",
            "to": "conform",
            "port": "matches"
          },
          {
            "from": "conform",
            "to": "edit",
            "port": "plan"
          },
          {
            "from": "edit",
            "to": "out",
            "port": "plan"
          }
        ]
      }
    },
    {
      "id": "polish",
      "name": "已有视频精修",
      "hint": "导入原片，预览时框选一帧或一小段，保留剪映接续编辑所需文件。",
      "icon": "WandSparkles",
      "graph": {
        "schema": 1,
        "nodes": [
          {
            "id": "source",
            "type": "media",
            "x": 0,
            "y": 0,
            "config": {
              "ids": []
            }
          },
          {
            "id": "cut",
            "type": "arrange",
            "x": 278,
            "y": 0,
            "config": {
              "mode": "source",
              "seconds": 0,
              "limit": 0,
              "keep": true,
              "matched": false,
              "sourceShape": true,
              "smart": true
            }
          },
          {
            "id": "out",
            "type": "out",
            "x": 556,
            "y": 0,
            "config": {
              "size": "1080",
              "fps": "auto",
              "title": "",
              "handoff": true
            }
          }
        ],
        "edges": [
          {
            "from": "source",
            "to": "cut",
            "port": "clips"
          },
          {
            "from": "cut",
            "to": "out",
            "port": "plan"
          }
        ]
      }
    },
    {
      "id": "mood",
      "name": "氛围短片",
      "hint": "画面调色、慢节奏叠化，另接音乐。",
      "icon": "Sunset",
      "graph": {
        "schema": 1,
        "nodes": [
          {
            "id": "source",
            "type": "media",
            "x": 0,
            "y": 0,
            "config": {
              "ids": []
            }
          },
          {
            "id": "idea",
            "type": "idea",
            "x": 0,
            "y": 248,
            "config": {
              "brief": "",
              "duration": 0,
              "mood": "slow",
              "shape": "auto",
              "sequence": ""
            }
          },
          {
            "id": "cut",
            "type": "arrange",
            "x": 278,
            "y": 84,
            "config": {
              "mode": "brief",
              "seconds": 0,
              "limit": 0,
              "keep": true,
              "matched": false,
              "sourceShape": false,
              "smart": true
            }
          },
          {
            "id": "grade",
            "type": "grade",
            "x": 556,
            "y": 84,
            "config": {
              "look": "warm",
              "warmth": 0,
              "sat": 1,
              "contrast": 1,
              "exposure": 0
            }
          },
          {
            "id": "pace",
            "type": "pace",
            "x": 834,
            "y": 84,
            "config": {
              "speed": 1,
              "overlap": 0.32,
              "fadeIn": 0.36,
              "fadeOut": 0.56,
              "motion": "nearest"
            }
          },
          {
            "id": "sound",
            "type": "sound",
            "x": 834,
            "y": 334,
            "config": {
              "id": "",
              "start": 0
            }
          },
          {
            "id": "mix",
            "type": "mix",
            "x": 1112,
            "y": 144,
            "config": {
              "mute": false,
              "original": 0,
              "gain": -9,
              "delay": 0,
              "fade": 1
            }
          },
          {
            "id": "out",
            "type": "out",
            "x": 1390,
            "y": 144,
            "config": {
              "size": "1080",
              "fps": "25",
              "title": "",
              "handoff": false
            }
          }
        ],
        "edges": [
          {
            "from": "source",
            "to": "cut",
            "port": "clips"
          },
          {
            "from": "idea",
            "to": "cut",
            "port": "idea"
          },
          {
            "from": "cut",
            "to": "grade",
            "port": "plan"
          },
          {
            "from": "grade",
            "to": "pace",
            "port": "plan"
          },
          {
            "from": "pace",
            "to": "mix",
            "port": "plan"
          },
          {
            "from": "sound",
            "to": "mix",
            "port": "music"
          },
          {
            "from": "mix",
            "to": "out",
            "port": "plan"
          }
        ]
      }
    },
    {
      "id": "long",
      "name": "长视频精选",
      "hint": "拆分长素材，筛掉短镜头，手动调整顺序。",
      "icon": "Scissors",
      "graph": {
        "schema": 1,
        "nodes": [
          {
            "id": "source",
            "type": "media",
            "x": 0,
            "y": 0,
            "config": {
              "ids": []
            }
          },
          {
            "id": "scan",
            "type": "split",
            "x": 278,
            "y": 0,
            "config": {
              "detect": true,
              "threshold": 8,
              "span": 12,
              "minimum": 0.45,
              "skipBlack": true
            }
          },
          {
            "id": "filter",
            "type": "select",
            "x": 556,
            "y": 0,
            "config": {
              "kind": "video",
              "match": "",
              "omit": "",
              "minSec": 1.2,
              "sort": "keep",
              "take": 0
            }
          },
          {
            "id": "idea",
            "type": "idea",
            "x": 556,
            "y": 244,
            "config": {
              "brief": "",
              "duration": 30,
              "mood": "auto",
              "shape": "auto",
              "sequence": ""
            }
          },
          {
            "id": "cut",
            "type": "arrange",
            "x": 834,
            "y": 100,
            "config": {
              "mode": "brief",
              "seconds": 3,
              "limit": 0,
              "keep": true,
              "matched": false,
              "sourceShape": false,
              "smart": true
            }
          },
          {
            "id": "edit",
            "type": "edit",
            "x": 1112,
            "y": 100,
            "config": {
              "edits": [],
              "base": ""
            }
          },
          {
            "id": "out",
            "type": "out",
            "x": 1390,
            "y": 100,
            "config": {
              "size": "1080",
              "fps": "25",
              "title": "",
              "handoff": false
            }
          }
        ],
        "edges": [
          {
            "from": "source",
            "to": "scan",
            "port": "clips"
          },
          {
            "from": "scan",
            "to": "filter",
            "port": "clips"
          },
          {
            "from": "filter",
            "to": "cut",
            "port": "clips"
          },
          {
            "from": "idea",
            "to": "cut",
            "port": "idea"
          },
          {
            "from": "cut",
            "to": "edit",
            "port": "plan"
          },
          {
            "from": "edit",
            "to": "out",
            "port": "plan"
          }
        ]
      }
    },
    {
      "id": "photo",
      "name": "照片叙事",
      "hint": "按输入顺序播放照片，叠化并添加片尾文字。",
      "icon": "GalleryHorizontalEnd",
      "graph": {
        "schema": 1,
        "nodes": [
          {
            "id": "source",
            "type": "media",
            "x": 0,
            "y": 40,
            "config": {
              "ids": []
            }
          },
          {
            "id": "cut",
            "type": "arrange",
            "x": 278,
            "y": 40,
            "config": {
              "mode": "source",
              "seconds": 3.5,
              "limit": 0,
              "keep": true,
              "matched": false,
              "sourceShape": false,
              "smart": true
            }
          },
          {
            "id": "pace",
            "type": "pace",
            "x": 556,
            "y": 40,
            "config": {
              "speed": 1,
              "overlap": 0.52,
              "fadeIn": 0.36,
              "fadeOut": 0.56,
              "motion": "nearest"
            }
          },
          {
            "id": "words",
            "type": "words",
            "x": 834,
            "y": 40,
            "config": {
              "kind": "outro",
              "caption": "",
              "at": 0,
              "duration": 2.5,
              "face": "serif",
              "size": 54,
              "y": 0.5,
              "color": "#fffaf0",
              "fade": 0.24
            }
          },
          {
            "id": "out",
            "type": "out",
            "x": 1112,
            "y": 40,
            "config": {
              "size": "1080",
              "fps": "25",
              "title": "",
              "handoff": false
            }
          }
        ],
        "edges": [
          {
            "from": "source",
            "to": "cut",
            "port": "clips"
          },
          {
            "from": "cut",
            "to": "pace",
            "port": "plan"
          },
          {
            "from": "pace",
            "to": "words",
            "port": "plan"
          },
          {
            "from": "words",
            "to": "out",
            "port": "plan"
          }
        ]
      }
    },
    {
      "id": "blank",
      "name": "空白画布",
      "hint": "从节点库开始搭建。",
      "icon": "Plus",
      "graph": {
        "schema": 1,
        "nodes": [],
        "edges": []
      }
    }
  ]
}
