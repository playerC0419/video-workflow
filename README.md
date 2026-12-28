# 视频工作流 · Video Workflow

用节点搭建一条可以反复修改的剪辑流程。从一句想法、一组素材或一条参考片开始，逐镜检查编排结果，改动某一帧，再导出视频或分轨文件。工作台包括 19 种节点、7 个起始模板，支持框选节点保存模块、旁路比较、撤销和版本恢复。

[下载 Windows 版源码包](https://github.com/playerC0419/video-workflow/archive/refs/heads/main.zip) · [节点与剪辑说明](GUIDE.md) · [依赖与素材说明](NOTICE.md)

## 选择起点

| 手头的内容 | 模板 | 主要步骤 |
| --- | --- | --- |
| 自己的素材和一句想法 | 想法成片 | 导入素材 → 镜头分析 → 创作想法 → 编排分镜 → 预览与导出 |
| 参考片和希望替换的镜头 | 参考视频同款 | 参考视频拆镜 → 相似素材搜索 → 同款编排 → 分镜微调 |
| 现成的影片 | 已有视频精修 | 保持镜头顺序 → 暂停预览 → 精修这一刻 → 复查前后帧 |
| 其他常用剪辑 | 氛围短片、长视频精选、照片叙事、空白画布 | 可增删节点、改线、保存模板 |

## Windows 桌面版

适合本机图文匹配、精确解码和输出、AI 局部处理或剪映接续编辑。程序通过浏览器打开，只监听本机回环地址。默认使用端口 18743。请保留完整的仓库目录，桌面版和镜像版共用 `docs/ui` 下的界面。

1. 安装 [Python 3.12 x64](https://www.python.org/downloads/windows/) 并保留 Tk 组件。安装 [FFmpeg](https://ffmpeg.org/download.html) 和 FFprobe，确保新终端能运行 `ffmpeg -version` 以及 `ffprobe -version`。
2. 下载 ZIP 并解压到可写目录。首次双击 `setup.cmd`，等待安装到项目内的独立环境。需要联网获取依赖。
3. 双击 `start.cmd`。导入视频或照片，填写想法，点「看分镜」和「运行预览」。通过「运行预览」右侧的箭头导出成片。
4. 若要结束服务，先等画布显示「已保存」，再从右上角「…」选择「退出本机工作台」。

也可以在仓库根目录的 PowerShell 中执行以下命令。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -B -X utf8 studio\launch.pyw
```

### 可选能力

仅运行需要的安装项。安装后重启桌面版。

```powershell
# 中文图文选镜
.\.venv\Scripts\python.exe -X utf8 studio\install_model.py
# FSRCNN 细节增强、MI-GAN 消除与 U²-Net 背景分离
.\.venv\Scripts\python.exe -X utf8 studio\install_repairs.py
# Windows 剪映草稿写入
.\.venv\Scripts\python.exe -X utf8 studio\install_editor.py
```

未安装模型时可以按标签、文件名和画面特征剪辑。联网搜索建议先检查参考镜头的公开检索词。剪映版本之间的导入行为可能有差异。可用分镜、音轨、SRT 和时间线文件接续编辑。生成与回读检查不保证客户端能够识别草稿。

## 数据与隐私

- 默认写入仓库下的 `data/`。可以在启动或安装可选组件前将环境变量 `VIDEO_WORKFLOW_DATA` 指向本机可写的绝对目录。也可以新建 `studio/本机设置.json`，内容例如 `{"data":"D:/VideoWorkflowData"}`。更换位置不会自动搬迁旧项目。
- 选择本机路径时会引用原文件，拖入项目会产生本地副本。备份时请同时保留数据目录和外部原件。下载的流程 JSON 用于复用结构，默认不含素材、手动剪点、精修选区和正文。
- 联网取材会向 Wikimedia Commons 发送通用检索词或你填写的词。请勿填写私人内容。候选授权需逐项复核，导出时保留来源说明。
- 仓库不包含用户的视频、照片、项目历史、个人路径、模型权重或剪映草稿。请勿把桌面工作台直接开放到公网。

## 开发与验证

`studio/` 提供本机应用、节点定义和合成任务。`engine/` 是独立打包的时间线和渲染工具。`docs/ui/` 提供可复用的编辑器界面。

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -p "test_*.py"
node --test tests/test_review.cjs
node --test tests/test_studio.cjs
```

桌面浏览器测试依赖已安装的 Playwright 和 Chromium。可通过 `CHROME_PATH` 指定 Chrome 或 Edge。设置 `FLOW_FX=1` 可检查参考片、局部精修和分轨导出。使用合成素材的常规测试不会改动已有项目。未安装选镜模型时，对应模型测试自动跳过。
