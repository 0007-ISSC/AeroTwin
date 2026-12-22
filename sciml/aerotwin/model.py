"""Reusable MLP architecture for 1D/2D/3D transient heat PINNs."""

import torch
import torch.nn as nn


class HeatPINN(nn.Module):
    """Fully connected tanh MLP mapping (spatial coords, t) -> temperature T."""

    def __init__(
        self,
        spatial_dim: int = 1,
        hidden_layers: int = 3,
        hidden_units: int = 32,
        t_max: float = 2.0,
    ) -> None:
        super().__init__()
        self.spatial_dim = spatial_dim
        self.t_max = t_max

        layers: list[nn.Module] = [nn.Linear(spatial_dim + 1, hidden_units), nn.Tanh()]
        for _ in range(hidden_layers - 1):
            layers.extend([nn.Linear(hidden_units, hidden_units), nn.Tanh()])
        layers.append(nn.Linear(hidden_units, 1))
        self.net = nn.Sequential(*layers)

        for module in self.net:
            if isinstance(module, nn.Linear):
                nn.init.xavier_uniform_(module.weight)
                nn.init.zeros_(module.bias)

    def forward(self, coords: torch.Tensor, t: torch.Tensor) -> torch.Tensor:
        """Predict temperature T given spatial coords (N, D) and time t (N, 1)."""
        t_norm = t / self.t_max
        inputs = torch.cat([coords, t_norm], dim=1)
        return self.net(inputs)
