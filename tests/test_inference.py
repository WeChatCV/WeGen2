import json
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

import torch
from PIL import Image
from safetensors.torch import save_file

from wegen2 import SamplingConfig, WeGen2Config, WeGen2Pipeline
from wegen2.layers import RoutedExperts
from wegen2.loading import load_model
from wegen2.model import WeGen2
from wegen2.processing import reference_size


def small_config():
    return WeGen2Config(
        hidden_size=16,
        num_hidden_layers=2,
        num_attention_heads=4,
        num_key_value_heads=2,
        head_dim=8,
        vocab_size=64,
        num_experts=4,
        moe_intermediate_size=12,
        shared_expert_size=24,
        understanding_top_k=2,
        generation_top_k=3,
        attn_res_groups=2,
        image_residual_rank=4,
        time_residual_rank=4,
        mrope_section=(2, 1, 1),
        patch_size=2,
        merge_size=2,
        unpatchify_hidden_size=24,
        time_embedding_size=8,
        bos_token_id=1,
        eos_token_id=2,
        image_start_token_id=3,
        image_end_token_id=4,
    )


class TokenizerFixture:
    def convert_tokens_to_ids(self, token):
        return {"<|im_start|>": 1, "<|im_end|>": 2, "<|vision_start|>": 3, "<|vision_end|>": 4}[
            token
        ]

    def encode(self, text):
        return [5 + ord(character) % 59 for character in text]

    def decode(self, tokens, **kwargs):
        return " ".join(map(str, tokens))


class RecordingEnhancer:
    def __init__(self):
        self.requests = []

    def rewrite(self, prompt, images, previous=None, history=(), earlier=()):
        self.requests.append((prompt, list(images), previous, list(history), list(earlier)))
        return "Expanded: " + prompt


class InferenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        torch.set_num_threads(2)
        torch.manual_seed(17)
        cls.model = WeGen2(small_config()).eval()
        for parameter in cls.model.parameters():
            torch.nn.init.uniform_(parameter, -0.15, 0.15)
        cls.enhancer = RecordingEnhancer()
        cls.pipeline = WeGen2Pipeline(
            cls.model, TokenizerFixture(), enhancer=cls.enhancer, reference_pixel_budget=256
        )

    def test_strict_checkpoint_roundtrip(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            self.model.config.save(folder / "config.json")
            save_file(self.model.state_dict(), folder / "model.safetensors")
            loaded = load_model(folder, devices="cpu", dtype=torch.float32)
            for key, tensor in self.model.state_dict().items():
                torch.testing.assert_close(tensor, loaded.state_dict()[key], rtol=0, atol=0)
            state = dict(self.model.state_dict())
            state.pop("time_embedder.mlp.0.bias")
            save_file(state, folder / "model.safetensors")
            with self.assertRaisesRegex(ValueError, "missing="):
                load_model(folder, devices="cpu", dtype=torch.float32)

    def test_bfloat16_experts_accumulate_before_rounding(self):
        experts = RoutedExperts(small_config()).to(dtype=torch.bfloat16)
        with torch.inference_mode():
            experts.gate_up_proj.zero_()
            experts.gate_up_proj[:, :, 0] = 1
            experts.down_proj.zero_()
            experts.down_proj[:, 0, 0] = torch.tensor([16, 0.01, -16, 0.01])
            x = torch.zeros(1, 16, dtype=torch.bfloat16)
            x[0, 0] = 1
            weights = torch.full((1, 4), 0.25)
            parts = []
            for index in range(4):
                gate, up = torch.nn.functional.linear(x, experts.gate_up_proj[index]).chunk(2, -1)
                result = torch.nn.functional.linear(
                    torch.nn.functional.silu(gate) * up, experts.down_proj[index]
                )
                parts.append(result.float() * 0.25)
            expected = torch.stack(parts).sum(0).to(torch.bfloat16)
            actual = experts(x, torch.tensor([[0, 1, 2, 3]]), weights)
            torch.testing.assert_close(actual, expected, rtol=0, atol=0)
            rounded = torch.zeros_like(x)
            for part in parts:
                rounded += part.to(torch.bfloat16)
            self.assertNotEqual(float(rounded[0, 0]), float(expected[0, 0]))

    def test_generation_is_repeatable_and_preserves_global_rng(self):
        sampling = SamplingConfig(steps=3, seed=42)
        before = torch.random.get_rng_state()
        first = self.pipeline.generate("test", size=(16, 12), sampling=sampling, progress=False)
        second = self.pipeline.generate("test", size=(16, 12), sampling=sampling, progress=False)
        self.assertEqual(first.size, (16, 12))
        self.assertEqual(first.tobytes(), second.tobytes())
        torch.testing.assert_close(before, torch.random.get_rng_state(), rtol=0, atol=0)

    def test_multiple_references_and_session(self):
        session = self.pipeline.session()
        images = [Image.new("RGB", (24, 16), color) for color in ("red", "blue")]
        sampling = SamplingConfig(
            steps=3, text_guidance=2, image_guidance=1.5, guidance_rescale="text_channel"
        )
        result = session.generate("combine", images, (16, 16), sampling, progress=False)
        self.assertEqual(result.size, (16, 16))
        self.assertTrue(session.has_images)
        initial_position = session.context.position
        result = session.generate("snow", size=(16, 16), sampling=sampling, progress=False)
        self.assertGreater(session.context.position, initial_position)
        self.assertIsInstance(session.ask("describe", max_new_tokens=3), str)
        saved_position = session.context.position
        saved_keys = [k.clone() for k, _ in session.context.cache]
        with self.assertRaises(ValueError):
            session.generate("invalid", size=(13, 13), sampling=sampling, progress=False)
        self.assertEqual(session.context.position, saved_position)
        for expected, actual in zip(saved_keys, session.context.cache):
            torch.testing.assert_close(expected, actual[0], rtol=0, atol=0)
        session.reset()
        self.assertEqual(session.context.position, 0)
        self.assertFalse(session.context.cache)

    def test_enhancement_for_generation_edits_and_conversation(self):
        from unittest.mock import patch

        self.enhancer.requests.clear()
        pipeline = self.pipeline
        session = pipeline.session()
        sampling = SamplingConfig(steps=2)
        refs = [Image.new("RGB", (12, 12), color) for color in ("red", "blue")]
        with patch.object(pipeline, "_text", wraps=pipeline._text) as append:
            first = session.generate("create", size=(16, 16), sampling=sampling, progress=False)
            self.assertEqual(append.call_args_list[0].args[0], "Expanded: create")
        session.generate("combine", refs, (16, 16), sampling, progress=False)
        prompt, images, prev, history, _ = self.enhancer.requests[-1]
        self.assertEqual(prompt, "combine")
        self.assertEqual([im.getpixel((0, 0)) for im in images], [(255, 0, 0), (0, 0, 255)])
        self.assertEqual(prev.tobytes(), first.tobytes())
        self.assertIn("Image request: create", history)
        session.ask("describe", max_new_tokens=2)
        self.assertEqual(len(self.enhancer.requests), 2)
        session.generate("revise", size=(16, 16), sampling=sampling, progress=False)
        self.assertEqual(len(self.enhancer.requests[-1][-1]), 2)
        self.assertEqual(session.last_enhanced_prompt, "Expanded: revise")
        session.reset()
        session.generate("new", size=(16, 16), sampling=sampling, progress=False)
        self.assertEqual(self.enhancer.requests[-1], ("new", [], None, [], []))

    def test_failed_enhancement_never_uses_the_raw_prompt(self):
        from unittest.mock import patch

        session = self.pipeline.session()
        with patch.object(self.enhancer, "rewrite", side_effect=RuntimeError("PE unavailable")):
            with patch.object(self.pipeline, "_generate") as sample:
                with self.assertRaisesRegex(RuntimeError, "PE unavailable"):
                    session.generate("make a poster")
                sample.assert_not_called()
        self.assertIsNone(session.last_enhanced_prompt)
        self.assertFalse(session.has_images)

    def test_incompatible_enhancer_is_rejected_before_loading_weights(self):
        from wegen2.enhancement import PromptEnhancer

        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "config.json"
            path.write_text("{}")
            with self.assertRaisesRegex(ValueError, "Qwen3-VL-30B-A3B-Instruct"):
                PromptEnhancer(temp, "cpu").rewrite("A red umbrella.", [])

    def test_missing_inscription_retries_with_the_original_text(self):
        from unittest.mock import MagicMock

        from wegen2.enhancement import SCENE_INSTRUCTION, SYSTEM, PromptEnhancer, quoted_text

        prompt = """Change 'CLOSED' to “OPEN” on the café's door."""
        self.assertEqual(quoted_text(prompt), ["CLOSED", "OPEN"])
        pe = PromptEnhancer(".", "cpu")
        pe.model, pe.processor = MagicMock(), MagicMock()
        pe.model.generation_config.eos_token_id = 2
        pe.model.generate.return_value = torch.tensor([[1, 5, 2]])
        batch = MagicMock()
        batch.input_ids = torch.tensor([[1]])
        pe.processor.return_value.to.return_value = batch
        pe.processor.batch_decode.side_effect = [["Draw a sign."], ["Change CLOSED to OPEN."]]
        self.assertEqual(pe.rewrite(prompt, []), "Change CLOSED to OPEN.")
        self.assertEqual(pe.model.generate.call_count, 2)
        instructions = pe.processor.apply_chat_template.call_args.args[0][0]["content"]
        self.assertEqual(instructions, SYSTEM)
        retried = pe.processor.apply_chat_template.call_args.args[0][-1]["content"][-1]["text"]
        self.assertIn("CLOSED", retried)
        self.assertIn("OPEN", retried)
        pe.processor.batch_decode.side_effect = [
            ['A rainy street with the caption "Midnight".'],
            ["A rainy street at night."],
        ]
        pe.rewrite("A rainy street.", [])
        messages = pe.processor.apply_chat_template.call_args.args[0]
        self.assertEqual(messages[0]["content"], SCENE_INSTRUCTION)
        self.assertEqual(messages[1]["content"], [{"type": "text", "text": "A rainy street."}])

    def test_shard_path_and_shapes_are_checked(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            self.model.config.save(folder / "config.json")
            (folder / "model.safetensors.index.json").write_text(
                json.dumps(
                    {"weight_map": {"language_model.lm_head.weight": "../model.safetensors"}}
                )
            )
            with self.assertRaisesRegex(ValueError, "model directory"):
                load_model(folder, devices="cpu")

    def test_invalid_configuration(self):
        with self.assertRaises(ValueError):
            replace(small_config(), generation_top_k=5)
        with self.assertRaises(ValueError):
            SamplingConfig(steps=1)
        with self.assertRaises(ValueError):
            SamplingConfig(text_guidance=1, image_guidance=2)

    def test_reference_geometry(self):
        self.assertEqual(reference_size((768, 1280)), (768, 1280))
        for size in ((3000, 2000), (120, 80), (1536, 1024), (300, 1600)):
            width, height = reference_size(size)
            self.assertEqual(width % 32, 0)
            self.assertEqual(height % 32, 0)
            self.assertLessEqual(width * height, 1048576)
            self.assertLessEqual(max(width, height), 2048)


if __name__ == "__main__":
    unittest.main()
