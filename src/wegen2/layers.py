import math

import torch
from torch import nn
from torch.nn import functional as F


class RMSNorm(nn.Module):
    def __init__(self, size, eps=1e-6):
        super().__init__()
        self.weight = nn.Parameter(torch.ones(size))
        self.eps = eps

    def forward(self, x):
        values = x.float()
        values = values * torch.rsqrt(values.square().mean(-1, keepdim=True) + self.eps)
        return self.weight * values.to(x.dtype)


class SwiGLU(nn.Module):
    def __init__(self, hidden, intermediate):
        super().__init__()
        self.gate_proj = nn.Linear(hidden, intermediate, bias=False)
        self.up_proj = nn.Linear(hidden, intermediate, bias=False)
        self.down_proj = nn.Linear(intermediate, hidden, bias=False)

    def forward(self, x):
        return self.down_proj(F.silu(self.gate_proj(x)) * self.up_proj(x))


class RoutedExperts(nn.Module):
    def __init__(self, config):
        super().__init__()
        count, width, hidden = (
            config.num_experts,
            config.moe_intermediate_size,
            config.hidden_size,
        )
        self.gate_up_proj = nn.Parameter(torch.empty(count, 2 * width, hidden))
        self.down_proj = nn.Parameter(torch.empty(count, hidden, width))
        self.native_grouped_mm = True

    def grouped_linear(self, x, weight, offsets):
        grouped_mm = getattr(F, "grouped_mm", getattr(torch, "_grouped_mm", None))
        aligned = all(
            size * x.element_size() % 16 == 0
            for size in (x.shape[-1], weight.shape[-1], weight.shape[-2])
        )
        supported_device = x.device.type == "mlu" or (
            x.device.type == "cuda" and torch.cuda.get_device_capability(x.device)[0] >= 9
        )
        if (
            self.native_grouped_mm
            and grouped_mm is not None
            and supported_device
            and x.dtype == torch.bfloat16
            and aligned
        ):
            try:
                return grouped_mm(x, weight.transpose(-2, -1), offs=offsets)
            except (NotImplementedError, RuntimeError) as error:
                message = str(error).lower()
                if not isinstance(error, NotImplementedError) and not any(
                    term in message
                    for term in ("not implemented", "not supported", "only supported")
                ):
                    raise
                self.native_grouped_mm = False
        output = x.new_empty(len(x), weight.shape[1])
        start = 0
        for expert, end in enumerate(offsets.tolist()):
            if end > start:
                output[start:end] = F.linear(x[start:end], weight[expert])
            start = end
        return output

    def forward(self, x, indices, weights):
        if len(x) == 0:
            return x
        top_k = indices.shape[1]
        assignment = indices.flatten()
        order = assignment.argsort()
        counts = torch.bincount(assignment, minlength=self.gate_up_proj.shape[0])
        offsets = counts.cumsum(0, dtype=torch.int32)
        gate, up = self.grouped_linear(x[order // top_k], self.gate_up_proj, offsets).chunk(
            2, dim=-1
        )
        values = self.grouped_linear(F.silu(gate) * up, self.down_proj, offsets)
        weighted = values.float() * weights.flatten()[order, None]
        # Restore routing slots before summing in FP32, including on BF16 devices.
        weighted = weighted[order.argsort()].view(len(x), top_k, x.shape[-1])
        return weighted.sum(dim=1).to(x.dtype)


class MixtureOfExperts(nn.Module):
    def __init__(self, config, top_k):
        super().__init__()
        self.top_k = top_k
        self.gate = nn.Linear(config.hidden_size, config.num_experts, bias=False)
        self.experts = RoutedExperts(config)
        self.shared_experts = SwiGLU(config.hidden_size, config.shared_expert_size)

    def forward(self, x):
        scores = F.softmax(F.linear(x.float(), self.gate.weight.float()), dim=-1)
        indices = scores.topk(self.top_k, dim=-1, sorted=False).indices
        weights = scores.gather(1, indices)
        weights = weights / (weights.sum(-1, keepdim=True) + 1e-20)
        return self.experts(x, indices, weights) + self.shared_experts(x)


class ResidualProjection(nn.Module):
    def __init__(self, rank, hidden):
        super().__init__()
        self.w_o = nn.Linear(rank, hidden, bias=False)

    def forward(self, x):
        return self.w_o(x)


def mix_depth(blocks, partial, proj, norm, extras=()):
    sources = list(blocks)
    if partial is not None:
        sources.append(partial)
    sources.extend(x for x in extras if x is not None)
    values = torch.stack(sources)
    logits = proj(norm(values)).squeeze(-1)
    weights = F.softmax(logits, dim=0, dtype=torch.float32).to(values.dtype)
    return (weights.unsqueeze(-1) * values).sum(0).to(values.dtype)


def rotary_embeddings(positions, config, dtype):
    frequency = 1.0 / (
        config.rope_theta
        ** (torch.arange(0, config.head_dim, 2, device=positions.device).float() / config.head_dim)
    )
    phases = positions.float().unsqueeze(-1) * frequency
    interleaved = phases[0].clone()
    for axis in (1, 2):
        selection = slice(axis, config.mrope_section[axis] * 3, 3)
        interleaved[..., selection] = phases[axis, ..., selection]
    angles = torch.cat([interleaved, interleaved], dim=-1)
    return angles.cos().to(dtype), angles.sin().to(dtype)


def apply_rotary(x, embeddings):
    cos, sin = (v.unsqueeze(1) for v in embeddings)
    left, right = x.chunk(2, dim=-1)
    return x * cos + torch.cat([-right, left], dim=-1) * sin


class JointAttention(nn.Module):
    def __init__(self, config):
        super().__init__()
        self.config = config
        for suffix in ("", "_gen"):
            for name, heads in (
                ("q", config.num_attention_heads),
                ("k", config.num_key_value_heads),
                ("v", config.num_key_value_heads),
            ):
                setattr(
                    self,
                    f"{name}_proj{suffix}",
                    nn.Linear(config.hidden_size, heads * config.head_dim, bias=False),
                )
            setattr(
                self,
                f"o_proj{suffix}",
                nn.Linear(
                    config.num_attention_heads * config.head_dim, config.hidden_size, bias=False
                ),
            )
            for name in ("q", "k"):
                setattr(self, f"{name}_norm{suffix}", RMSNorm(config.head_dim, config.rms_norm_eps))

    def forward(self, x, embeddings, cache, causal, image_slice):
        c = self.config
        q = x.new_empty(len(x), c.num_attention_heads, c.head_dim)
        k = x.new_empty(len(x), c.num_key_value_heads, c.head_dim)
        v = torch.empty_like(k)
        branches = (
            [(slice(None), "")]
            if image_slice is None
            else [
                (slice(0, image_slice.start), ""),
                (image_slice, "_gen"),
                (slice(image_slice.stop, None), ""),
            ]
        )
        for selection, suffix in branches:
            part = x[selection]
            q[selection] = getattr(self, f"q_norm{suffix}")(
                getattr(self, f"q_proj{suffix}")(part).view(-1, c.num_attention_heads, c.head_dim)
            )
            k[selection] = getattr(self, f"k_norm{suffix}")(
                getattr(self, f"k_proj{suffix}")(part).view(-1, c.num_key_value_heads, c.head_dim)
            )
            v[selection] = getattr(self, f"v_proj{suffix}")(part).view(
                -1, c.num_key_value_heads, c.head_dim
            )
        q, k = apply_rotary(q, embeddings), apply_rotary(k, embeddings)
        past = 0 if cache is None else len(cache[0])
        if cache is not None:
            k, v = torch.cat([cache[0], k]), torch.cat([cache[1], v])
        next_cache = (k, v)
        repeats = c.num_attention_heads // c.num_key_value_heads
        k = k.repeat_interleave(repeats, dim=1)
        v = v.repeat_interleave(repeats, dim=1)
        mask = None
        if causal and past and len(q) > 1:
            rows = torch.arange(len(q), device=x.device)[:, None] + past
            mask = torch.arange(len(k), device=x.device)[None, :] <= rows
        output = (
            F.scaled_dot_product_attention(
                q.transpose(0, 1).unsqueeze(0),
                k.transpose(0, 1).unsqueeze(0),
                v.transpose(0, 1).unsqueeze(0),
                attn_mask=mask,
                is_causal=causal and not past,
                dropout_p=0.0,
            )
            .squeeze(0)
            .transpose(0, 1)
            .reshape(len(x), -1)
        )
        result = torch.empty_like(x)
        for selection, suffix in branches:
            result[selection] = getattr(self, f"o_proj{suffix}")(output[selection])
        return result, next_cache


class DecoderLayer(nn.Module):
    def __init__(self, config, index):
        super().__init__()
        self.index = index
        group_size = config.num_hidden_layers // config.attn_res_groups
        self.boundary = (
            index > 0 and index % group_size == 0 and index // group_size < config.attn_res_groups
        )
        hidden = config.hidden_size
        self.self_attn = JointAttention(config)
        self.mlp_und = MixtureOfExperts(config, config.understanding_top_k)
        self.mlp_gen = MixtureOfExperts(config, config.generation_top_k)
        self.gen_input_residual = ResidualProjection(config.image_residual_rank, hidden)
        self.timestep_embed_residual = ResidualProjection(config.time_residual_rank, hidden)
        for suffix in ("", "_gen"):
            for name in (
                "input_layernorm",
                "post_attention_layernorm",
                "attn_res_norm",
                "mlp_res_norm",
            ):
                setattr(self, name + suffix, RMSNorm(hidden, config.rms_norm_eps))
            for name in ("attn_res_proj", "mlp_res_proj"):
                setattr(self, name + suffix, nn.Linear(hidden, 1, bias=False))

    def mix(self, blocks, partial, extras, image_slice, operation):
        if image_slice is None:
            return mix_depth(
                blocks,
                partial,
                getattr(self, operation + "_proj"),
                getattr(self, operation + "_norm"),
            )
        output = torch.empty_like(blocks[0])
        for selection, suffix in (
            (slice(0, image_slice.start), ""),
            (image_slice, "_gen"),
            (slice(image_slice.stop, None), ""),
        ):
            output[selection] = mix_depth(
                [b[selection] for b in blocks],
                None if partial is None else partial[selection],
                getattr(self, operation + "_proj" + suffix),
                getattr(self, operation + "_norm" + suffix),
                extras if suffix else (),
            )
        return output

    def forward(self, x, blocks, extras, embeddings, cache, causal, image_slice, codes):
        partial = x
        if not blocks:
            blocks = [x]
            partial = None
        elif self.boundary:
            blocks = [*blocks, x]
            partial = None
        mixed = self.mix(blocks, partial, extras, image_slice, "attn_res")
        normed = self.input_layernorm(mixed)
        if image_slice is not None:
            normed[image_slice] = self.input_layernorm_gen(mixed[image_slice])
        attention, cache = self.self_attn(normed, embeddings, cache, causal, image_slice)
        partial = attention if partial is None else partial + attention
        extras = (
            ()
            if codes is None
            else (
                self.gen_input_residual(codes[0][:, self.index]),
                self.timestep_embed_residual(codes[1][:, self.index]),
            )
        )
        mixed = self.mix(blocks, partial, extras, image_slice, "mlp_res")
        if image_slice is None:
            x = partial + self.mlp_und(self.post_attention_layernorm(mixed))
        else:
            x = partial.clone()
            for selection in (slice(0, image_slice.start), slice(image_slice.stop, None)):
                x[selection] += self.mlp_und(self.post_attention_layernorm(mixed[selection]))
            x[image_slice] += self.mlp_gen(self.post_attention_layernorm_gen(mixed[image_slice]))
        return x, blocks, extras, cache


class Patchify(nn.Module):
    def __init__(self, config, extra=0):
        super().__init__()
        h, p, m = config.hidden_size, config.patch_size, config.merge_size
        self.patch_conv = nn.Conv2d(3, h, p, stride=p)
        self.merge_conv = nn.Conv2d(h, h + extra, m, stride=m) if m > 1 or extra else nn.Identity()

    def forward(self, pixels):
        x = self.merge_conv(F.gelu(self.patch_conv(pixels)))
        return x.flatten(2).transpose(1, 2)


class Unpatchify(nn.Module):
    def __init__(self, config):
        super().__init__()
        self.fc1 = nn.Linear(config.hidden_size, config.unpatchify_hidden_size)
        self.fc2 = nn.Linear(config.unpatchify_hidden_size, 3 * config.stride**2)

    def forward(self, x):
        return self.fc2(F.gelu(self.fc1(x)))


class TimestepEmbedding(nn.Module):
    def __init__(self, config):
        super().__init__()
        self.frequency_size = config.time_embedding_size
        self.mlp = nn.Sequential(
            nn.Linear(self.frequency_size, config.hidden_size),
            nn.SiLU(),
            nn.Linear(
                config.hidden_size,
                config.hidden_size + config.num_hidden_layers * config.time_residual_rank,
            ),
        )

    def forward(self, timestep):
        half = self.frequency_size // 2
        frequency = torch.exp(
            -math.log(10000)
            * torch.arange(half, dtype=torch.float32, device=timestep.device)
            / half
        )
        phases = timestep.float()[:, None] * frequency
        embedding = torch.cat([phases.cos(), phases.sin()], dim=-1)
        if self.frequency_size % 2:
            embedding = F.pad(embedding, (0, 1))
        return self.mlp(embedding.to(self.mlp[0].weight.dtype))
