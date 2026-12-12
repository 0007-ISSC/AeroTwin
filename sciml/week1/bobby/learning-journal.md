# AeroTwin Learning Journal — Bobby Raj

## Day 1 — Environment Setup, CUDA Check, and Git Workflow (12 Dec 2026)

Today I set up my local AeroTwin development workspace and connected it to our team's GitHub repository (`0007-ISSC/AeroTwin`) on my personal branch `intern-bobby`. Because PyTorch and DeepXDE work most reliably on Python 3.11 (while my system default was Python 3.14), I created an isolated Conda environment named `aerotwin` with Python 3.11.18, CUDA-enabled PyTorch `2.11.0+cu128`, NumPy, SciPy, Matplotlib, DeepXDE, Trimesh, SymPy, and Jupyter. Running `env_check.py` confirmed that PyTorch detects my `NVIDIA GeForce RTX 2050` (4.00 GB VRAM) and executes tensor operations on the GPU (`cuda`). Next, I will push this first commit to `intern-bobby`, connect the branch in the Infotact dashboard, and move into Day 2 (NumPy arrays, broadcasting, and Matplotlib plotting).
