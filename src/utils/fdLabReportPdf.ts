import { jsPDF } from 'jspdf';
import type { FdSimulationResult } from '../math/heatSolvers';

export interface FdLabReportInput {
  result: FdSimulationResult;
  nx: number;
  alpha: number;
  dt: number;
  tEnd: number;
  rho: number;
  baseK: number;
  baseCp: number;
  materialName: string;
  isCustomAlloy: boolean;
  compareMode: 'overlay' | 'side-by-side';
  showGradientMap: boolean;
  probeIdx: number;
  cfl: {
    rCrit: number;
    dtMax: number;
    utilizationPct: number;
    marginPct: number;
    gNyquist: number;
    gMaxAbs: number;
    growthPerStepPct: number;
    regime: 'optimal' | 'damped' | 'caution' | 'unstable';
    label: string;
    badgeText: string;
    guidance: string;
    curveColor: string;
  };
  fdGrad: number[];
  exactGrad: number[];
  sharedGradMax: number;
  maxAbsErr: number;
}

const fmtSci = (val: number, digits = 3): string =>
  !Number.isFinite(val) ? 'N/A' : val.toExponential(digits);

const fmtSmart = (val: number): string => {
  if (!Number.isFinite(val)) return 'N/A';
  const a = Math.abs(val);
  if (a === 0) return '0.0000';
  if (a < 1e-3 || a >= 1000) return val.toExponential(3);
  return val.toFixed(5);
};

// ASCII-safe text for built-in jsPDF Helvetica (WinAnsi encoding)
const pdfSafe = (text: string): string =>
  text
    .replaceAll('α', 'alpha')
    .replaceAll('Δ', 'd')
    .replaceAll('ρ', 'rho')
    .replaceAll('π', 'pi')
    .replaceAll('∂', 'd')
    .replaceAll('″', "''")
    .replaceAll('ₚ', '_p')
    .replaceAll('₂', '2')
    .replaceAll('²', '^2')
    .replaceAll('³', '^3')
    .replaceAll('·', '*')
    .replaceAll('−', '-')
    .replaceAll('≤', '<=')
    .replaceAll('≥', '>=')
    .replaceAll('—', '-')
    .replaceAll('–', '-')
    .replaceAll('←', '<-')
    .replaceAll('→', '->')
    .replaceAll('’', "'");

function gradientRgb(norm: number): [number, number, number] {
  const t = Math.max(-1, Math.min(1, norm));
  const lerp = (a: number, b: number, f: number) => Math.round(a + (b - a) * f);
  if (t >= 0) {
    return [lerp(241, 37, t), lerp(245, 99, t), lerp(249, 235, t)];
  }
  const m = -t;
  return [lerp(241, 220, m), lerp(245, 38, m), lerp(249, 38, m)];
}

