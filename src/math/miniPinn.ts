import { exactSolution1D, relativeL2Error } from './heatSolvers';

export type ActivationKind = 'tanh' | 'relu';

export interface PinnConfig {
  activation: ActivationKind;
  wPde: number;
  nCol: number;
  epochs: number;
  hiddenUnits?: number;
  alpha?: number;
  tMax?: number;
  lr?: number;
  seed?: number;
}

export interface PinnLossPoint {
  epoch: number;
  total: number;
  pde: number;
  ic: number;
  bc: number;
}

export interface PinnSnapshot {
  epoch: number;
  relL2: number;
  loss: PinnLossPoint;
  xGrid: number[];
  predAtT1: number[];
  exactAtT1: number[];
  meanAbsResidual: number;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function actDeriv(z: number, kind: ActivationKind): [number, number, number, number] {
  if (kind === 'tanh') {
    const a = Math.tanh(z);
    const sech2 = 1 - a * a;
    const d1 = sech2;
    const d2 = -2 * a * sech2;
    const d3 = -2 * sech2 * (1 - 3 * a * a);
    return [a, d1, d2, d3];
  }
  // ReLU: piecewise linear -> 2nd and 3rd derivatives are identically 0 almost everywhere
  if (z > 0) return [z, 1, 0, 0];
  return [0, 0, 0, 0];
}

/**
 * Exact analytical browser-side 1D Heat-Equation PINN trainer.
 * Architecture: MLP (2 -> H -> 1) predicting T(x, t) from [x, t / T_MAX] with ZERO interior data.
 * Uses exact closed-form first, second, and third activation derivatives + Adam optimizer.
 */
export class MiniHeatPinn {
  readonly H: number;
  readonly alpha: number;
  readonly tMax: number;
  readonly lr: number;
  readonly activation: ActivationKind;
  readonly wPde: number;

  // Parameters
  private w0: Float64Array; // weight on x
  private w1: Float64Array; // weight on t/tMax
  private b: Float64Array;
  private v: Float64Array;
  private c = 0;

  // Adam state
  private mW0: Float64Array;
  private vW0: Float64Array;
  private mW1: Float64Array;
  private vW1: Float64Array;
  private mB: Float64Array;
  private vB: Float64Array;
  private mV: Float64Array;
  private vV: Float64Array;
  private mC = 0;
  private vC = 0;
  private stepCount = 0;

  // Training points
  private xCol: Float64Array;
  private tCol: Float64Array;
  private xIc: Float64Array;
  private yIc: Float64Array;
  private tBc: Float64Array;

  constructor(config: PinnConfig) {
    this.H = config.hiddenUnits ?? 24;
    this.alpha = config.alpha ?? 0.05;
    this.tMax = config.tMax ?? 2.0;
    this.lr = config.lr ?? 0.025;
    this.activation = config.activation;
    this.wPde = config.wPde;

    const rng = mulberry32(config.seed ?? 42);
    const scale1 = Math.sqrt(6 / (2 + this.H));
    const scale2 = Math.sqrt(6 / (this.H + 1));

    this.w0 = new Float64Array(this.H);
    this.w1 = new Float64Array(this.H);
    this.b = new Float64Array(this.H);
    this.v = new Float64Array(this.H);

    for (let j = 0; j < this.H; j++) {
      this.w0[j] = (rng() * 2 - 1) * scale1 * 1.4;
      this.w1[j] = (rng() * 2 - 1) * scale1;
      this.b[j] = (rng() * 2 - 1) * 0.25;
      this.v[j] = (rng() * 2 - 1) * scale2;
    }

    this.mW0 = new Float64Array(this.H);
    this.vW0 = new Float64Array(this.H);
    this.mW1 = new Float64Array(this.H);
    this.vW1 = new Float64Array(this.H);
    this.mB = new Float64Array(this.H);
    this.vB = new Float64Array(this.H);
    this.mV = new Float64Array(this.H);
    this.vV = new Float64Array(this.H);

    // Interior collocation points (no labels!)
    const nCol = Math.max(10, Math.min(800, Math.round(config.nCol)));
    this.xCol = new Float64Array(nCol);
    this.tCol = new Float64Array(nCol);
    for (let i = 0; i < nCol; i++) {
      this.xCol[i] = rng();
      this.tCol[i] = rng() * this.tMax;
    }

    // Initial condition points at t = 0
    const nIc = 41;
    this.xIc = new Float64Array(nIc);
    this.yIc = new Float64Array(nIc);
    for (let i = 0; i < nIc; i++) {
      const xi = i / (nIc - 1);
      this.xIc[i] = xi;
      this.yIc[i] = Math.sin(Math.PI * xi);
    }

    // Boundary points at x = 0 and x = 1
    const nBc = 30;
    this.tBc = new Float64Array(nBc);
    for (let i = 0; i < nBc; i++) {
      this.tBc[i] = (i / (nBc - 1)) * this.tMax;
    }
  }

