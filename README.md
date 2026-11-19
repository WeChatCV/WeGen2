<p align="center">
  <a href="https://zhuangshaobin.github.io/WeGen2/"><img src="docs/assets/release-cover.webp?v=20261119design" width="100%" alt="WeGen2 — Native Pixel-Space Modeling for Unified Multimodal Creation. 61B total parameters, approximately 7B activated per generation token. Selected photographic, illustrated, crafted, and text-rich model outputs." /></a>
</p>

<p align="center">
  <span title="Paper will be available after release"><img src="docs/assets/badge-paper.svg" alt="Paper — coming soon" height="28" /></span>
  <a href="https://zhuangshaobin.github.io/WeGen2/"><img src="docs/assets/badge-project.svg" alt="Project Page" height="28" /></a>
  <a href="https://zhuangshaobin.github.io/WeGen2/#film"><img src="docs/assets/badge-film.svg" alt="Watch the Film" height="28" /></a>
  <a href="https://huggingface.co/GrayShine/WeGen2"><img src="docs/assets/badge-weights.svg" alt="Weights" height="28" /></a>
  <a href="docs/inference.md"><img src="docs/assets/badge-guide.svg" alt="Inference Guide" height="28" /></a>
  <a href="docs/usage.zh-CN.md"><img src="docs/assets/badge-chinese.svg" alt="中文说明" height="28" /></a>
</p>

**One model for generation, editing, and composition.** WeGen2 works directly in native pixel space, bringing prompts, images, and conversation history into a shared context. It has **61B total parameters**, with approximately **7B activated per generation token**.

[Quick start](#quick-start) · [Inference guide](docs/inference.md) · [中文说明](docs/usage.zh-CN.md) · [Release status](#release-status)

### Create. Edit. Keep going.

A prompt starts a world. A reference shapes it. The next turn continues it. Explore the [interactive gallery](https://zhuangshaobin.github.io/WeGen2/#capabilities), including full-resolution images, draggable editing comparisons, and reference correspondences.

<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#editing"><img src="docs/assets/repo-editing.webp" width="100%" alt="Instruction-guided editing: the source paper city in daylight, followed by WeGen2's moonlit edit." /></a>
</p>
<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#references"><img src="docs/assets/repo-references.webp" width="49%" alt="Multi-reference composition: a source person and eight garment or accessory references guide the generated outfit." /></a>
  <a href="https://zhuangshaobin.github.io/WeGen2/#stories"><img src="docs/assets/repo-sequence.webp" width="49%" alt="An eight-panel illustrated story, generated sequentially and assembled into a comic." /></a>
</p>

### One model. Native pixels.

- **A-MoT:** understanding and generation communicate through joint attention; generation contains dedicated image and timestep residual pathways.
- **A-MoE:** shared experts and token-dependent routed experts combine common and specialized computation.
- **Direct RGB:** learned patch modules connect images to the backbone, without a separate pretrained vision encoder or latent autoencoder.

WeGen2 achieves top-tier results across **11 generation, editing, and composition benchmarks**. Explore the [model architecture](https://zhuangshaobin.github.io/WeGen2/#method) and [benchmark overview](https://zhuangshaobin.github.io/WeGen2/#results).

### Quick start

Install PyTorch for your accelerator, then install this repository with Python 3.10 or newer:

```bash
git clone git@github.com:zhuangshaobin/WeGen2.git
cd WeGen2
pip install -e .
```

After obtaining the checkpoint, generate an image with the Python interface:

```python
from wegen2 import WeGen2Pipeline

pipe = WeGen2Pipeline.from_pretrained(
    "./weights/WeGen2", devices="auto"
)
image = pipe.generate(
    "An intricate paper mountain city, a red train on a curved bridge, "
    "layered jade-green paper, warm studio light."
)
image.save("paper-world.png")
```

**[Full inference guide →](docs/inference.md)** covers installation, checkpoint loading, CLI generation, image editing, multiple references, multi-turn sessions, and the Python API. **[中文使用说明 →](docs/usage.zh-CN.md)**

### Release status

WeGen2 is a pretrained model released **without reinforcement learning or distillation**, intended for further research, adaptation, and community development. This repository contains the standalone inference implementation.

**Release status.** The project page is publicly accessible. The code repository is in private preview; model weights and final licensing are not yet released. The [Hugging Face destination](https://huggingface.co/GrayShine/WeGen2) is reserved for that release.

**Scope.** Selected examples illustrate visual capabilities. Fine details and long edit sequences can drift. Comic panels are assembled from separate image generations; robot sequences are image edits. Experimental text decoding may produce repeated punctuation and is not a validated capability of this checkpoint.

### Team

Shaobin Zhuang · Zhipeng Huang · Canmiao Fu · Xiaoqiang Zhou · Hao Lu · Ying Zhang · Chen Li · Jing LYU · Yali Wang

Shanghai Jiaotong University · WeChat Vision, Tencent Inc. · Shenzhen Institutes of Advanced Technology