function drawPlotCanvas(params: {
  width: number;
  height: number;
  title: string;
  x: number[];
  series: { label: string; values: number[]; color: string; lineWidth: number; markers?: boolean }[];
  yMin: number;
  yMax: number;
  probeX: number;
  grad?: number[];
  gradMax?: number;
  showFluxBand?: boolean;
  yLabel?: string;
}): string {
  const canvas = document.createElement('canvas');
  canvas.width = params.width;
  canvas.height = params.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const { width, height, x, series, yMin, yMax, probeX, grad, gradMax, showFluxBand } = params;
  const padL = 86;
  const padR = 30;
  const padT = 52;
  const padB = showFluxBand ? 94 : 62;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xPx = (xi: number) => padL + xi * plotW;
  const yPx = (yi: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, yi));
    return padT + ((yMax - clamped) / (yMax - yMin || 1)) * plotH;
  };

  // White publication surface
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  // Subtle background flux map inside plot region
  if (showFluxBand && grad && gradMax && grad.length === x.length) {
    const bgGrad = ctx.createLinearGradient(padL, 0, padL + plotW, 0);
    for (let i = 0; i < x.length; i++) {
      const [r, g, b] = gradientRgb(grad[i] / gradMax);
      bgGrad.addColorStop(Math.max(0, Math.min(1, x[i])), `rgba(${r}, ${g}, ${b}, 0.16)`);
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(padL, padT, plotW, plotH);
  }

  // Title & inline legend
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(params.title, padL, 26);

  let legX = width - padR;
  ctx.font = '16px ui-monospace, SFMono-Regular, monospace';
  for (let s = series.length - 1; s >= 0; s--) {
    const item = series[s];
    const tw = ctx.measureText(item.label).width;
    legX -= tw;
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'left';
    ctx.fillText(item.label, legX, 26);
    legX -= 32;
    ctx.strokeStyle = item.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(legX, 26);
    ctx.lineTo(legX + 24, 26);
    ctx.stroke();
    legX -= 22;
  }

  // Grid & y-ticks
  const yTicks = 5;
  ctx.font = '16px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= yTicks; i++) {
    const val = yMin + ((yMax - yMin) * i) / yTicks;
    const py = yPx(val);
    ctx.strokeStyle = Math.abs(val) < 1e-6 ? '#94a3b8' : '#e2e8f0';
    ctx.lineWidth = Math.abs(val) < 1e-6 ? 1.8 : 1.2;
    ctx.beginPath();
    ctx.moveTo(padL, py);
    ctx.lineTo(padL + plotW, py);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    const decimals = Math.abs(yMax - yMin) < 0.05 ? 4 : Math.abs(yMax) > 3 ? 1 : 2;
    ctx.fillText(val.toFixed(decimals), padL - 12, py);
  }

  // Plot frame border
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(padL, padT, plotW, plotH);

  // X ticks
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#475569';
  for (const xt of [0, 0.25, 0.5, 0.75, 1.0]) {
    ctx.fillText(xt.toFixed(2), xPx(xt), padT + plotH + 10);
  }

  // Axis labels
  ctx.fillStyle = '#334155';
  ctx.font = '17px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('Rod position x (m)', padL + plotW / 2, height - 22);

  if (params.yLabel) {
    ctx.save();
    ctx.translate(22, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(params.yLabel, 0, 0);
    ctx.restore();
  }

  // Curves
  for (const item of series) {
    ctx.strokeStyle = item.color;
    ctx.lineWidth = item.lineWidth;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < x.length; i++) {
      const px = xPx(x[i]);
      const py = yPx(item.values[i]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    if (item.markers) {
      ctx.fillStyle = item.color;
      const step = x.length > 35 ? 2 : 1;
      for (let i = 0; i < x.length; i += step) {
        ctx.beginPath();
        ctx.arc(xPx(x[i]), yPx(item.values[i]), 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Synchronized probe crosshair
  ctx.save();
  ctx.setLineDash([7, 6]);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(xPx(probeX), padT);
  ctx.lineTo(xPx(probeX), padT + plotH);
  ctx.stroke();
  ctx.restore();

  // Optional flux direction ribbon under plot
  if (showFluxBand && grad && gradMax && grad.length === x.length) {
    const bandY = padT + plotH + 38;
    const bandH = 22;
    const barGrad = ctx.createLinearGradient(padL, 0, padL + plotW, 0);
    for (let i = 0; i < x.length; i++) {
      const [r, g, b] = gradientRgb(grad[i] / gradMax);
      barGrad.addColorStop(Math.max(0, Math.min(1, x[i])), `rgb(${r}, ${g}, ${b})`);
    }
    ctx.fillStyle = barGrad;
    ctx.fillRect(padL, bandY, plotW, bandH);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(padL, bandY, plotW, bandH);

    // Directional arrows
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const pos of [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9]) {
      const idx = Math.min(x.length - 1, Math.round(pos * (x.length - 1)));
      const norm = grad[idx] / gradMax;
      const sym = Math.abs(norm) < 0.08 ? '0' : norm > 0 ? '<-' : '->';
      ctx.fillStyle = Math.abs(norm) < 0.24 ? '#334155' : '#ffffff';
      ctx.fillText(sym, xPx(pos), bandY + bandH / 2 + 0.5);
    }

    // Probe line on ribbon
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(xPx(probeX), bandY);
    ctx.lineTo(xPx(probeX), bandY + bandH);
    ctx.stroke();
  }

  return canvas.toDataURL('image/png');
}

export function generateFdLabReportPdf(input: FdLabReportInput): string {
  const {
    result,
    nx,
    alpha,
    dt,
    tEnd,
    rho,
    baseK,
    baseCp,
    materialName,
    isCustomAlloy,
    compareMode,
    showGradientMap,
    probeIdx,
    cfl,
    fdGrad,
    exactGrad,
    sharedGradMax,
    maxAbsErr,
  } = input;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const margin = 14;
  const contentW = pageW - margin * 2;
  const generatedAt = new Date().toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  const safeIdx = Math.min(Math.max(0, probeIdx), result.x.length - 1);
  const probeX = result.x[safeIdx] ?? 0;

  let yMax = 1.05;
  let yMin = -0.05;
  if (result.hasBlowUp) {
    const bound = Math.min(Math.max(result.maxAbsU * 1.12, 1.5), 25);
    yMax = bound;
    yMin = -bound;
  }

  const regimeColors: Record<typeof cfl.regime, { fill: [number, number, number]; text: [number, number, number] }> = {
    optimal: { fill: [220, 252, 231], text: [21, 128, 61] },
    damped: { fill: [220, 252, 231], text: [21, 128, 61] },
    caution: { fill: [254, 243, 199], text: [180, 83, 9] },
    unstable: { fill: [254, 226, 226], text: [185, 28, 28] },
  };
  const rc = regimeColors[cfl.regime];

  const drawFooter = (pageNum: number, totalPages: number) => {
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageH - 13, pageW - margin, pageH - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `AeroTwin Lab | 1D Heat Conduction Verification Report | nx=${nx}, r=${result.r.toFixed(4)}, dt=${dt.toFixed(4)} s`,
      margin,
      pageH - 8.5,
    );
    doc.text(`Page ${pageNum} of ${totalPages}`, pageW - margin, pageH - 8.5, { align: 'right' });
  };

  // ================= PAGE 1 =================
  // Top Banner Header
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('AeroTwin Lab — 1D Finite-Difference Laboratory Report', margin, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Explicit FTCS vs. Exact Analytical Solution  |  Mode: ${compareMode === 'side-by-side' ? 'Side-by-Side' : 'Overlay'}  |  Generated: ${generatedAt}`,
    margin,
    21,
  );

  // Regime badge in header
  const badgeLabel = pdfSafe(cfl.label.toUpperCase());
  doc.setFillColor(...rc.fill);
  doc.roundedRect(pageW - margin - 52, 9.5, 52, 7.5, 1.5, 1.5, 'F');
  doc.setTextColor(...rc.text);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text(badgeLabel, pageW - margin - 26, 14.3, { align: 'center' });

  let y = 37;

  // Section 1: Simulation & Thermophysical Parameters
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('1. Simulation & Material Parameters', margin, y);
  y += 3;

  const colW = (contentW - 4) / 2;
  const drawParamBox = (xPos: number, boxTitle: string, rows: [string, string][]) => {
    const boxH = 8 + rows.length * 6.2;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(xPos, y, colW, boxH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(51, 65, 85);
    doc.text(boxTitle, xPos + 3.5, y + 5.2);

    let ry = y + 10.8;
    for (const [label, value] of rows) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text(label, xPos + 3.5, ry);
      doc.setFont('courier', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(value, xPos + colW - 3.5, ry, { align: 'right' });
      ry += 6.2;
    }
    return boxH;
  };

  const h1 = drawParamBox(margin, 'Discretization & Time Stepping', [
    ['Spatial Nodes (nx)', `${nx}`],
    ['Grid Spacing (dx = L/(nx-1))', `${result.dx.toFixed(5)} m`],
    ['Time Step (dt)', `${dt.toFixed(5)} s`],
    ['Simulation Time (t)', `${tEnd.toFixed(3)} s (${result.nSteps} steps)`],
    ['Critical Limit (dt_max)', `${cfl.dtMax.toFixed(5)} s`],
    ['Limit Utilization (r / r_crit)', `${cfl.utilizationPct.toFixed(1)}%`],
  ]);

  const h2 = drawParamBox(margin + colW + 4, 'Material Thermophysical Properties', [
    ['Material Selection', isCustomAlloy ? 'Custom Alloy' : materialName],
    ['Thermal Diffusivity (alpha)', `${alpha.toFixed(4)} (scaled)`],
    ['Density (rho)', `${rho.toLocaleString()} kg/m^3`],
    ['Thermal Conductivity (k)', `${baseK} W/(m*K)`],
    ['Specific Heat (c_p)', `${baseCp} J/(kg*K)`],
    ['Heat Capacity (rho * c_p)', `${((rho * baseCp) / 1e6).toFixed(2)} MJ/(m^3*K)`],
  ]);

  y += Math.max(h1, h2) + 6.5;

  // Section 2: Stability & Accuracy KPI Strip
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('2. CFL Stability & Accuracy Summary', margin, y);
  y += 3;

  const kpis: { label: string; value: string; sub: string; highlight?: [number, number, number] }[] = [
    {
      label: 'Diffusion Number r',
      value: result.r.toFixed(4),
      sub: pdfSafe(cfl.badgeText),
      highlight: rc.text,
    },
    {
      label: 'Nyquist G(pi) = 1 - 4r',
      value: cfl.gNyquist.toFixed(3),
      sub: cfl.gMaxAbs > 1 ? `+|G|-1: ${cfl.growthPerStepPct.toFixed(1)}%/step` : '|G| <= 1 (Stable)',
      highlight: cfl.gMaxAbs > 1 ? [185, 28, 28] : [21, 128, 61],
    },
    {
      label: 'Relative L2 Error',
      value: result.relL2 < 10 ? result.relL2.toFixed(6) : fmtSci(result.relL2, 2),
      sub: 'vs exact analytical',
    },
    {
      label: 'Max |u_FD - u_exact|',
      value: maxAbsErr < 0.01 ? fmtSci(maxAbsErr, 2) : fmtSmart(maxAbsErr),
      sub: `max|u_FD|=${result.maxAbsU < 100 ? result.maxAbsU.toFixed(3) : fmtSci(result.maxAbsU, 1)}`,
    },
  ];

  const kpiGap = 3;
  const kpiW = (contentW - kpiGap * 3) / 4;
  kpis.forEach((k, idx) => {
    const kx = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(kx, y, kpiW, 19, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, kx + 2.8, y + 4.8);

    doc.setFont('courier', 'bold');
    doc.setFontSize(10.5);
    if (k.highlight) doc.setTextColor(...k.highlight);
    else doc.setTextColor(15, 23, 42);
    doc.text(k.value, kx + 2.8, y + 11.4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(k.sub, kx + 2.8, y + 16.2);
  });

  y += 26;

  // Section 3: Embedded Simulation Charts
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(
    `3. Temperature Profile u(x, t = ${tEnd.toFixed(3)} s)${showGradientMap ? ' with Fourier Flux Map' : ''}`,
    margin,
    y,
  );
  y += 3.5;

  if (compareMode === 'side-by-side') {
    const halfW = (contentW - 4) / 2;
    const imgH = showGradientMap ? 68 : 62;
    const fdImg = drawPlotCanvas({
      width: 900,
      height: showGradientMap ? 660 : 600,
      title: 'Explicit FTCS Solution',
      x: result.x,
      series: [{ label: 'u_FD', values: result.uFd, color: cfl.curveColor, lineWidth: 3.4, markers: true }],
      yMin,
      yMax,
      probeX,
      grad: fdGrad,
      gradMax: sharedGradMax,
      showFluxBand: showGradientMap,
      yLabel: 'u(x, t)',
    });
    const exactImg = drawPlotCanvas({
      width: 900,
      height: showGradientMap ? 660 : 600,
      title: 'Exact Analytical Solution',
      x: result.x,
      series: [{ label: 'u_exact', values: result.uExact, color: '#0f172a', lineWidth: 3.8 }],
      yMin,
      yMax,
      probeX,
      grad: exactGrad,
      gradMax: sharedGradMax,
      showFluxBand: showGradientMap,
      yLabel: 'u(x, t)',
    });
    if (fdImg) doc.addImage(fdImg, 'PNG', margin, y, halfW, imgH);
    if (exactImg) doc.addImage(exactImg, 'PNG', margin + halfW + 4, y, halfW, imgH);
    y += imgH + 3.5;
  } else {
    const imgH = showGradientMap ? 88 : 80;
    const overlayImg = drawPlotCanvas({
      width: 1480,
      height: showGradientMap ? 720 : 650,
      title: 'Explicit FTCS vs. Exact Analytical Overlay',
      x: result.x,
      series: [
        { label: 'Exact', values: result.uExact, color: '#0f172a', lineWidth: 4.2 },
        { label: 'Explicit FTCS', values: result.uFd, color: cfl.curveColor, lineWidth: 3.1, markers: true },
      ],
      yMin,
      yMax,
      probeX,
      grad: fdGrad,
      gradMax: sharedGradMax,
      showFluxBand: showGradientMap,
      yLabel: 'Temperature u(x, t)',
    });
    if (overlayImg) doc.addImage(overlayImg, 'PNG', margin, y, contentW, imgH);
    y += imgH + 3.5;
  }

  if (showGradientMap) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Flux Map Scale (Fourier Law q\'\' = -k * dT/dx):  Blue (<-) = leftward heat flow (dT/dx > 0)   |   Neutral (0) = zero flux peak   |   Red (->) = rightward heat flow (dT/dx < 0).',
      margin,
      y + 2,
    );
    y += 7;
  } else {
    y += 2;
  }

  // Section 4: Mathematical Formulation & Stability Assessment
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('4. Governing Equation & Stability Assessment', margin, y);
  y += 3;

  const noteLines = [
    'PDE: u_t = alpha * u_xx on x in [0, 1], with IC u(x, 0) = sin(pi * x) and Dirichlet BCs u(0, t) = u(1, t) = 0.',
    'Exact Solution: u_exact(x, t) = exp(-alpha * pi^2 * t) * sin(pi * x).',
    'FTCS Stencil: u_i^(n+1) = u_i^n + r * (u_(i+1)^n - 2*u_i^n + u_(i-1)^n),  r = alpha * dt / dx^2,  Order O(dt, dx^2).',
    `Assessment: ${pdfSafe(cfl.guidance)}`,
  ];
  const wrappedLines: string[] = [];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  for (const line of noteLines) {
    wrappedLines.push(...doc.splitTextToSize(line, contentW - 8));
  }
  const boxH = 8 + wrappedLines.length * 4.4;
  doc.setFillColor(...rc.fill);
  doc.setDrawColor(...rc.text);
  doc.setLineWidth(0.25);
  doc.roundedRect(margin, y, contentW, boxH, 1.5, 1.5, 'FD');
  doc.setTextColor(30, 41, 59);
  doc.text(wrappedLines, margin + 4, y + 6);

  drawFooter(1, 2);

  // ================= PAGE 2 =================
  doc.addPage();

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 18, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Quantitative Verification & Spatial Node Data', margin, 11.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  doc.text(`Material: ${isCustomAlloy ? 'Custom Alloy' : materialName} | t = ${tEnd.toFixed(3)} s`, pageW - margin, 11.2, {
    align: 'right',
  });

  y = 26;

  // Pointwise Error Profile Chart
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('5. Pointwise Error Distribution: d = u_FD - u_exact', margin, y);
  y += 3.5;

  const errSeries = result.uFd.map((uf, i) => uf - result.uExact[i]);
  const eBound = Math.max(maxAbsErr * 1.15, 1e-6);
  const errImg = drawPlotCanvas({
    width: 1480,
    height: 460,
    title: 'Residual Profile Along Rod (u_FD - u_exact)',
    x: result.x,
    series: [{ label: 'Error', values: errSeries, color: cfl.regime === 'unstable' ? '#dc2626' : '#0f766e', lineWidth: 3.0 }],
    yMin: -eBound,
    yMax: eBound,
    probeX,
    yLabel: 'Error',
  });
  if (errImg) doc.addImage(errImg, 'PNG', margin, y, contentW, 58);
  y += 65;

  // Sampled Spatial Node Table
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('6. Sampled Rod Position Table (Including Active Probe)', margin, y);
  y += 3.5;

  const targetSamples = 17;
  const idxSet = new Set<number>([0, Math.floor((result.x.length - 1) / 2), safeIdx, result.x.length - 1]);
  const stride = Math.max(1, Math.floor((result.x.length - 1) / (targetSamples - 1)));
  for (let i = 0; i < result.x.length; i += stride) {
    idxSet.add(i);
  }
  const sampledIndices = Array.from(idxSet).sort((a, b) => a - b);

  const cols: { title: string; width: number; align: 'left' | 'right' }[] = [
    { title: 'Node i', width: 16, align: 'left' },
    { title: 'x (m)', width: 20, align: 'right' },
    { title: 'u_FD', width: 28, align: 'right' },
    { title: 'u_exact', width: 28, align: 'right' },
    { title: 'u_FD - u_exact', width: 32, align: 'right' },
    { title: 'dT/dx (K/m)', width: 28, align: 'right' },
    { title: "q'' (W/m^2)", width: contentW - 152, align: 'right' },
  ];

  // Table header
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentW, 7.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(51, 65, 85);
  let cx = margin;
  for (const col of cols) {
    const tx = col.align === 'right' ? cx + col.width - 2.5 : cx + 2.5;
    doc.text(col.title, tx, y + 5, { align: col.align });
    cx += col.width;
  }
  y += 7.5;

  // Table rows
  const rowH = 6.8;
  doc.setFont('courier', 'normal');
  doc.setFontSize(7.5);
  sampledIndices.forEach((idx, rNum) => {
    const isProbe = idx === safeIdx;
    if (isProbe) {
      doc.setFillColor(239, 246, 255);
      doc.rect(margin, y, contentW, rowH, 'F');
    } else if (rNum % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentW, rowH, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowH, margin + contentW, y + rowH);

    const xi = result.x[idx];
    const uf = result.uFd[idx];
    const ue = result.uExact[idx];
    const err = uf - ue;
    const grad = fdGrad[idx] ?? 0;
    const flux = -baseK * grad;

    const vals = [
      isProbe ? `${idx}*` : `${idx}`,
      xi.toFixed(3),
      fmtSmart(uf),
      fmtSmart(ue),
      err >= 0 ? `+${fmtSci(err, 2)}` : fmtSci(err, 2),
      `${grad >= 0 ? '+' : ''}${grad.toFixed(3)}`,
      Math.abs(flux) < 1000 ? flux.toFixed(1) : fmtSci(flux, 2),
    ];

    doc.setTextColor(isProbe ? 29 : 30, isProbe ? 78 : 41, isProbe ? 216 : 59);
    doc.setFont('courier', isProbe ? 'bold' : 'normal');
    cx = margin;
    cols.forEach((col, cIdx) => {
      const tx = col.align === 'right' ? cx + col.width - 2.5 : cx + 2.5;
      doc.text(vals[cIdx], tx, y + 4.6, { align: col.align });
      cx += col.width;
    });
    y += rowH;
  });

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.4);
  doc.setTextColor(100, 116, 139);
  doc.text(`* Indicates active interactive probe position (x = ${probeX.toFixed(3)} m).`, margin, y + 5.5);

  // Notes / Teacher Grading Space box
  const notesY = Math.min(y + 13, pageH - 58);
  const notesH = pageH - 19 - notesY;
  if (notesH >= 24) {
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin, notesY, contentW, notesH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    doc.text('7. Lab Observations & Instructor Notes', margin + 3.5, notesY + 5.5);
    doc.setDrawColor(226, 232, 240);
    for (let ly = notesY + 13; ly < notesY + notesH - 4; ly += 8) {
      doc.line(margin + 3.5, ly, pageW - margin - 3.5, ly);
    }
  }

  drawFooter(2, 2);

  const fileSlug = (isCustomAlloy ? 'custom_alloy' : materialName).toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const filename = `aerotwin_fd1d_report_${fileSlug}_nx${nx}_r${result.r.toFixed(3)}_t${tEnd.toFixed(2)}.pdf`;
  doc.save(filename);
  return filename;
}