  predict(x: number, t: number): number {
    const tn = t / this.tMax;
    let sum = this.c;
    for (let j = 0; j < this.H; j++) {
      const z = this.w0[j] * x + this.w1[j] * tn + this.b[j];
      const a = this.activation === 'tanh' ? Math.tanh(z) : z > 0 ? z : 0;
      sum += this.v[j] * a;
    }
    return sum;
  }

  stepEpoch(): PinnLossPoint {
    const H = this.H;
    const gW0 = new Float64Array(H);
    const gW1 = new Float64Array(H);
    const gB = new Float64Array(H);
    const gV = new Float64Array(H);
    let gC = 0;

    const invT = 1.0 / this.tMax;
    const alpha = this.alpha;

    // 1. PDE residual loss on interior collocation points
    let lossPde = 0;
    const nCol = this.xCol.length;
    if (nCol > 0) {
      const coef = this.wPde > 0 ? (2 * this.wPde) / nCol : 0;
      for (let i = 0; i < nCol; i++) {
        const x = this.xCol[i];
        const tn = this.tCol[i] * invT;
        let res = 0;
        for (let j = 0; j < H; j++) {
          const z = this.w0[j] * x + this.w1[j] * tn + this.b[j];
          const [, d1, d2] = actDeriv(z, this.activation);
          res += this.v[j] * (this.w1[j] * invT * d1 - alpha * this.w0[j] * this.w0[j] * d2);
        }
        lossPde += res * res;

        if (coef > 0) {
          const scale = coef * res;
          for (let j = 0; j < H; j++) {
            const w0j = this.w0[j];
            const w1j = this.w1[j];
            const vj = this.v[j];
            const z = w0j * x + w1j * tn + this.b[j];
            const [, d1, d2, d3] = actDeriv(z, this.activation);

            const drDv = w1j * invT * d1 - alpha * w0j * w0j * d2;
            const drDb = vj * (w1j * invT * d2 - alpha * w0j * w0j * d3);
            const drDw0 = vj * (w1j * invT * d2 * x - 2 * alpha * w0j * d2 - alpha * w0j * w0j * d3 * x);
            const drDw1 = vj * (invT * d1 + w1j * invT * d2 * tn - alpha * w0j * w0j * d3 * tn);

            gV[j] += scale * drDv;
            gB[j] += scale * drDb;
            gW0[j] += scale * drDw0;
            gW1[j] += scale * drDw1;
          }
        }
      }
      lossPde /= nCol;
    }

    // 2. Initial Condition loss (t = 0), weight = 10
    const icWeight = 10.0;
    let lossIc = 0;
    const nIc = this.xIc.length;
    const icCoef = (2 * icWeight) / nIc;
    for (let i = 0; i < nIc; i++) {
      const x = this.xIc[i];
      const err = this.predict(x, 0) - this.yIc[i];
      lossIc += err * err;
      const scale = icCoef * err;
      gC += scale;
      for (let j = 0; j < H; j++) {
        const z = this.w0[j] * x + this.b[j];
        const [a, d1] = actDeriv(z, this.activation);
        const back = scale * this.v[j] * d1;
        gV[j] += scale * a;
        gB[j] += back;
        gW0[j] += back * x;
      }
    }
    lossIc /= nIc;

    // 3. Boundary Condition loss (x = 0 and x = 1), weight = 10
    const bcWeight = 10.0;
    let lossBc = 0;
    const nBc = this.tBc.length;
    const bcCoef = (2 * bcWeight) / nBc;
    for (let i = 0; i < nBc; i++) {
      const t = this.tBc[i];
      const tn = t * invT;

      // x = 0
      const e0 = this.predict(0, t);
      lossBc += e0 * e0;
      const s0 = bcCoef * e0;
      gC += s0;
      for (let j = 0; j < H; j++) {
        const z = this.w1[j] * tn + this.b[j];
        const [a, d1] = actDeriv(z, this.activation);
        const back = s0 * this.v[j] * d1;
        gV[j] += s0 * a;
        gB[j] += back;
        gW1[j] += back * tn;
      }

      // x = 1
      const e1 = this.predict(1, t);
      lossBc += e1 * e1;
      const s1 = bcCoef * e1;
      gC += s1;
      for (let j = 0; j < H; j++) {
        const z = this.w0[j] + this.w1[j] * tn + this.b[j];
        const [a, d1] = actDeriv(z, this.activation);
        const back = s1 * this.v[j] * d1;
        gV[j] += s1 * a;
        gB[j] += back;
        gW0[j] += back;
        gW1[j] += back * tn;
      }
    }
    lossBc /= nBc;

    // Adam update
    this.stepCount += 1;
    const beta1 = 0.9;
    const beta2 = 0.999;
    const eps = 1e-8;
    const b1Corr = 1 - Math.pow(beta1, this.stepCount);
    const b2Corr = 1 - Math.pow(beta2, this.stepCount);
    const lr = this.lr;

    for (let j = 0; j < H; j++) {
      this.mW0[j] = beta1 * this.mW0[j] + (1 - beta1) * gW0[j];
      this.vW0[j] = beta2 * this.vW0[j] + (1 - beta2) * gW0[j] * gW0[j];
      this.w0[j] -= lr * (this.mW0[j] / b1Corr) / (Math.sqrt(this.vW0[j] / b2Corr) + eps);

      this.mW1[j] = beta1 * this.mW1[j] + (1 - beta1) * gW1[j];
      this.vW1[j] = beta2 * this.vW1[j] + (1 - beta2) * gW1[j] * gW1[j];
      this.w1[j] -= lr * (this.mW1[j] / b1Corr) / (Math.sqrt(this.vW1[j] / b2Corr) + eps);

      this.mB[j] = beta1 * this.mB[j] + (1 - beta1) * gB[j];
      this.vB[j] = beta2 * this.vB[j] + (1 - beta2) * gB[j] * gB[j];
      this.b[j] -= lr * (this.mB[j] / b1Corr) / (Math.sqrt(this.vB[j] / b2Corr) + eps);

      this.mV[j] = beta1 * this.mV[j] + (1 - beta1) * gV[j];
      this.vV[j] = beta2 * this.vV[j] + (1 - beta2) * gV[j] * gV[j];
      this.v[j] -= lr * (this.mV[j] / b1Corr) / (Math.sqrt(this.vV[j] / b2Corr) + eps);
    }

    this.mC = beta1 * this.mC + (1 - beta1) * gC;
    this.vC = beta2 * this.vC + (1 - beta2) * gC * gC;
    this.c -= lr * (this.mC / b1Corr) / (Math.sqrt(this.vC / b2Corr) + eps);

    return {
      epoch: this.stepCount,
      total: this.wPde * lossPde + icWeight * lossIc + bcWeight * lossBc,
      pde: lossPde,
      ic: lossIc,
      bc: lossBc,
    };
  }

