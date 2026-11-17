from dataclasses import dataclass, field

import torch
from torch import nn

from .config import WeGen2Config
from .layers import (
    DecoderLayer,
    Patchify,
    RMSNorm,
    TimestepEmbedding,
    Unpatchify,
    mix_depth,
    rotary_embeddings,
)


@dataclass
class Context:
    position: int = 0
    cache: list = field(default_factory=list)

    def fork(self):
        return Context(self.position, list(self.cache))


class Backbone(nn.Module):
    def __init__(self, config):
        super().__init__()
        self.config = config
        self.embed_tokens = nn.Embedding(config.vocab_size, config.hidden_size)
        self.layers = nn.ModuleList(
            DecoderLayer(config, i) for i in range(config.num_hidden_layers)
        )
        for suffix in ("", "_gen"):
            setattr(self, "norm" + suffix, RMSNorm(config.hidden_size, config.rms_norm_eps))
            setattr(self, "res_norm" + suffix, RMSNorm(config.hidden_size, config.rms_norm_eps))
            setattr(self, "res_proj" + suffix, nn.Linear(config.hidden_size, 1, bias=False))

    def forward(
        self,
        x,
        positions,
        context,
        *,
        causal=False,
        image_slice=None,
        codes=None,
        update_cache=True,
    ):
        blocks, extras, next_cache = [], (), []
        for index, layer in enumerate(self.layers):
            device = layer.input_layernorm.weight.device
            x = x.to(device)
            blocks = [b.to(device) for b in blocks]
            extras = tuple(t.to(device) for t in extras)
            local_codes = None if codes is None else tuple(t.to(device) for t in codes)
            embeddings = rotary_embeddings(positions.to(device), self.config, x.dtype)
            cached = context.cache[index] if context.cache else None
            x, blocks, extras, cached = layer(
                x, blocks, extras, embeddings, cached, causal, image_slice, local_codes
            )
            next_cache.append(cached)
        device = self.norm.weight.device
        x, blocks = x.to(device), [b.to(device) for b in blocks]
        extras = tuple(t.to(device) for t in extras)
        if image_slice is None:
            output = self.norm(mix_depth(blocks, x, self.res_proj, self.res_norm))
        else:
            output = torch.empty_like(x)
            for selection, suffix in (
                (slice(0, image_slice.start), ""),
                (image_slice, "_gen"),
                (slice(image_slice.stop, None), ""),
            ):
                mixed = mix_depth(
                    [b[selection] for b in blocks],
                    x[selection],
                    getattr(self, "res_proj" + suffix),
                    getattr(self, "res_norm" + suffix),
                    extras if suffix else (),
                )
                output[selection] = getattr(self, "norm" + suffix)(mixed)
        if update_cache:
            context.cache = next_cache
        return output


class LanguageModel(nn.Module):
    def __init__(self, config):
        super().__init__()
        self.model = Backbone(config)
        self.lm_head = nn.Linear(config.hidden_size, config.vocab_size, bias=False)


def image_positions(height, width, anchor, device):
    positions = torch.full((3, height * width + 2), float(anchor), device=device)
    h = torch.arange(height, device=device).float() - (height - 1) / 2
    w = torch.arange(width, device=device).float() - (width - 1) / 2
    hh, ww = torch.meshgrid(h, w, indexing="ij")
    positions[1, 1:-1] += hh.flatten()
    positions[2, 1:-1] += ww.flatten()
    return positions


def pixels_from_patches(patches, height, width, stride):
    return (
        patches.reshape(height, width, stride, stride, 3)
        .permute(4, 0, 2, 1, 3)
        .reshape(1, 3, height * stride, width * stride)
    )


class WeGen2(nn.Module):
    def __init__(self, config: WeGen2Config):
        super().__init__()
        self.config = config
        self.language_model = LanguageModel(config)
        self.semantic_patchify = Patchify(config)
        self.detail_patchify = Patchify(
            config, config.num_hidden_layers * config.image_residual_rank
        )
        self.llm2pixel = Unpatchify(config)
        self.time_embedder = TimestepEmbedding(config)

    @property
    def device(self):
        return self.language_model.model.embed_tokens.weight.device

    @property
    def dtype(self):
        return self.language_model.model.embed_tokens.weight.dtype

    def image_sequence(self, tokens):
        config = self.config
        markers = torch.tensor(
            [config.image_start_token_id, config.image_end_token_id], device=self.device
        )
        boundaries = self.language_model.model.embed_tokens(markers)
        return torch.cat([boundaries[:1], tokens, boundaries[1:]])

    @torch.inference_mode()
    def append_text(self, token_ids, context):
        ids = torch.as_tensor(token_ids, dtype=torch.long, device=self.device)
        positions = torch.arange(
            context.position, context.position + len(ids), device=self.device
        ).expand(3, -1)
        output = self.language_model.model(
            self.language_model.model.embed_tokens(ids), positions, context, causal=True
        )
        context.position += len(ids)
        return output

    @torch.inference_mode()
    def append_image(self, pixels, context):
        pixels = pixels.to(device=self.device, dtype=self.dtype)
        height, width = (v // self.config.stride for v in pixels.shape[-2:])
        sequence = self.image_sequence(self.semantic_patchify(pixels).squeeze(0))
        positions = image_positions(height, width, context.position, self.device)
        self.language_model.model(sequence, positions, context)
        context.position += 1

    @torch.inference_mode()
    def predict_velocity(self, noisy_patches, timestep, height, width, context):
        config = self.config
        pixels = pixels_from_patches(noisy_patches, height, width, config.stride)
        features = self.detail_patchify(pixels.to(self.dtype)).squeeze(0)
        time = self.time_embedder(timestep.expand(len(features)))
        codes = (
            features[:, config.hidden_size :].reshape(
                -1, config.num_hidden_layers, config.image_residual_rank
            ),
            time[:, config.hidden_size :].reshape(
                -1, config.num_hidden_layers, config.time_residual_rank
            ),
        )
        sequence = self.image_sequence(
            features[:, : config.hidden_size] + time[:, : config.hidden_size]
        )
        positions = image_positions(height, width, context.position, self.device)
        result = self.language_model.model(
            sequence,
            positions,
            context,
            image_slice=slice(1, len(sequence) - 1),
            codes=codes,
            update_cache=False,
        )
        clean = self.llm2pixel(result[1:-1].to(self.llm2pixel.fc1.weight.device))
        return (noisy_patches - clean.to(noisy_patches.device)) / timestep.clamp(min=1e-5)
