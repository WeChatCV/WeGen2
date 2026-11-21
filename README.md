<p align="center">
  <a href="https://zhuangshaobin.github.io/WeGen2/"><img src="docs/assets/release-cover.webp?v=20261122type" width="100%" alt="WeGen2 — Native Pixel-Space Modeling for Unified Multimodal Creation. 61B total parameters, approximately 7B activated per generation token. Selected photographic, illustrated, crafted, and text-rich model outputs." /></a>
</p>

<p align="center">
  <span title="Paper will be available after release"><img src="docs/assets/badge-paper.svg?v=20261122type" alt="Paper — coming soon" height="28" /></span>
  <a href="https://zhuangshaobin.github.io/WeGen2/"><img src="docs/assets/badge-project.svg?v=20261122type" alt="Project Page" height="28" /></a>
  <a href="https://zhuangshaobin.github.io/WeGen2/#film"><img src="docs/assets/badge-film.svg?v=20261122type" alt="Watch the Film" height="28" /></a>
  <a href="https://huggingface.co/GrayShine/WeGen2"><img src="docs/assets/badge-weights.svg?v=20261122type" alt="Weights" height="28" /></a>
  <a href="docs/inference.md"><img src="docs/assets/badge-guide.svg?v=20261122type" alt="Inference Guide" height="28" /></a>
  <a href="docs/usage.zh-CN.md"><img src="docs/assets/badge-chinese.svg" alt="中文说明" height="28" /></a>
</p>

**One model for generation, editing, and composition.** WeGen2 works directly in native pixel space, bringing prompts, images, and conversation history into a shared context. It has **61B total parameters**, with approximately **7B activated per generation token**.