  evaluate(lastLoss: PinnLossPoint): PinnSnapshot {
    const nx = 41;
    const nt = 21;
    const preds: number[] = [];
    const truths: number[] = [];
    let absResSum = 0;
    const invT = 1.0 / this.tMax;

    for (let it = 0; it < nt; it++) {
      const t = (it / (nt - 1)) * this.tMax;
      for (let ix = 0; ix < nx; ix++) {
        const x = ix / (nx - 1);
        preds.push(this.predict(x, t));
        truths.push(exactSolution1D(x, t, this.alpha));

        // Residual check
        let res = 0;
        const tn = t * invT;
        for (let j = 0; j < this.H; j++) {
          const z = this.w0[j] * x + this.w1[j] * tn + this.b[j];
          const [, d1, d2] = actDeriv(z, this.activation);
          res += this.v[j] * (this.w1[j] * invT * d1 - this.alpha * this.w0[j] * this.w0[j] * d2);
        }
        absResSum += Math.abs(res);
      }
    }

    const xGrid: number[] = [];
    const predAtT1: number[] = [];
    const exactAtT1: number[] = [];
    for (let ix = 0; ix < 51; ix++) {
      const x = ix / 50;
      xGrid.push(x);
      predAtT1.push(this.predict(x, 1.0));
      exactAtT1.push(exactSolution1D(x, 1.0, this.alpha));
    }

    return {
      epoch: lastLoss.epoch,
      relL2: relativeL2Error(preds, truths),
      loss: lastLoss,
      xGrid,
      predAtT1,
      exactAtT1,
      meanAbsResidual: absResSum / (nx * nt),
    };
  }
}
