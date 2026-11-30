# WeGen2 使用说明

[返回 README](https://github.com/WeChatCV/WeGen2) · [项目页](https://wechatcv.github.io/WeGen2/) · [模型仓库](https://huggingface.co/GrayShine/WeGen2)

WeGen2 支持文生图、单图编辑、多图参考和多轮编辑。当前为私有预览，模型下载需要仓库访问权限。

## 环境与安装

使用 Python 3.10 或更高版本。先安装适合推理设备且版本匹配的 PyTorch 和 torchvision，再安装 WeGen2。代码和权重目前都需要仓库访问权限。

```bash
git clone https://github.com/WeChatCV/WeGen2.git
cd WeGen2
python -m pip install -e .
hf auth login
hf download GrayShine/WeGen2 --local-dir ./weights/WeGen2
```

发布包包含 WeGen2 和 BF16 的 [Qwen3-VL-30B-A3B-Instruct](https://huggingface.co/Qwen/Qwen3-VL-30B-A3B-Instruct)。WeGen2 的分片和配置位于 `weights/WeGen2/`，扩写模型、分词器和图像处理配置位于 `prompt_enhancer/` 子目录。已有 WeGen2 权重时，可单独补齐扩写器。

```bash
hf download GrayShine/WeGen2 --include 'prompt_enhancer/*' --local-dir ./weights/WeGen2
```

两个模型的权重共需约 186 GB 磁盘空间，缓存和输出另计。首次生成时，扩写器默认加载到 CPU 内存，后续各轮复用。它的权重约占 58 GiB。需要加速时，用全局参数 `--pe-device` 或 Python 的 `pe_device` 指定支持 BF16 且有足够剩余内存的设备，同时为推理保留工作空间。WeGen2 的设备由 `--devices` 单独指定。

按平常的方式写指令即可。需要逐字呈现的文字用引号标出。局部编辑可以说明要保留的内容，多图合成按传入顺序说明各图的作用。连续编辑时，扩写器还能看到上一轮结果。

## 生成图片

```bash
wegen2 --model ./weights/WeGen2 --devices auto generate \
  --prompt "一座位于海底的歌剧院，精致的珊瑚建筑，电影感光线" \
  --size 1024 1024 --seed 42 --output ./outputs/opera.png
```

`--size` 的顺序是宽、高，均须为 32 的倍数。请根据图像分辨率、上下文长度和可用内存配置运行环境。

## 编辑与多图参考

在生成命令中加入 `--image ./input.png` 即可编辑。多个 `--image` 按顺序提供多张参考图，提示词也应按该顺序描述图像。

```bash
wegen2 --model ./weights/WeGen2 --devices auto generate \
  --image ./person.png --image ./outfit.png \
  --prompt "让第一张图的人物穿上第二张图的服装，保留人物身份和场景。" \
  --size 768 1024 --output ./outputs/result.png
```

参考图按比例缩放，并适配图像块对齐和像素预算，不会被直接拉伸为正方形。

单图编辑只传一张原图：

```bash
wegen2 --model ./weights/WeGen2 generate \
  --image ./lamp.png --prompt "将底座改为蓝色陶瓷，保留灯罩和构图。" \
  --size 768 1152 --output ./outputs/lamp.png
```

## 多轮编辑

```bash
wegen2 --model ./weights/WeGen2 --devices auto sequence \
  --request ./examples/story.json --output ./outputs/story
```

每一轮生成都会在 `results.json` 里保存原始指令、实际送入 WeGen2 的扩写指令和输出文件名。上一轮生成图会自动成为下一轮的上下文。JSON 中额外的 `images` 路径相对于该 JSON 文件所在目录解析。请使用新的输出目录，避免覆盖已有结果。处理无关的新任务时，新建会话或调用 `session.reset()`；每次直接调用 `pipe.generate(...)` 都会新建会话。

## 常用参数

| 参数               | 含义                                         |
| ------------------ | -------------------------------------------- |
| `--seed`           | 随机种子；固定运行环境下便于复现             |
| `--steps`          | 采样时间点数；默认 50，对应 49 次 Euler 更新 |
| `--text-guidance`  | 文本引导强度；默认 4.0                       |
| `--image-guidance` | 图像引导强度；默认 1.0                       |
| `--devices`        | 指定设备列表；`auto` 自动选择可见 CUDA 设备  |

Python 调用及会话示例见 [推理指南](inference.md#python-api)。文字问答接口目前属于实验功能，当前图像 checkpoint 可能输出重复标点，不能视为已验证的问答能力。
