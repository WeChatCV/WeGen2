<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/">
  <picture>
    <source media="(min-width: 701px)" srcset="docs/assets/folio/cover-wide-56ff3ff86a04.webp" />
    <img src="docs/assets/folio/cover-mobile-b12c579bab7a.webp" width="100%" alt="WeGen2 — Many worlds. One model. Native pixel-space generation, editing and composition. 61B total parameters; approximately 7B activated per generation token. Three unretouched example outputs: a Chinese handwritten letter, a layered paper lantern festival, and an embroidered portrait." decoding="async" loading="eager" fetchpriority="high" />
  </picture>
  </a>
</p>

<!-- RESEARCH_BYLINE_START -->
<a id="authors"></a>
<p align="center">
  <span><a href="https://scholar.google.com/citations?user=PGaDirMAAAAJ">Shaobin&nbsp;Zhuang</a><sup>1,*</sup></span> &ensp;
  <span><a href="https://scholar.google.com/citations?user=_fnuIHUAAAAJ&amp;hl=zh-CN&amp;oi=ao">Zhipeng&nbsp;Huang</a><sup>3,*</sup></span> &ensp;
  <span><a href="https://openreview.net/profile?id=%7ECanmiao_Fu1">Canmiao&nbsp;Fu</a><sup>3,†</sup></span> &ensp;
  <span><a href="https://scholar.google.com/citations?hl=zh-CN&amp;user=Z2BTkNIAAAAJ">Xiaoqiang&nbsp;Zhou</a><sup>3</sup></span> &ensp;
  <span><a href="https://openreview.net/profile?id=~Hao_Lu17">Hao&nbsp;Lu</a><sup>3</sup></span> &ensp;
  <span><a href="https://scholar.google.com/citations?hl=zh-CN&amp;user=R_psgxkAAAAJ">Ying&nbsp;Zhang</a><sup>3</sup></span><br />
  <span><a href="https://scholar.google.com/citations?hl=zh-CN&amp;user=WDJL3gYAAAAJ">Chen&nbsp;Li</a><sup>3,‡</sup></span> &ensp;
  <span><a href="https://scholar.google.com/citations?hl=zh-CN&amp;user=MJ2oeCUAAAAJ&amp;view_op=list_works&amp;sortby=pubdate">Jing&nbsp;LYU</a><sup>3</sup></span> &ensp;
  <span><a href="https://scholar.google.com/citations?hl=zh-CN&amp;user=hD948dkAAAAJ">Yali&nbsp;Wang</a><sup>2,‡</sup></span>
</p>
<p align="center"><sub><sup>1</sup>&nbsp;SJTU &ensp; <sup>2</sup>&nbsp;MMLab @ SIAT &ensp; <sup>3</sup>&nbsp;WeChat Vision, Tencent Inc.</sub></p>
<p align="center"><strong>* Joint first authors</strong> · Shaobin Zhuang and Zhipeng Huang<br />
<strong>† Project leader</strong> · Canmiao Fu<br />
<strong>‡ Co-corresponding authors</strong> · Chen Li and Yali Wang</p>
<!-- RESEARCH_BYLINE_END -->

<p align="center">
  <a href="https://zhuangshaobin.github.io/WeGen2/"><img src="docs/assets/folio/nav-project-279bed4bc087.svg" width="120" height="40" alt="Project Page" /></a>
  <a href="https://huggingface.co/GrayShine/WeGen2"><img src="docs/assets/folio/nav-weights-d99f9e90810f.svg" width="120" height="40" alt="Weights" /></a>
  <span title="The paper link will be added after release"><img src="docs/assets/folio/nav-paper-bb7221419ec9.svg" width="120" height="40" alt="Paper — coming soon" /></span>
  <a href="https://zhuangshaobin.github.io/WeGen2/#film"><img src="docs/assets/folio/nav-film-5f601b69f949.svg" width="120" height="40" alt="Watch the film" /></a>
  <a href="docs/inference.md"><img src="docs/assets/folio/nav-guide-fb367ae00cb3.svg" width="120" height="40" alt="Inference guide" /></a>
  <a href="docs/usage.zh-CN.md"><img src="docs/assets/folio/nav-chinese-8c4e414f245c.svg" width="120" height="40" alt="中文说明" /></a>
</p>

**One model for generation, editing, and composition.** WeGen2 works directly in native pixel space, bringing prompts, reference images and earlier outputs into a shared context. **61B total parameters · approximately 7B activated per generation token.**

