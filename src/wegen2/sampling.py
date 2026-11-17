import math

import torch


def sampling_schedule(token_count, config, device):
    slope = (config.shift_max_mu - config.shift_base_mu) / (
        config.shift_max_tokens - config.shift_base_tokens
    )
    shift = math.exp(config.shift_base_mu + slope * (token_count - config.shift_base_tokens))
    raw = torch.linspace(1, 0, config.steps, device=device)
    shifted = raw / (raw + (1 - raw) / shift)
    return raw[:-1], shifted[:-1], shifted[:-1] - shifted[1:]


def apply_guidance(conditional, without_text, without_images, config):
    if without_text is None:
        return conditional
    text = without_text + config.text_guidance * (conditional - without_text)

    def rescale(prediction, per_token):
        dimensions = -1 if per_token else None
        norm = torch.norm(conditional, dim=dimensions, keepdim=per_token)
        guided_norm = torch.norm(prediction, dim=dimensions, keepdim=per_token)
        ratio = (norm / (guided_norm + 1e-8)).clamp(config.rescale_min, 1.0)
        return prediction * ratio

    if config.guidance_rescale == "text_channel":
        text = rescale(text, True)
        return (
            text
            if without_images is None
            else (without_images + config.image_guidance * (text - without_images))
        )
    guided = (
        text
        if without_images is None
        else (without_images + config.image_guidance * (text - without_images))
    )
    return rescale(guided, config.guidance_rescale == "channel")