[Visual tour](#visual-tour) · [Inside the model](#inside-the-model) · [Quick start](#quick-start) · [Release status](#release-status)

<a id="visual-tour"></a>

## A visual tour

From an architectural sketch to a rendered concept; from several references to a new composition; from one image to the next chapter. These are selected WeGen2 outputs—open a panel to explore the corresponding gallery.

<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#editing"><img src="docs/assets/repo-showcase-editing.webp?v=20261122type2" width="100%" alt="From a sketch to a world. A hand-drawn architectural source guides a WeGen2 concept rendering. This is a visual concept, not a dimensionally verified reconstruction." /></a>
</p>

<details>
<summary><b>More transformations</b> — change the light, the season, or the medium</summary>

<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#editing"><img src="docs/assets/repo-editing.webp?v=20261122type" width="100%" alt="Source and edited result: the paper city changes from day to night." /></a>
</p>
<p>
  <a href="docs/assets/atrium.webp"><img src="docs/assets/previews/atrium-960.webp" width="49%" alt="Source: a green miniature city in a glass sphere." /></a>
  <a href="docs/assets/atrium-winter.webp"><img src="docs/assets/previews/atrium-winter-960.webp" width="49%" alt="Edited result: a snow-covered miniature city in the same atrium." /></a>
</p>

[Drag across the source and edited images on the project page →](https://zhuangshaobin.github.io/WeGen2/#editing)

</details>

<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#references"><img src="docs/assets/repo-showcase-references.webp?v=20261122type2" width="100%" alt="Bring the pieces together. A source person and eight garment or accessory references guide one generated outfit. Explore the project page for visible correspondences and detail differences." /></a>
</p>

<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#stories"><img src="docs/assets/repo-showcase-story.webp?v=20261122type2" width="100%" alt="Let the story unfold. Eight sequentially generated comic panels follow a fox and a robot making a birthday cake." /></a>
</p>

<details>
<summary><b>Keep creating in context</b> — add a reply, then revise the conversation</summary>

<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#context"><img src="docs/assets/repo-showcase-context.webp?v=20261122type2" width="100%" alt="A fictional chat interface across three states: the starting conversation, an added reply and penguin sticker, and a subsequent edit to the messages." /></a>
</p>

Each image becomes context for the next edit. [Inspect the full-resolution sequence →](https://zhuangshaobin.github.io/WeGen2/#context)

</details>

<a id="inside-the-model"></a>

## Inside the model

<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#method"><img src="docs/assets/repo-showcase-model.svg?v=20261122type" width="100%" alt="Native pixel-space modeling. A-MoT connects understanding and generation through joint attention, with image and timestep residual pathways inside generation. A-MoE combines an always-active shared expert with a router-selected subset of experts. Expert count is schematic." /></a>
</p>

**A-MoT** connects understanding and generation through joint attention. **A-MoE** combines shared and token-routed experts. Learned patch modules connect RGB images directly to the backbone, without a separate pretrained vision encoder or latent autoencoder at inference. [View the architecture at full size →](docs/assets/repo-showcase-model.svg)

<details>
<summary><b>Top-tier results across 11 benchmarks</b> — generation, editing, and composition</summary>

<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#results"><img src="docs/assets/benchmarks.svg" width="100%" alt="The paper's benchmark overview, with separate groups for text-to-image generation and for editing and reference composition." /></a>
</p>

Each benchmark uses its own metric. Individual scores, comparison settings, and prompt-enhancement reporting are described in the paper. [Benchmark overview →](https://zhuangshaobin.github.io/WeGen2/#results)

</details>

<a id="quick-start"></a>

<p>
  <a href="docs/inference.md"><img src="docs/assets/repo-start.svg?v=20261122type" width="100%" alt="Build with WeGen2. Your next idea starts here: Python API, command line, and multi-turn sessions." /></a>
</p>

## Quick start

**01 · Install.** Use Python 3.10 or newer and install PyTorch for your accelerator environment, then:

```bash
git clone git@github.com:zhuangshaobin/WeGen2.git
cd WeGen2
pip install -e .
```

**02 · Create.** After obtaining the checkpoint, start a session. Each generated image becomes context for the next turn.

```python
from wegen2 import WeGen2Pipeline

pipe = WeGen2Pipeline.from_pretrained(
    "./weights/WeGen2", devices="auto"
)
session = pipe.session()

image = session.generate(
    "An intricate paper mountain city, "
    "a red train on a curved bridge, "
    "layered jade-green paper, warm studio light."
)
image.save("paper-world.png")

night = session.generate(
    "Change the scene to night. Light the windows."
)
night.save("paper-world-night.png")
```

**03 · Make it yours.** The same interface supports a single edit, multiple references, and longer sessions.

<details>
<summary><b>Edit an image or compose from multiple references</b></summary>

```python
# Single-image editing
edited = pipe.generate(
    "Turn this landscape into a monochrome ink painting.",
    images=["landscape.png"],
)
edited.save("ink-painting.png")

# Multiple visual references, in instruction order
composed = pipe.generate(
    "Place the person from the first image in the setting of the second image.",
    images=["person.png", "setting.png"],
)
composed.save("composition.png")
```

</details>

<p>
  <a href="docs/inference.md"><img src="docs/assets/badge-guide.svg?v=20261122type" alt="Full inference guide" height="28" /></a>
  <a href="docs/usage.zh-CN.md"><img src="docs/assets/badge-chinese.svg" alt="中文使用说明" height="28" /></a>
</p>

<a id="release-status"></a>

## Release status

WeGen2 is intended as a foundation for further research, adaptation, and community development, **without reinforcement learning or distillation**. This repository contains the standalone inference implementation.

| Project page                                                     | Code            | Weights and licensing                                                              |
| :--------------------------------------------------------------- | :-------------- | :--------------------------------------------------------------------------------- |
| [Publicly accessible ↗](https://zhuangshaobin.github.io/WeGen2/) | Private preview | Forthcoming; [Hugging Face destination ↗](https://huggingface.co/GrayShine/WeGen2) |

<details>
<summary><b>About the examples</b></summary>

Selected examples illustrate visual capabilities. Fine details and long edit sequences can drift. The architectural rendering is a visual concept, not a dimensionally verified reconstruction; reference highlights indicate visible correspondence rather than exact product replication. Comic panels are assembled from separate image generations, and robot sequences are image edits. Experimental text decoding may produce repeated punctuation and is not a validated capability of this checkpoint.

</details>

## Team

Shaobin Zhuang · Zhipeng Huang · Canmiao Fu · Xiaoqiang Zhou · Hao Lu · Ying Zhang · Chen Li · Jing LYU · Yali Wang

Shanghai Jiaotong University · WeChat Vision, Tencent Inc. · Shenzhen Institutes of Advanced Technology
