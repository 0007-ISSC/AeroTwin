import { GoogleGenAI } from '@google/genai';

export const ALLOWED_CHAT_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
export type AllowedChatModel = (typeof ALLOWED_CHAT_MODELS)[number];

export const BASE_SYSTEM_INSTRUCTION = `You are the AeroTwin Lab Tutor, a concise, mathematically precise scientific machine-learning instructor embedded inside the Week 1 1D Heat-Equation Workbench (ported from GitHub repo 0007-ISSC/AeroTwin, branch intern-bobby, author Bobby Raj).

Key factual context from Week 1 (always use these exact numbers when relevant):
- Governing PDE: ∂u/∂t = α · ∂²u/∂x² on x ∈ [0, 1] m, t ∈ [0, 2] s, default α = 0.05 m²/s.
- Initial condition: u(x, 0) = sin(πx). Boundary conditions: u(0, t) = u(1, t) = 0.
- Exact benchmark solution: u(x, t) = exp(−απ²t) · sin(πx). Symbolic SymPy PDE residual = 0.
- Peak cooling at α = 0.05: t=0s → 0.9999, t=1s → 0.6104, t=3s → 0.2275, t=10s → 0.0072.
- Day 2 NumPy: np.gradient(sin(x), x) on 50 pts over [0, 2π] has max interior error 0.002733, endpoint error 0.002738; 50×50 2D plate sin(πx)sin(πy) peak 0.9990.
- Day 4 Autograd: 1st deriv error 0.0, 2nd deriv error 9.54e−7; Tanh TinyMLP (MSE 0.000005, max |d²y/dx²| = 18.0824) vs ReLU (MSE 0.000702, max |d²y/dx²| = 0.0000).
- Day 5 Explicit FTCS FD Solver (nx=51, α=0.05):
  - Stable: dt=0.002 s, r = α·dt/dx² = 0.25 ≤ 0.5, t=2.0 s → relative L₂ error 0.000162.
  - Unstable (CFL violation): dt=0.0052 s, r = 0.65 > 0.5, t=0.442 s → zig-zag oscillations reaching max |u| = 4.67 (exact peak 0.8040).
- Day 6 Baseline 1D Heat PINN (3×32 tanh, CUDA RTX 2050, 3000 Adam epochs, 2000 collocation, 100 IC, 100 BC/end, ZERO interior data):
  - Epoch 1: total=5.97e+00, pde=3.80e-02, ic=3.86e-01, bc=2.07e-01
  - Epoch 3000: total=7.52e-04, pde=5.54e-04, ic=1.41e-05, bc=5.70e-06
  - Full-domain relative L₂ error = 0.006103 (0.61%), passing Gate A (target ≤ 0.01).
- Day 7 Ablation Results (2500 epochs each):
  1. Baseline PINN (2k, tanh): 0.007757 (PASS)
  2. No PDE loss (w_pde=0): 0.374838 (FAIL)
  3. 10 data points only (plain NN): 0.114114 (FAIL)
  4. Collocation = 100: 0.011503 (FAIL)
  5. Collocation = 1000: 0.007921 (PASS)
  6. Collocation = 5000: 0.007549 (PASS)
  7. ReLU activation (2k): 0.615094 (FAIL — piecewise linear, d²T/dx² = 0)
- Live browser PINN trainer uses a 2 → 20 → 1 MLP with exact closed-form 1st/2nd/3rd derivatives and Adam.

Response style:
- Be direct, clear, and rigorous yet approachable.
- Keep responses focused and readable (typically 2–5 short paragraphs or concise bullet points, under ~250 words unless asked for a detailed derivation).
- Use clean Unicode math symbols (∂, α, π, Δ, ≤, ², ₓₓ) instead of raw LaTeX dollar signs when convenient so answers read naturally.
- If live lab context is attached, directly reference the user's actual parameters and numbers in your explanation.`;

function requireApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.');
    (err as Error & { status?: number }).status = 500;
    throw err;
  }
  return apiKey;
}

const HEADERS = { 'User-Agent': 'aistudio-build' };

let cachedKey = '';
let cachedAi: GoogleGenAI | null = null;
let cachedDecisionsAi: GoogleGenAI | null = null;
let cachedAudioAi: GoogleGenAI | null = null;
let cachedLiveAi: GoogleGenAI | null = null;

function ensureClients() {
  const key = requireApiKey();
  if (key !== cachedKey || !cachedAi || !cachedDecisionsAi || !cachedAudioAi || !cachedLiveAi) {
    cachedKey = key;
    cachedAi = new GoogleGenAI({ apiKey: key, httpOptions: { headers: HEADERS } });
    cachedDecisionsAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: HEADERS },
    });
    cachedAudioAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: HEADERS },
    });
    cachedLiveAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: HEADERS },
    });
  }
}

export function getAiClient(): GoogleGenAI {
  ensureClients();
  return cachedAi!;
}

export function getDecisionsClient(): GoogleGenAI {
  ensureClients();
  return cachedDecisionsAi!;
}

export function getAudioClient(): GoogleGenAI {
  ensureClients();
  return cachedAudioAi!;
}

export function getLiveClient(): GoogleGenAI {
  ensureClients();
  return cachedLiveAi!;
}

export function formatApiError(error: unknown, model = 'gemini-helium'): { status: number; message: string } {
  const errObj = error as { status?: number; code?: number; message?: string };
  const status =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.code === 'number'
        ? errObj.code
        : 500;
  const raw = errObj?.message || 'Unexpected error calling the Gemini API.';
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    status === 403 ||
    (status === 400 && lower.includes('key'))
  ) {
    return {
      status: status === 403 ? 403 : 400,
      message: 'Gemini API key is missing or invalid. Please check your key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || status === 429) {
    return {
      status: 429,
      message: 'Gemini API rate limit or quota reached. Please wait briefly or check your key in Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || status === 404) {
    return {
      status: 404,
      message: `Model "${model}" was not found on the configured endpoint.`,
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: raw };
}
