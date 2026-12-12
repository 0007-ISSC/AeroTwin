"""Day 1 environment check: verify Python, PyTorch, CUDA GPU, and core packages."""

import os
import sys

# Tell DeepXDE to use PyTorch instead of TensorFlow before importing it.
os.environ.setdefault("DDE_BACKEND", "pytorch")

import numpy as np
import torch


def main() -> None:
    """Print environment versions and run a tiny GPU tensor sanity check."""
    print(f"Python:  {sys.version.split()[0]}")
    print(f"NumPy:   {np.__version__}")
    print(f"PyTorch: {torch.__version__}")
    print(f"CUDA available: {torch.cuda.is_available()}")

    if torch.cuda.is_available():
        device = torch.device("cuda")
        gpu_name = torch.cuda.get_device_name(0)
        vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
        print(f"GPU:     {gpu_name} ({vram_gb:.2f} GB VRAM)")
    else:
        device = torch.device("cpu")
        print("GPU:     None detected (running on CPU)")

    # Quick tensor operation on the chosen device to confirm it executes cleanly.
    x = torch.tensor([1.0, 2.0, 3.0], device=device)
    y = (x ** 2).sum()
    print(f"Sanity check on {device}: sum(x^2) = {y.item():.1f}")


if __name__ == "__main__":
    main()
