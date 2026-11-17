import json
from dataclasses import asdict, dataclass
from pathlib import Path


@dataclass(frozen=True)
class WeGen2Config:
    hidden_size: int = 2048
    num_hidden_layers: int = 48
    num_attention_heads: int = 32
    num_key_value_heads: int = 4
    head_dim: int = 128
    vocab_size: int = 151936
    num_experts: int = 128
    moe_intermediate_size: int = 768
    shared_expert_size: int = 1536
    understanding_top_k: int = 8
    generation_top_k: int = 24
    attn_res_groups: int = 8
    image_residual_rank: int = 64
    time_residual_rank: int = 64
    rms_norm_eps: float = 1e-6
    rope_theta: float = 5000000.0
    mrope_section: tuple[int, int, int] = (24, 20, 20)
    patch_size: int = 16
    merge_size: int = 2
    unpatchify_hidden_size: int = 4096
    time_embedding_size: int = 256
    bos_token_id: int = 151644
    eos_token_id: int = 151645
    image_start_token_id: int = 151652
    image_end_token_id: int = 151653

    def __post_init__(self):
        positive = (
            self.hidden_size,
            self.num_hidden_layers,
            self.num_attention_heads,
            self.num_key_value_heads,
            self.head_dim,
            self.num_experts,
            self.moe_intermediate_size,
            self.shared_expert_size,
            self.patch_size,
            self.merge_size,
            self.image_residual_rank,
            self.time_residual_rank,
        )
        if any(value <= 0 for value in positive):
            raise ValueError("Model dimensions must be positive.")
        if self.num_attention_heads % self.num_key_value_heads:
            raise ValueError("Attention heads must be divisible by key/value heads.")
        if self.head_dim % 2 or sum(self.mrope_section) != self.head_dim // 2:
            raise ValueError("MRoPE sections must sum to half the head dimension.")
        if not 1 <= self.attn_res_groups <= self.num_hidden_layers:
            raise ValueError("Invalid number of AttnRes groups.")
        if not all(
            1 <= k <= self.num_experts for k in (self.understanding_top_k, self.generation_top_k)
        ):
            raise ValueError("Expert top-k must be between one and the expert count.")

    @property
    def stride(self):
        return self.patch_size * self.merge_size

    @classmethod
    def from_json(cls, path):
        values = json.loads(Path(path).read_text())
        if "mrope_section" in values:
            values["mrope_section"] = tuple(values["mrope_section"])
        return cls(**values)

    def save(self, path):
        Path(path).write_text(json.dumps(asdict(self), indent=2) + "\n")


@dataclass(frozen=True)
class SamplingConfig:
    steps: int = 50
    text_guidance: float = 4.0
    image_guidance: float = 1.0
    guidance_interval: tuple[float, float] = (0.0, 1.0)
    guidance_rescale: str = "global"
    rescale_min: float = 0.0
    seed: int = 0
    shift_base_tokens: int = 64
    shift_max_tokens: int = 1024
    shift_base_mu: float = 0.5
    shift_max_mu: float = 1.15

    def __post_init__(self):
        import math

        if self.steps < 2:
            raise ValueError("steps counts schedule points and must be at least two.")
        if not all(math.isfinite(x) and x >= 1 for x in (self.text_guidance, self.image_guidance)):
            raise ValueError("Guidance scales must be finite and at least one.")
        if self.image_guidance > 1 and self.text_guidance <= 1:
            raise ValueError("Image guidance requires text guidance greater than one.")
        low, high = self.guidance_interval
        if not 0 <= low < high <= 1:
            raise ValueError("Invalid guidance interval.")
        if self.guidance_rescale not in {"global", "channel", "text_channel"}:
            raise ValueError("Unknown guidance rescaling mode.")
        if not 0 <= self.rescale_min <= 1:
            raise ValueError("rescale_min must be between zero and one.")
        if not 0 < self.shift_base_tokens < self.shift_max_tokens:
            raise ValueError("Invalid timestep shift endpoints.")
