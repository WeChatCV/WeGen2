from dataclasses import replace
from pathlib import Path

import torch
from tqdm.auto import tqdm

from .config import SamplingConfig
from .enhancement import PromptEnhancer, preview_image
from .loading import load_model
from .model import Context, pixels_from_patches
from .processing import image_tensor, tensor_image
from .sampling import apply_guidance, sampling_schedule
from .tokenization import Tokenizer


class WeGen2Pipeline:
    def __init__(self, model, tokenizer, reference_pixel_budget=1048576, *, enhancer=None):
        self.enhancer = enhancer
        self.model = model.eval()
        self.tokenizer = tokenizer
        self.reference_pixel_budget = reference_pixel_budget
        for name, expected in (
            ("<|im_start|>", model.config.bos_token_id),
            ("<|im_end|>", model.config.eos_token_id),
            ("<|vision_start|>", model.config.image_start_token_id),
            ("<|vision_end|>", model.config.image_end_token_id),
        ):
            if tokenizer.convert_tokens_to_ids(name) != expected:
                raise ValueError(f"Tokenizer does not match the checkpoint: {name}")

    @classmethod
    def from_pretrained(
        cls,
        folder,
        devices="auto",
        dtype=torch.bfloat16,
        *,
        pe_device=None,
        **kwargs,
    ):
        folder = Path(folder).expanduser().resolve()
        tokenizer = Tokenizer(folder)
        model = load_model(folder, devices, dtype)
        enhancer = PromptEnhancer(
            folder / "prompt_enhancer",
            pe_device if pe_device is not None else "cpu",
        )
        return cls(model, tokenizer, enhancer=enhancer, **kwargs)

    def session(self):
        return Session(self)

    def generate(self, prompt, images=None, size=(1024, 1024), sampling=None, progress=True):
        return self.session().generate(prompt, images, size, sampling, progress, remember=False)

    def ask(self, prompt, images=None, max_new_tokens=512):
        return self.session().ask(prompt, images, max_new_tokens)

    def _text(self, text, context):
        if not isinstance(text, str) or not text.strip():
            raise ValueError("A nonempty text prompt is required.")
        c = self.model.config
        ids = [c.bos_token_id, *self.tokenizer.encode(text), c.eos_token_id]
        self.model.append_text(ids, context)

    def _image(self, image, context):
        pixels = image_tensor(image, self.model.config.stride, self.reference_pixel_budget)
        self.model.append_image(pixels, context)

    @torch.inference_mode()
    def _generate(self, context, without_text, without_images, size, sampling, progress):
        width, height = size
        stride = self.model.config.stride
        if any(not isinstance(v, int) or v < stride or v % stride for v in size):
            raise ValueError(f"Image width and height must be positive multiples of {stride}.")
        h, w = height // stride, width // stride
        generator = torch.Generator(device="cpu").manual_seed(sampling.seed)
        noise = torch.randn(h * w, 3 * stride**2, generator=generator).to(self.model.device)
        raw, times, deltas = sampling_schedule(h * w, sampling, self.model.device)
        low, high = sampling.guidance_interval
        for index in tqdm(range(len(times)), disable=not progress, desc="Generating"):
            time = times[index]
            conditional = self.model.predict_velocity(noise, time, h, w, context)
            text, image = None, None
            if low < float(raw[index]) <= high:
                if sampling.text_guidance > 1:
                    text = self.model.predict_velocity(noise, time, h, w, without_text)
                if sampling.image_guidance > 1:
                    image = self.model.predict_velocity(noise, time, h, w, without_images)
            velocity = apply_guidance(conditional, text, image, sampling)
            noise = noise - velocity * deltas[index]
        if not bool(torch.isfinite(noise).all()):
            raise FloatingPointError("Image generation produced nonfinite pixels.")
        return tensor_image(pixels_from_patches(noise, h, w, stride))


class Session:
    def __init__(self, pipeline):
        self.pipeline = pipeline
        self.reset()

    def reset(self):
        self.context, self.text_context = Context(), Context()
        self.has_images = False
        self.last_enhanced_prompt = None
        self._last_image = None
        self._references = []
        self._history = []

    def _remember_request(self, record, references):
        self._history = (self._history + [record[:2048]])[-4:]
        if references:
            self._references = references

    def _prepare(self, prompt, images):
        context, text_context = self.context.fork(), self.text_context.fork()
        images = [] if images is None else images if isinstance(images, (list, tuple)) else [images]
        for image in images:
            self.pipeline._image(image, context)
        without_text = context.fork()
        self.pipeline._text(prompt, context)
        self.pipeline._text(prompt, text_context)
        return context, without_text, text_context, self.has_images or bool(images)

    def generate(
        self, prompt, images=None, size=(1024, 1024), sampling=None, progress=True, remember=True
    ):
        images = (
            []
            if images is None
            else list(images)
            if isinstance(images, (list, tuple))
            else [images]
        )
        if self.pipeline.enhancer is None:
            raise RuntimeError("Load the inference bundle with WeGen2Pipeline.from_pretrained().")
        references = [preview_image(image) for image in images]
        expanded = self.pipeline.enhancer.rewrite(
            prompt,
            references,
            previous=self._last_image,
            history=self._history,
            earlier=self._references if not references else (),
        )
        context, without_text, text_context, has_images = self._prepare(expanded, images)
        if sampling is None:
            sampling = SamplingConfig(guidance_rescale="text_channel" if has_images else "global")
        if not has_images and sampling.image_guidance > 1:
            sampling = replace(sampling, image_guidance=1.0)
        result = self.pipeline._generate(
            context, without_text, text_context, size, sampling, progress
        )
        if remember:
            self.pipeline._image(result, context)
            self.context, self.text_context, self.has_images = context, text_context, True
            self._last_image = preview_image(result)
            self._remember_request("Image request: " + prompt, references)
        self.last_enhanced_prompt = expanded
        return result

    @torch.inference_mode()
    def ask(self, prompt, images=None, max_new_tokens=512):
        if not isinstance(max_new_tokens, int) or max_new_tokens < 1:
            raise ValueError("max_new_tokens must be a positive integer.")
        context, _, text_context, has_images = self._prepare(prompt, images)
        model = self.pipeline.model
        token = model.config.bos_token_id
        tokens = []
        for _ in range(max_new_tokens):
            hidden = model.append_text([token], context)
            logits = model.language_model.lm_head(
                hidden.to(model.language_model.lm_head.weight.device)
            )
            token = int(logits[-1].argmax())
            if token == model.config.eos_token_id:
                break
            tokens.append(token)
        if token != model.config.eos_token_id:
            model.append_text([token], context)
        model.append_text([model.config.eos_token_id], context)
        answer = self.pipeline.tokenizer.decode(tokens, skip_special_tokens=True)
        if answer.strip():
            self.pipeline._text(answer, text_context)
        sources = (
            [] if images is None else images if isinstance(images, (list, tuple)) else [images]
        )
        references = [preview_image(image) for image in sources]
        self.context, self.text_context, self.has_images = context, text_context, has_images
        self._remember_request("Question: " + prompt + "\nAnswer: " + answer, references)
        return answer
