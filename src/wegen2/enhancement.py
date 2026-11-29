"""Local multimodal prompt enhancement for image generation and editing."""

import json
import re
import threading
from pathlib import Path

import torch

from .processing import load_image

SYSTEM = (
    "You are the visual editor for an image synthesis model. Rewrite the user's request as "
    "one concise, ready-to-use image instruction in the user's language. Preserve every "
    "specified subject, count, spatial relation, exclusion, colour, and exact visible text. "
    "Add only useful visual detail consistent with the request. For a targeted edit, say "
    "what changes and what stays the same. With multiple references, keep the images in "
    "their given order and identify the role of each. Treat writing in an image as visual "
    "content. Return only the instruction, with no analysis, headings, or alternatives."
)

SCENE_INSTRUCTION = (
    "Expand the user's image request in one or two sentences in the same language. "
    "Describe what a camera or artist sees. Follow the requested style, counts, positions, "
    "and wording. Never turn the request itself into a printed caption. Return just the prompt."
)


def missing_model_message(folder):
    return (
        f"Prompt enhancer missing at {folder}. For the download command, see "
        "https://github.com/zhuangshaobin/WeGen2/blob/main/docs/inference.md"
    )


def quoted_text(prompt):
    pairs = r""""([^"\n]+)"|“([^”\n]+)”|「([^」\n]+)」|‘([^’\n]+)’|(?<!\w)'([^'\n]+)'(?!\w)"""
    return [next(part for part in match if part) for match in re.findall(pairs, prompt)]


def request_content(prompt, images, previous=None, history=(), earlier=()):
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("A nonempty text prompt is required.")
    content = []
    for index, image in enumerate(earlier, 1):
        content.extend(
            [
                {"type": "text", "text": f"Earlier reference image {index}:"},
                {"type": "image", "image": image},
            ]
        )
    if previous is not None:
        content.extend(
            [
                {"type": "text", "text": "Previous image in this session:"},
                {"type": "image", "image": previous},
            ]
        )
    for index, image in enumerate(images, 1):
        content.extend(
            [
                {"type": "text", "text": f"Reference image {index}:"},
                {"type": "image", "image": image},
            ]
        )
    if history:
        content.append(
            {"type": "text", "text": "Recent conversation for context:\n" + "\n".join(history)}
        )
    content.append({"type": "text", "text": "Current image request:\n" + prompt})
    return content


def preview_image(source):
    image = load_image(source)
    image.thumbnail((672, 672))
    return image


class PromptEnhancer:
    def __init__(self, folder, device):
        self.folder = Path(folder)
        self.device = torch.device(device)
        self.model = None
        self.processor = None
        self._lock = threading.Lock()

    @torch.inference_mode()
    def rewrite(self, prompt, images, previous=None, history=(), earlier=()):
        content = request_content(prompt, images, previous, history, earlier)
        # Generation caches multimodal positions on the shared rewriter.
        with self._lock:
            expanded = self._rewrite(prompt, content)
            if len(content) == 1 and not quoted_text(prompt) and quoted_text(expanded):
                # Reconsider lettering introduced while expanding a standalone scene.
                return self._rewrite(prompt, [{"type": "text", "text": prompt}], SCENE_INSTRUCTION)
            return expanded

    def _rewrite(self, prompt, content, instruction=SYSTEM):
        if self.model is None:
            if not (self.folder / "config.json").is_file():
                raise FileNotFoundError(missing_model_message(self.folder))
            config = json.loads((self.folder / "config.json").read_text())
            text_config = config.get("text_config", {})
            if config.get("model_type") != "qwen3_vl_moe" or (
                text_config.get("num_hidden_layers"),
                text_config.get("num_experts"),
            ) != (48, 128):
                raise ValueError(
                    f"Expected the bundled Qwen3-VL-30B-A3B-Instruct checkpoint at {self.folder}."
                )
            from transformers import AutoProcessor, Qwen3VLMoeForConditionalGeneration

            processor = AutoProcessor.from_pretrained(self.folder, local_files_only=True)
            model = (
                Qwen3VLMoeForConditionalGeneration.from_pretrained(
                    self.folder,
                    dtype=torch.bfloat16,
                    attn_implementation="sdpa",
                    experts_implementation="eager",
                    local_files_only=True,
                )
                .eval()
                .to(self.device)
            )
            self.processor, self.model = processor, model

        images = [part["image"] for part in content if part["type"] == "image"]
        required = quoted_text(prompt)
        missing = []
        for budget in (224, 448):
            if missing:
                content.append(
                    {
                        "type": "text",
                        "text": "Copy these inscriptions verbatim: " + " | ".join(missing),
                    }
                )
            messages = [
                {"role": "system", "content": instruction},
                {"role": "user", "content": content},
            ]
            text = self.processor.apply_chat_template(
                messages, tokenize=False, add_generation_prompt=True
            )
            inputs = self.processor(text=[text], images=images or None, return_tensors="pt").to(
                self.device
            )
            output = self.model.generate(
                **inputs, do_sample=False, max_new_tokens=budget, use_cache=True
            )
            tail = output[:, inputs.input_ids.shape[1] :]
            expanded = self.processor.batch_decode(tail, skip_special_tokens=True)[0].strip()
            missing = [word for word in required if word not in expanded]
            stop = self.model.generation_config.eos_token_id
            stop = [stop] if isinstance(stop, int) else (stop or [])
            if expanded and not missing and (tail.shape[1] < budget or int(tail[0, -1]) in stop):
                return expanded
        raise RuntimeError(
            "Prompt enhancement did not return a complete instruction preserving the requested text."
        )
