# 依赖和素材

- 图标使用 [Lucide](https://lucide.dev/)，附[原始许可声明](docs/ui/Lucide-LICENSE.txt)。
- 桌面版需自行安装 [FFmpeg](https://ffmpeg.org/) 及 [Python 依赖](requirements.txt)。仓库不含这些工具的二进制程序。
- 可选图文模型为 [Chinese-CLIP ONNX](https://huggingface.co/Xenova/chinese-clip-vit-base-patch16)。可选精修模型为 [FSRCNN](https://github.com/Saafke/FSRCNN_Tensorflow)、[MI-GAN](https://huggingface.co/imagingforgood/mi-gan-512-onnx)、[U²-Net](https://huggingface.co/edgetools/u2netp)。安装器检查模型文件大小和摘要，下载源包含 Hugging Face、HF Mirror 和 GitHub。使用前请核对相应模型的发布条款。
- 可选剪映草稿写入使用 [pyJianYingDraft 0.3.1](https://pypi.org/project/pyJianYingDraft/0.3.1/)。本项目与剪映官方没有隶属关系。
- 网上取材使用 [Wikimedia Commons](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)。筛选公共领域、CC0、CC BY 和单独选择的 CC BY-SA 标记。视频只选能识别为无声的候选。按实际作品核对作者、许可、修改说明、共享要求与其他权利。网页版与本机版均不自动获取参考片配乐。

- 浏览器版在用户设备上调用 WebCodecs 编码，使用 [mp4-muxer 5.2.2](https://www.npmjs.com/package/mp4-muxer/v/5.2.2)（[MIT 许可](docs/vendor/mp4-muxer-LICENSE.txt)）及 [webm-muxer 5.1.4](https://www.npmjs.com/package/webm-muxer/v/5.1.4)（[MIT 许可](docs/vendor/webm-muxer-LICENSE.txt)）封装文件。发行模块及其声明保存在 `docs/vendor`。
- 浏览器试剪示例在设备上用 Canvas 绘制，未使用任何个人影像或在线图片。

第三方许可仅适用于对应的组件和素材。
