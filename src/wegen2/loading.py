import json
from pathlib import Path

import torch
from safetensors import safe_open

from .config import WeGen2Config
from .model import WeGen2


def resolve_devices(specification):
    if specification == "auto":
        if not torch.cuda.is_available():
            raise RuntimeError(
                "No CUDA GPU is available. Set devices explicitly for another backend."
            )
        return [torch.device(f"cuda:{i}") for i in range(torch.cuda.device_count())]
    names = specification.split(",") if isinstance(specification, str) else list(specification)
    if any(str(name).startswith("mlu") for name in names):
        import torch_mlu  # noqa: F401
    devices = [torch.device(name) for name in names]
    if not devices or len(set(devices)) != len(devices):
        raise ValueError("Provide a nonempty list of distinct devices.")
    if len({d.type for d in devices}) != 1:
        raise ValueError("All devices must use the same backend.")
    return devices


def weight_device(name, config, devices):
    prefix = "language_model.model.layers."
    if name.startswith(prefix):
        layer = int(name[len(prefix) :].split(".", 1)[0])
        return devices[min(layer * len(devices) // config.num_hidden_layers, len(devices) - 1)]
    return devices[0]


def checkpoint_files(folder):
    index = folder / "model.safetensors.index.json"
    if index.exists():
        mapping = json.loads(index.read_text())["weight_map"]
    elif (folder / "model.safetensors").exists():
        with safe_open(folder / "model.safetensors", framework="pt", device="cpu") as file:
            mapping = dict.fromkeys(file.keys(), "model.safetensors")
    else:
        raise FileNotFoundError("Expected model.safetensors or model.safetensors.index.json.")
    for filename in set(mapping.values()):
        if Path(filename).name != filename or not filename.endswith(".safetensors"):
            raise ValueError("Checkpoint shards must be safetensors files in the model directory.")
        if not (folder / filename).is_file():
            raise FileNotFoundError(folder / filename)
    return mapping


def load_model(folder, devices="auto", dtype=torch.bfloat16):
    folder = Path(folder).expanduser().resolve()
    config = WeGen2Config.from_json(folder / "config.json")
    devices = resolve_devices(devices)
    if len(devices) > config.num_hidden_layers:
        raise ValueError("There cannot be more devices than decoder layers.")
    with torch.device("meta"):
        model = WeGen2(config)
    expected = model.state_dict()
    mapping = checkpoint_files(folder)
    missing, extra = set(expected) - set(mapping), set(mapping) - set(expected)
    if missing or extra:
        raise ValueError(
            f"Checkpoint keys do not match the model: missing={sorted(missing)}, "
            f"unexpected={sorted(extra)}"
        )
    budgets = dict.fromkeys(devices, 0)
    for name, tensor in expected.items():
        budgets[weight_device(name, config, devices)] += (
            tensor.numel() * torch.empty((), dtype=dtype).element_size()
        )
    for device, size in budgets.items():
        if device.type == "cuda":
            with torch.cuda.device(device):
                if dtype == torch.bfloat16 and not torch.cuda.is_bf16_supported():
                    raise RuntimeError(f"{device} does not support BF16 inference.")
            free, _ = torch.cuda.mem_get_info(device)
            if free < size + 4 * 1024**3:
                raise RuntimeError(
                    f"{device} needs {size / 1024**3:.1f} GiB for weights "
                    "plus working memory; select more GPUs or free memory."
                )
    seen = set()
    for filename in sorted(set(mapping.values())):
        with safe_open(folder / filename, framework="pt", device="cpu") as file:
            for name in file.keys():
                if name not in expected or mapping[name] != filename or name in seen:
                    raise ValueError(f"Unexpected or duplicate tensor in {filename}: {name}")
                if tuple(file.get_slice(name).get_shape()) != tuple(expected[name].shape):
                    raise ValueError(f"Checkpoint shape mismatch: {name}")
                tensor = file.get_tensor(name).to(
                    device=weight_device(name, config, devices), dtype=dtype
                )
                module_name, parameter_name = name.rsplit(".", 1)
                setattr(
                    model.get_submodule(module_name),
                    parameter_name,
                    torch.nn.Parameter(tensor, requires_grad=False),
                )
                seen.add(name)
    if seen != set(expected):
        raise ValueError(
            f"Checkpoint index refers to missing tensors: {sorted(set(expected) - seen)}"
        )
    return model.eval()