[Visual tour](#visual-tour) · [Inside the model](#inside-the-model) · [Quick start](#quick-start) · [Authors](#authors)

<a id="visual-tour"></a>

## A visual tour

Photographs, typography, crafted worlds and continuing edits—all from WeGen2. The examples below show complete images and their actual reference inputs.

<p>
  <a href="docs/visual-tour.md#create">
  <picture>
    <source media="(min-width: 701px)" srcset="docs/assets/folio/create-wide-280e2df062a7.webp" />
    <img src="docs/assets/folio/create-mobile-709d875fd5d9.webp" width="100%" alt="Six complete WeGen2 generations: cinematic laundrette, snowy owl in flight, Chinese flower-market poster, English pet-event poster, lighthouse oil painting, and a hand-cut WeGen2 inscription." decoding="async" loading="lazy" />
  </picture>
  </a>
</p>

<p>
  <a href="docs/visual-tour.md#edit">
  <picture>
    <source media="(min-width: 701px)" srcset="docs/assets/folio/edit-wide-a94a5110a363.webp" />
    <img src="docs/assets/folio/edit-mobile-a8ac36fc7fa7.webp" width="100%" alt="Image editing: the original fox and heron composition, followed by a two-colour woodcut reinterpretation. Both complete images are shown." decoding="async" loading="lazy" />
  </picture>
  </a>
</p>

<p>
  <a href="docs/visual-tour.md#combine">
  <picture>
    <source media="(min-width: 701px)" srcset="docs/assets/folio/combine-wide-0f7b71784268.webp" />
    <img src="docs/assets/folio/combine-mobile-dd26c3c2d463.webp" width="100%" alt="Multi-reference composition: two independent couture portraits are combined into a shared gallery scene. Both reference images and the complete generated result are shown." decoding="async" loading="lazy" />
  </picture>
  </a>
</p>

<p>
  <a href="docs/visual-tour.md#virtual-try-on">
  <picture>
    <source media="(min-width: 701px)" srcset="docs/assets/folio/try-on-shopping-wide-405d5b0be35b.webp" />
    <img src="docs/assets/folio/try-on-shopping-mobile-c66cd64ac3d3.webp" width="100%" alt="Virtual try-on with the source portrait, eight full shopping-page screenshots and the outfit generated by WeGen2." decoding="async" loading="lazy" />
  </picture>
  </a>
</p>

<p>
  <a href="docs/visual-tour.md#sequence">
  <picture>
    <source media="(min-width: 701px)" srcset="docs/assets/folio/sequence-wide-e646fc70cff2.webp" />
    <img src="docs/assets/folio/sequence-mobile-26f1e9201b7b.webp" width="100%" alt="An Art Nouveau playbill goes through three edits. A white peacock replaces the phoenix, a new title and subtitle fill the upper cartouche, and a ticket panel adds the venue and performance time." decoding="async" loading="lazy" />
  </picture>
  </a>
</p>

[Explore the complete collection](https://zhuangshaobin.github.io/WeGen2/) · [Read the original prompts](docs/visual-tour.md)

<a id="inside-the-model"></a>

## Inside the model

<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#method"><img src="docs/assets/display/repo-showcase-model-5536bc6f4acd.svg" width="100%" alt="Native pixel-space modeling. A-MoT connects understanding and generation through joint attention, with image and timestep residual pathways inside generation. A-MoE combines an always-active shared expert with a router-selected subset of experts. Expert count is schematic." decoding="async" loading="lazy" /></a>
</p>

**A-MoT** connects understanding and generation through joint attention. **A-MoE** combines shared and token-routed experts. Learned patch modules connect RGB images directly to the backbone, without a separate pretrained vision encoder or latent autoencoder at inference. [View the architecture at full size →](docs/assets/repo-showcase-model.svg)

<details>
<summary><b>Top-tier results across 11 benchmarks</b> — generation, editing, and composition</summary>

<p>
  <a href="https://zhuangshaobin.github.io/WeGen2/#results"><img src="docs/assets/benchmarks.svg" width="100%" alt="The paper's benchmark overview, with separate groups for text-to-image generation and for editing and reference composition." decoding="async" loading="lazy" /></a>
</p>

Each benchmark uses its own metric. Individual scores, comparison settings, and prompt-enhancement reporting are described in the paper. [Benchmark overview →](https://zhuangshaobin.github.io/WeGen2/#results)

</details>

<a id="quick-start"></a>

<p>
  <a href="docs/inference.md"><img src="docs/assets/display/repo-start-0369ac41d2b4.svg" width="100%" alt="Build with WeGen2. Your next idea starts here: Python API, command line, and multi-turn sessions." decoding="async" loading="lazy" /></a>
</p>

## Quick start

**01 · Install.** Use Python 3.10 or newer and install PyTorch for your accelerator environment, then:

```bash
git clone https://github.com/zhuangshaobin/WeGen2.git
cd WeGen2
pip install -e .
```

**02 · Download and create.** Download WeGen2 and its BF16 prompt enhancer together. [Qwen3-VL-30B-A3B-Instruct](https://huggingface.co/Qwen/Qwen3-VL-30B-A3B-Instruct) rewrites each image request in the user’s language, using the supplied references and recent edits. WeGen2 renders the resulting instruction.

```bash
hf auth login
hf download GrayShine/WeGen2 --local-dir ./weights/WeGen2
```

Start a session to carry generated images into later edits.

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
  <a href="docs/inference.md"><img src="docs/assets/folio/nav-guide-fb367ae00cb3.svg" alt="Full inference guide" width="120" height="40" decoding="async" loading="lazy" /></a>
  <a href="docs/usage.zh-CN.md"><img src="docs/assets/folio/nav-chinese-8c4e414f245c.svg" alt="中文使用说明" width="120" height="40" decoding="async" loading="lazy" /></a>
</p>

<a id="release-status"></a>

## Release status

WeGen2 is intended as a foundation for further research, adaptation, and community development. This repository contains the standalone inference implementation.

| Project page                                                     | Code            | Weights and licensing                                                              |
| :--------------------------------------------------------------- | :-------------- | :--------------------------------------------------------------------------------- |
| [Publicly accessible ↗](https://zhuangshaobin.github.io/WeGen2/) | Private preview | Private BF16 checkpoint; [Hugging Face ↗](https://huggingface.co/GrayShine/WeGen2) |

<details>
<summary><b>About the examples</b></summary>

Selected examples illustrate visual capabilities. Fine details and long edit sequences can drift. The architectural rendering is a visual concept, not a dimensionally verified reconstruction; reference highlights indicate visible correspondence rather than exact product replication. The featured sequence uses successive image edits. Comic panels on the project page are assembled from separate image generations, and robot sequences are image edits. Experimental text decoding may produce repeated punctuation and is not a validated capability of this checkpoint.

</details>
