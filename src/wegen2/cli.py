import argparse
import json
from dataclasses import replace
from pathlib import Path

from .config import SamplingConfig
from .enhancement import missing_model_message
from .pipeline import WeGen2Pipeline


def parser():
    cli = argparse.ArgumentParser(description="WeGen2 image generation, editing, and understanding")
    cli.add_argument(
        "--model", required=True, type=Path, help="Local inference checkpoint directory"
    )
    cli.add_argument("--devices", default="auto", help="auto, or a comma-separated device list")
    cli.add_argument("--pe-device", help="Device for prompt enhancement (default: cpu)")
    tasks = cli.add_subparsers(dest="task", required=True)
    for name in ("generate", "ask"):
        task = tasks.add_parser(
            name,
            help="Experimental text decoding" if name == "ask" else "Generate or edit an image",
        )
        task.add_argument("--prompt", required=True)
        task.add_argument("--image", type=Path, action="append", default=[])
        task.add_argument("--output", type=Path, required=name == "generate")
        if name == "generate":
            task.add_argument(
                "--size", type=int, nargs=2, metavar=("WIDTH", "HEIGHT"), default=(1024, 1024)
            )
            task.add_argument("--seed", type=int, default=0)
            task.add_argument("--steps", type=int, default=50)
            task.add_argument("--text-guidance", type=float, default=4.0)
            task.add_argument("--image-guidance", type=float, default=1.0)
        else:
            task.add_argument("--max-new-tokens", type=int, default=512)
    sequence = tasks.add_parser("sequence")
    sequence.add_argument(
        "--request", type=Path, required=True, help="JSON list of image/text turns"
    )
    sequence.add_argument("--output", type=Path, required=True, help="New output directory")
    return cli


def main():
    cli = parser()
    args = cli.parse_args()
    if args.output and args.output.exists():
        cli.error(f"Output already exists: {args.output}")
    if args.task == "sequence":
        turns = json.loads(args.request.read_text())
        if not isinstance(turns, list) or not turns:
            cli.error("The request must be a nonempty JSON list.")
        for turn in turns:
            if not isinstance(turn, dict) or not isinstance(turn.get("prompt"), str):
                cli.error("Every turn needs a text prompt.")
            if turn.get("type", "image") not in {"image", "text"}:
                cli.error("Turn type must be image or text.")
    has_generation = args.task == "generate" or (
        args.task == "sequence" and any(turn.get("type", "image") == "image" for turn in turns)
    )
    pe_folder = args.model / "prompt_enhancer"
    if has_generation and not (pe_folder / "config.json").is_file():
        cli.error(missing_model_message(pe_folder))
    pipeline = WeGen2Pipeline.from_pretrained(
        args.model, devices=args.devices, pe_device=args.pe_device
    )
    if args.task == "generate":
        sampling = SamplingConfig(
            steps=args.steps,
            seed=args.seed,
            text_guidance=args.text_guidance,
            image_guidance=args.image_guidance,
            guidance_rescale="text_channel" if args.image else "global",
        )
        image = pipeline.generate(args.prompt, args.image, tuple(args.size), sampling)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        image.save(args.output)
        print(args.output)
    elif args.task == "ask":
        answer = pipeline.ask(args.prompt, args.image, args.max_new_tokens)
        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(answer + "\n")
        print(answer)
    else:
        session = pipeline.session()
        args.output.mkdir(parents=True)
        records = []
        for index, turn in enumerate(turns):
            images = [args.request.parent / item for item in turn.get("images", [])]
            if turn.get("type", "image") == "text":
                result = session.ask(turn["prompt"], images, turn.get("max_new_tokens", 512))
                filename = f"{index:03d}.txt"
                (args.output / filename).write_text(result + "\n")
            else:
                sampling = SamplingConfig(**turn.get("sampling", {}))
                if images or session.has_images:
                    sampling = replace(
                        sampling,
                        guidance_rescale=turn.get("sampling", {}).get(
                            "guidance_rescale", "text_channel"
                        ),
                    )
                result = session.generate(
                    turn["prompt"], images, tuple(turn.get("size", [1024, 1024])), sampling
                )
                filename = f"{index:03d}.png"
                result.save(args.output / filename)
            record = {"turn": index, "prompt": turn["prompt"], "output": filename}
            if turn.get("type", "image") == "image":
                record["enhanced_prompt"] = session.last_enhanced_prompt
            records.append(record)
            (args.output / "results.json").write_text(
                json.dumps(records, ensure_ascii=False, indent=2) + "\n"
            )
            print(args.output / filename)


if __name__ == "__main__":
    main()
