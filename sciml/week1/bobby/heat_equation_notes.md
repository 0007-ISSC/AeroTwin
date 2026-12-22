# Day 3 — Heat Equation Notes (1D Rod Benchmark)

## 1. Plain-Language Intuition
Imagine a 1-meter metal rod along $x \in [0, 1]$ at time $t \ge 0$, with temperature $u(x, t)$.

The **1D Heat Equation** is:
$$\frac{\partial u}{\partial t} = \alpha \frac{\partial^2 u}{\partial x^2}$$

- **Left-hand side ($\partial u / \partial t$):** How fast the temperature at position $x$ is changing **in time**.
  - Positive $\rightarrow$ getting hotter; negative $\rightarrow$ cooling down.
- **Right-hand side ($\alpha \, \partial^2 u / \partial x^2$):**
  - $\partial^2 u / \partial x^2$ measures **curvature** (how much hotter or colder a point is compared to its immediate neighbors).
  - At a hot peak ($\cap$-shape), $\partial^2 u / \partial x^2 < 0$, so $\partial u / \partial t < 0$ (the peak cools down!).
  - At a cold dip ($\cup$-shape), $\partial^2 u / \partial x^2 > 0$, so $\partial u / \partial t > 0$ (the dip warms up!).
  - $\alpha > 0$ is **thermal diffusivity** (how quickly heat spreads through the material).

## 2. What Makes the Problem Well-Posed (Unique Answer)
To predict $u(x, t)$ uniquely, the PDE alone is not enough—we also need:
1. **Initial Condition (IC)** at $t = 0$: $u(x, 0) = \sin(\pi x)$ (starts warm in the middle, cold at the ends).
2. **Boundary Conditions (BCs)** at the two ends $x = 0$ and $x = 1$: $u(0, t) = 0$ and $u(1, t) = 0$ (both ends are held at temperature $0$).

## 3. Verifying the Exact Solution by Hand
Candidate solution:
$$u(x, t) = e^{-\alpha \pi^2 t} \sin(\pi x)$$

1. **Time derivative ($u_t$):**
   $$\frac{\partial u}{\partial t} = (-\alpha \pi^2) e^{-\alpha \pi^2 t} \sin(\pi x)$$
2. **First spatial derivative ($u_x$):**
   $$\frac{\partial u}{\partial x} = \pi e^{-\alpha \pi^2 t} \cos(\pi x)$$
3. **Second spatial derivative ($u_{xx}$):**
   $$\frac{\partial^2 u}{\partial x^2} = -\pi^2 e^{-\alpha \pi^2 t} \sin(\pi x)$$
4. **PDE Residual ($r = u_t - \alpha u_{xx}$):**
   $$r = (-\alpha \pi^2 e^{-\alpha \pi^2 t} \sin(\pi x)) - \alpha (-\pi^2 e^{-\alpha \pi^2 t} \sin(\pi x)) = 0$$
5. **IC check ($t = 0$):** $u(x, 0) = e^0 \sin(\pi x) = \sin(\pi x)$ ✔
6. **BC check ($x = 0, 1$):** $u(0, t) = e^{-\alpha\pi^2 t}\sin(0) = 0$ and $u(1, t) = e^{-\alpha\pi^2 t}\sin(\pi) = 0$ ✔
