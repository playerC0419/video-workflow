# 视频工作流 · Video Workflow

用节点搭建一条可以反复修改的剪辑流程。从一句想法、一组素材或一条参考片开始，逐镜检查编排结果，改动某一帧，再导出视频或分轨文件。工作台包括 19 种节点、7 个起始模板，支持框选节点保存模块、旁路比较、撤销和版本恢复。

**[直接打开网页镜像](https://playerc0419.github.io/video-workflow/)** · [用示例体验分镜](https://playerc0419.github.io/video-workflow/?template=demo) · [下载 Windows 版源码包](https://github.com/playerC0419/video-workflow/archive/refs/heads/main.zip) · [节点与剪辑说明](GUIDE.md) · [依赖与素材说明](NOTICE.md)

## 浏览器版

[打开画布](https://playerc0419.github.io/video-workflow/) · [按参考节奏剪](https://playerc0419.github.io/video-workflow/?template=remake) · [已有视频精修](https://playerc0419.github.io/video-workflow/?template=polish)

无需安装即可拖入视频和照片，保存工作流、修改分镜、预览、标注和下载短片。点击「试剪示例」会创建独立项目，用三张程序生成的风景画面体验操作。建议使用新版桌面 Chrome 或 Edge。左下角有使用指南。手机默认显示便于点击的步骤列表，底部可切换为可拖拽的节点画布。

| 能力 | 网页镜像 | Windows 桌面版 |
| --- | --- | --- |
| 画布、模板、模块与剪点 | 支持，保存在当前浏览器 | 支持，保存在所选磁盘 |
| 参考片与检索 | 采样拆镜、色彩与构图匹配、手动或通用检索词 | FFmpeg 拆镜，可选本机图文模型 |
| 局部精修 | 框选与涂抹、锐化、亮度、冷暖、模糊、精修图叠入 | 另有本机 AI 模型、跟踪和精修单 |
| 导出 | 上限 1080p、180 秒、7200 帧，优先 MP4，设备不支持时尝试 WebM | 最高 4K，可生成分轨精修包和剪映草稿 |
| 回改 | 版本、标记、时间线、字幕、来源清单 | 另有本机项目文件和独立审片页 |

浏览器版利用设备本身的解码和编码能力，自动帧率为 25 fps。大文件、复杂编码、光流补帧和精确音频处理建议使用桌面版。网页不会上传原始素材。通常刷新页面后可在同一浏览器继续使用。若页面提示「临时工作区」，说明当前浏览器不允许站点存储，关闭或刷新前请下载重要内容。浏览器空间不足、清除网站数据或关闭隐私窗口可能移除本地项目，请保留原件并下载重要版本。

### 断网时使用

下载并解压仓库后，可以在根目录运行 `python tools/offline.py` 生成 `dist/video-workflow.html`。双击这个文件即可在新版桌面浏览器里操作，无需安装运行库或启动本机服务。需要 Python 3.12 来打包。联网搜索仍需网络。单文件版与在线站点分别保存项目。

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
node --test tests/test_web.cjs
.\.venv\Scripts\python.exe tools\schema.py --check
```

GitHub Pages 发布 `main` 分支的 `/docs`。镜像使用相对路径，无需后端。可在仓库根目录执行 `python -m http.server 8080 --bind 127.0.0.1 --directory docs` 后打开 [本机测试页](http://127.0.0.1:8080/)。节点定义变更后用 `python tools/schema.py` 重新生成浏览器配置文件。

浏览器测试依赖已安装的 Playwright 和 Chromium。可通过 `CHROME_PATH` 指定 Chrome 或 Edge。设置 `FLOW_FX=1` 可检查参考片、局部精修和分轨导出。使用合成素材的常规测试不会改动已有项目。未安装选镜模型时，对应模型测试自动跳过。
