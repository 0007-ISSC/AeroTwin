import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  Grid,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Thermometer,
  Wind,
} from 'lucide-react';

interface BladeMeshData {
  name: string;
  units: string;
  watertight: boolean;
  vertices: number[][];
  faces: number[][];
  bounds: { min: number[]; max: number[] };
  collocationPoints: number[][];
  outerBoundaryPoints: number[][];
  rootBoundaryPoints: number[][];
}

interface HotspotFrame {
  t: number;
  minK: number;
  meanK: number;
  maxK: number;
  hotspotVertex: number;
  pctAbove973K: number;
  pctAbove1100K: number;
}

interface BladeTempData {
  times: number[];
  tMinK: number;
  tMaxK: number;
  tRootK: number;
  tRampS?: number;
  temperatures: number[][];
  keyframeTimes?: number[];
  vertexResiduals?: number[][];
  vertexFluxMag?: number[][];
  vertexResidualMid?: number[];
  hotspotTimeline?: HotspotFrame[];
}

interface LossPoint {
  epoch: number;
  total: number;
  pde: number;
  bc: number;
  ic: number;
}

interface ResidualBin {
  binStart: number;
  binEnd: number;
  count: number;
}

interface BenchmarkRow {
  label: string;
  relL2: number;
  status: string;
}

interface BladeMetricsData {
  dataSource: string;
  device: string;
  architecture: string;
  epochs: number;
  nCollocation: number;
  nOuterBC: number;
  nRootBC: number;
  nInitial: number;
  nAuditHeldOut: number;
  auditWindow?: string;
  earlyWindowResidualMean?: number;
  rawMinK?: number;
  rawMaxK?: number;
  overshootVertices?: number;
  trainSeconds: number;
  inferenceMsAllFrames: number;
  nFrames: number;
  nVertices: number;
  nFaces?: number;
  checkpoint?: string;
  auditResidual: { mean: number; median: number; p95: number; max: number };
  outerBoundaryMAE_K: number;
  rootBoundaryMAE_K: number;
  residualHistogram: ResidualBin[];
  lossHistory: LossPoint[];
  benchmarks: BenchmarkRow[];
}

interface AlloyPreset {
  id: string;
  name: string;
  limitK: number;
  note: string;
}

const ALLOYS: AlloyPreset[] = [
  { id: 'inconel', name: 'Inconel 718', limitK: 973, note: 'Standard Ni-superalloy creep limit' },
  { id: 'cmsx4', name: 'CMSX-4', limitK: 1100, note: 'Single-crystal turbine blade alloy' },
  { id: 'tbc', name: 'TBC-Coated', limitK: 1180, note: 'Ceramic thermal-barrier coating limit' },
];

type ColormapName = 'inferno' | 'turbo' | 'coolwarm';
type FieldMode = 'temperature' | 'flux';

const COLORMAPS: Record<ColormapName, [number, number, number][]> = {
  inferno: [
    [0.06, 0.03, 0.18],
    [0.32, 0.05, 0.42],
    [0.62, 0.13, 0.38],
    [0.88, 0.32, 0.2],
    [0.98, 0.64, 0.08],
    [0.99, 0.99, 0.64],
  ],
  turbo: [
    [0.19, 0.07, 0.23],
    [0.16, 0.46, 0.93],
    [0.1, 0.8, 0.67],
    [0.63, 0.92, 0.25],
    [0.98, 0.62, 0.15],
    [0.75, 0.12, 0.06],
  ],
  coolwarm: [
    [0.23, 0.3, 0.75],
    [0.4, 0.56, 0.94],
    [0.78, 0.84, 0.93],
    [0.96, 0.75, 0.65],
    [0.89, 0.42, 0.32],
    [0.7, 0.02, 0.15],
  ],
};

function sampleColor(tNorm: number, cmap: ColormapName): [number, number, number] {
  const stops = COLORMAPS[cmap];
  const t = Math.max(0, Math.min(1, tNorm));
  const scaled = t * (stops.length - 1);
  const idx = Math.floor(scaled);
  const next = Math.min(stops.length - 1, idx + 1);
  const frac = scaled - idx;
  return [
    stops[idx][0] + (stops[next][0] - stops[idx][0]) * frac,
    stops[idx][1] + (stops[next][1] - stops[idx][1]) * frac,
    stops[idx][2] + (stops[next][2] - stops[idx][2]) * frac,
  ];
}

function cssGradient(cmap: ColormapName): string {
  const stops = COLORMAPS[cmap].map(([r, g, b], i) => {
    const pct = (i / (COLORMAPS[cmap].length - 1)) * 100;
    return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}) ${pct}%`;
  });
  return `linear-gradient(to top, ${stops.join(', ')})`;
}

// CAD (x chord, y thickness, z span) -> Three.js (x, y-up span, -z)
function toThree(pt: number[], zCenter: number): [number, number, number] {
  return [pt[0], pt[2] - zCenter, -pt[1]];
}

// Interpolate keyframe per-vertex array cleanly at current time t
function interpVertexScalar(
  keyframes: number[][] | undefined,
  keyframeTimes: number[] | undefined,
  t: number,
  vertexIdx: number,
  fallback?: number[],
): number {
  if (!keyframes || !keyframeTimes || keyframes.length === 0 || keyframeTimes.length === 0) {
    return fallback?.[vertexIdx] ?? 0;
  }
  if (t <= keyframeTimes[0]) return keyframes[0][vertexIdx] ?? 0;
  const last = keyframeTimes.length - 1;
  if (t >= keyframeTimes[last]) return keyframes[last][vertexIdx] ?? 0;
  for (let i = 0; i < last; i++) {
    const t0 = keyframeTimes[i];
    const t1 = keyframeTimes[i + 1];
    if (t >= t0 && t <= t1) {
      const w = (t - t0) / Math.max(1e-6, t1 - t0);
      return (keyframes[i][vertexIdx] ?? 0) * (1 - w) + (keyframes[i + 1][vertexIdx] ?? 0) * w;
    }
  }
  return keyframes[0][vertexIdx] ?? 0;
}

export const BladeDigitalTwinView: React.FC = () => {
  const [meshData, setMeshData] = useState<BladeMeshData | null>(null);
  const [tempData, setTempData] = useState<BladeTempData | null>(null);
  const [metrics, setMetrics] = useState<BladeMetricsData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [frameIdx, setFrameIdx] = useState<number>(6);
  const [playing, setPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);
  const [colormap, setColormap] = useState<ColormapName>('inferno');
  const [fieldMode, setFieldMode] = useState<FieldMode>('temperature');
  const [alloyId, setAlloyId] = useState<string>('cmsx4');
  const [showCollocation, setShowCollocation] = useState<boolean>(false);
  const [showWireframe, setShowWireframe] = useState<boolean>(false);
  const [showGasFlow, setShowGasFlow] = useState<boolean>(true);
  const [sliceFrac, setSliceFrac] = useState<number>(1.0);
  const [probeVertex, setProbeVertex] = useState<number>(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const bladeGeoRef = useRef<THREE.BufferGeometry | null>(null);
  const bladeMatRef = useRef<THREE.MeshPhongMaterial | null>(null);
  const wireMeshRef = useRef<THREE.LineSegments | null>(null);
  const pointsGroupRef = useRef<THREE.Group | null>(null);
  const gasGroupRef = useRef<THREE.Group | null>(null);
  const markerRef = useRef<THREE.Mesh | null>(null);
  const hotspotRingRef = useRef<THREE.Mesh | null>(null);
  const clipPlaneRef = useRef<THREE.Plane | null>(null);
  const resetCamRef = useRef<(() => void) | null>(null);
  const gasActiveRef = useRef<boolean>(true);

  useEffect(() => {
    gasActiveRef.current = showGasFlow;
  }, [showGasFlow]);

  useEffect(() => {
    let active = true;
    const base = '/exports/aerotwin_demo';
    Promise.all([
      fetch(`${base}/mesh.json`).then((r) => {
        if (!r.ok) throw new Error(`mesh.json HTTP ${r.status}`);
        return r.json();
      }),
      fetch(`${base}/temperatures.json`).then((r) => {
        if (!r.ok) throw new Error(`temperatures.json HTTP ${r.status}`);
        return r.json();
      }),
      fetch(`${base}/metrics.json`).then((r) => {
        if (!r.ok) throw new Error(`metrics.json HTTP ${r.status}`);
        return r.json();
      }),
    ])
      .then(([m, t, met]) => {
        if (!active) return;
        const td = t as BladeTempData;
        setMeshData(m as BladeMeshData);
        setTempData(td);
        setMetrics(met as BladeMetricsData);
        // Pick ~0.5 s by default to showcase the full root-to-tip thermal gradient
        const idx = td.times.findIndex((val) => val >= 0.5);
        setFrameIdx(idx >= 0 ? idx : Math.min(2, td.times.length - 1));
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load exported PINN data.');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!playing || !tempData) return;
    const intervalMs = Math.max(40, Math.round(130 / speed));
    const id = window.setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % tempData.times.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [playing, speed, tempData]);

  // Build realistic Three.js turbine blade + machined disk platform scene
  useEffect(() => {
    const container = mountRef.current;
    if (!container || !meshData) return;

    const zMin = meshData.bounds.min[2];
    const zMax = meshData.bounds.max[2];
    const zCenter = 0.5 * (zMin + zMax);
    const width = container.clientWidth || 720;
    const height = container.clientHeight || 480;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.localClippingEnabled = true;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090f1d);
    scene.fog = new THREE.Fog(0x090f1d, 6.5, 16);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.05, 50);
    const initialCam = new THREE.Vector3(2.45, 0.85, 2.75);
    camera.position.copy(initialCam);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.4;
    controls.maxDistance = 8.0;
    controls.target.set(0, -0.08, 0);
    controls.update();

    resetCamRef.current = () => {
      camera.position.copy(initialCam);
      controls.target.set(0, -0.08, 0);
      controls.update();
    };

    // Calibrated studio lights: crisp 3D blade contour without washing out thermal colors
    scene.add(new THREE.AmbientLight(0xdce6f5, 0.68));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.72);
    keyLight.position.set(4, 5, 4);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.42);
    rimLight.position.set(-4, 2, -4);
    scene.add(rimLight);
    const warmBounce = new THREE.DirectionalLight(0xfbbf24, 0.22);
    warmBounce.position.set(1, -2, -3);
    scene.add(warmBounce);

    const floorGrid = new THREE.GridHelper(6, 24, 0x1e3a5f, 0x132033);
    floorGrid.position.y = zMin - zCenter - 0.36;
    scene.add(floorGrid);

    // Realistic machined turbine root disk & fir-tree platform pedestal (visual mounting hardware)
    const rootGroup = new THREE.Group();
    const yRoot = zMin - zCenter;
    const metalDark = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.78,
      roughness: 0.32,
    });
    const metalTrim = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.85,
      roughness: 0.24,
    });

    const platform = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.68), metalDark);
    platform.position.set(0, yRoot - 0.04, 0);
    rootGroup.add(platform);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.14, 32), metalTrim);
    neck.position.set(0, yRoot - 0.15, 0);
    rootGroup.add(neck);

    const rotorHub = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.7, 0.14, 48), metalDark);
    rotorHub.position.set(0, yRoot - 0.28, 0);
    rootGroup.add(rotorHub);

    const outerCollar = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.025, 12, 64), metalTrim);
    outerCollar.rotation.x = Math.PI / 2;
    outerCollar.position.set(0, yRoot - 0.215, 0);
    rootGroup.add(outerCollar);

    // 8 radial mounting bolts on the turbine hub
    const boltGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.05, 6);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const bolt = new THREE.Mesh(boltGeo, metalTrim);
      bolt.position.set(Math.cos(ang) * 0.56, yRoot - 0.2, Math.sin(ang) * 0.56);
      rootGroup.add(bolt);
    }
    scene.add(rootGroup);

    // Cross-section clipping plane (slides along blade span Y-axis)
    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), zMax - zCenter + 0.2);
    clipPlaneRef.current = clipPlane;

    // Main physics-driven cambered turbine blade mesh
    const positions = new Float32Array(meshData.vertices.length * 3);
    const colors = new Float32Array(meshData.vertices.length * 3);
    meshData.vertices.forEach((v, i) => {
      const [x, y, z] = toThree(v, zCenter);
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      colors[i * 3] = 0.2;
      colors[i * 3 + 1] = 0.4;
      colors[i * 3 + 2] = 0.85;
    });
    const indices: number[] = [];
    meshData.faces.forEach((f) => indices.push(f[0], f[1], f[2]));

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    bladeGeoRef.current = geo;

    const mat = new THREE.MeshPhongMaterial({
      vertexColors: true,
      specular: new THREE.Color(0x282828),
      shininess: 22,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1.0,
      clippingPlanes: [clipPlane],
    });
    bladeMatRef.current = mat;

    const bladeMesh = new THREE.Mesh(geo, mat);
    scene.add(bladeMesh);

    const wireGeo = new THREE.WireframeGeometry(geo);
    const wireMat = new THREE.LineBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.24,
      clippingPlanes: [clipPlane],
    });
    const wireMesh = new THREE.LineSegments(wireGeo, wireMat);
    wireMesh.visible = false;
    wireMeshRef.current = wireMesh;
    scene.add(wireMesh);

    // Collocation & BC point clouds inside / on blade
    const pointsGroup = new THREE.Group();
    const makeCloud = (pts: number[][], colorHex: number, size: number) => {
      const arr = new Float32Array(pts.length * 3);
      pts.forEach((p, i) => {
        const [x, y, z] = toThree(p, zCenter);
        arr[i * 3] = x;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = z;
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const m = new THREE.PointsMaterial({ color: colorHex, size, transparent: true, opacity: 0.9 });
      return new THREE.Points(g, m);
    };
    pointsGroup.add(makeCloud(meshData.collocationPoints, 0x38bdf8, 0.032));
    pointsGroup.add(makeCloud(meshData.outerBoundaryPoints, 0xfb923c, 0.034));
    pointsGroup.add(makeCloud(meshData.rootBoundaryPoints, 0x3b82f6, 0.038));
    pointsGroup.visible = false;
    pointsGroupRef.current = pointsGroup;
    scene.add(pointsGroup);

    // Animated hot-gas streamline particles sweeping around the blade
    const gasGroup = new THREE.Group();
    const nParticles = 140;
    const gasPos = new Float32Array(nParticles * 3);
    const gasVel = new Float32Array(nParticles);
    for (let i = 0; i < nParticles; i++) {
      gasPos[i * 3] = -1.6 + Math.random() * 3.2;
      gasPos[i * 3 + 1] = (zMin - zCenter) + 0.1 + Math.random() * (zMax - zMin - 0.1);
      gasPos[i * 3 + 2] = (Math.random() - 0.5) * 1.15;
      gasVel[i] = 0.012 + Math.random() * 0.014;
    }
    const gasGeo = new THREE.BufferGeometry();
    gasGeo.setAttribute('position', new THREE.BufferAttribute(gasPos, 3));
    const gasMat = new THREE.PointsMaterial({
      color: 0xfdba74,
      size: 0.03,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const gasPoints = new THREE.Points(gasGeo, gasMat);
    gasGroup.add(gasPoints);
    gasGroupRef.current = gasGroup;
    scene.add(gasGroup);

    // Clicked virtual thermocouple probe marker
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.038, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
    );
    scene.add(marker);
    markerRef.current = marker;

    // Live Hotspot Beacon Ring tracking T_max(t)
    const hotspotRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.011, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.92 }),
    );
    scene.add(hotspotRing);
    hotspotRingRef.current = hotspotRing;

    // Raycaster click-to-probe vertex on blade
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const handleClick = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(bladeMesh);
      if (hits.length > 0) {
        const hitPt = hits[0].point;
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < meshData.vertices.length; i++) {
          const [vx, vy, vz] = toThree(meshData.vertices[i], zCenter);
          const d = (vx - hitPt.x) ** 2 + (vy - hitPt.y) ** 2 + (vz - hitPt.z) ** 2;
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        setProbeVertex(bestIdx);
      }
    };
    renderer.domElement.addEventListener('click', handleClick);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 720;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const tAnim = clock.getElapsedTime();
      controls.update();

      // Gentle hotspot pulse
      if (hotspotRingRef.current) {
        const pulse = 1 + 0.16 * Math.sin(tAnim * 4.5);
        hotspotRingRef.current.scale.set(pulse, pulse, pulse);
        hotspotRingRef.current.lookAt(camera.position);
      }

      // Drift hot-gas streamline particles left-to-right across leading edge
      if (gasActiveRef.current) {
        const posAttr = gasGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < nParticles; i++) {
          let x = posAttr.getX(i) + gasVel[i];
          if (x > 1.6) x = -1.6;
          posAttr.setX(i, x);
        }
        posAttr.needsUpdate = true;
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('click', handleClick);
      controls.dispose();
      geo.dispose();
      mat.dispose();
      wireGeo.dispose();
      wireMat.dispose();
      gasGeo.dispose();
      gasMat.dispose();
      renderer.dispose();
    };
  }, [meshData]);

  // Update vertex heatmap colors (Temperature or |∇T| Fourier flux)
  useEffect(() => {
    const geo = bladeGeoRef.current;
    if (!geo || !tempData || !meshData) return;
    const tCur = tempData.times[frameIdx] ?? 0;
    const frameTemps = tempData.temperatures[frameIdx];
    const colorAttr = geo.getAttribute('color') as THREE.BufferAttribute;
    const spanT = Math.max(1e-6, tempData.tMaxK - tempData.tMinK);

    // Determine flux normalization scale cleanly
    let maxFlux = 1.0;
    if (fieldMode === 'flux' && tempData.vertexFluxMag) {
      maxFlux = Math.max(
        0.1,
        ...meshData.vertices.map((_, i) =>
          interpVertexScalar(tempData.vertexFluxMag, tempData.keyframeTimes, tCur, i),
        ),
      );
    }

    for (let i = 0; i < meshData.vertices.length; i++) {
      const tNorm =
        fieldMode === 'temperature'
          ? (frameTemps[i] - tempData.tMinK) / spanT
          : interpVertexScalar(tempData.vertexFluxMag, tempData.keyframeTimes, tCur, i) / maxFlux;
      const [r, g, b] = sampleColor(tNorm, colormap);
      colorAttr.setXYZ(i, r, g, b);
    }
    colorAttr.needsUpdate = true;

    const zCenter = 0.5 * (meshData.bounds.min[2] + meshData.bounds.max[2]);
    // Move hotspot beacon ring to hottest vertex at current frame
    if (hotspotRingRef.current) {
      let best = 0;
      for (let i = 1; i < frameTemps.length; i++) {
        if (frameTemps[i] > frameTemps[best]) best = i;
      }
      const [hx, hy, hz] = toThree(meshData.vertices[best], zCenter);
      hotspotRingRef.current.position.set(hx, hy, hz);
      const selectedAlloy = ALLOYS.find((a) => a.id === alloyId) ?? ALLOYS[1];
      const hotMat = hotspotRingRef.current.material as THREE.MeshBasicMaterial;
      hotMat.color.setHex(frameTemps[best] >= selectedAlloy.limitK ? 0xef4444 : 0xfbbf24);
    }
  }, [frameIdx, colormap, fieldMode, alloyId, tempData, meshData]);

  // Update visual overlays & cross-section slice height
  useEffect(() => {
    if (bladeMatRef.current) {
      const translucent = showCollocation;
      bladeMatRef.current.opacity = translucent ? 0.28 : 1.0;
      bladeMatRef.current.depthWrite = !translucent;
    }
    if (pointsGroupRef.current) pointsGroupRef.current.visible = showCollocation;
    if (wireMeshRef.current) wireMeshRef.current.visible = showWireframe || showCollocation;
    if (gasGroupRef.current) gasGroupRef.current.visible = showGasFlow;
    if (clipPlaneRef.current && meshData) {
      const zMin = meshData.bounds.min[2];
      const zMax = meshData.bounds.max[2];
      const zCenter = 0.5 * (zMin + zMax);
      const cutY = (zMin - zCenter) + sliceFrac * (zMax - zMin) + (sliceFrac >= 0.99 ? 0.25 : 0);
      clipPlaneRef.current.constant = cutY;
    }
    if (markerRef.current && meshData && meshData.vertices[probeVertex]) {
      const zCenter = 0.5 * (meshData.bounds.min[2] + meshData.bounds.max[2]);
      const [x, y, z] = toThree(meshData.vertices[probeVertex], zCenter);
      markerRef.current.position.set(x, y, z);
    }
  }, [showCollocation, showWireframe, showGasFlow, sliceFrac, probeVertex, meshData]);

  const selectedAlloy = ALLOYS.find((a) => a.id === alloyId) ?? ALLOYS[1];

  const frameStats = useMemo(() => {
    if (!tempData) return null;
    const arr = tempData.temperatures[frameIdx];
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let hotIdx = 0;
    let aboveLimit = 0;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (v < min) min = v;
      if (v > max) {
        max = v;
        hotIdx = i;
      }
      if (v >= selectedAlloy.limitK) aboveLimit++;
      sum += v;
    }
    const pctAbove = (aboveLimit / arr.length) * 100;
    const status =
      max >= selectedAlloy.limitK
        ? 'CRITICAL'
        : max >= selectedAlloy.limitK - 80
          ? 'WARNING'
          : 'SAFE';
    return {
      min,
      max,
      mean: sum / arr.length,
      hotIdx,
      pctAbove,
      status,
      t: tempData.times[frameIdx],
    };
  }, [tempData, frameIdx, selectedAlloy]);

  const currentProbe = useMemo(() => {
    if (!tempData || !meshData) return null;
    const tCur = tempData.times[frameIdx] ?? 0;
    const tempK = tempData.temperatures[frameIdx]?.[probeVertex] ?? 0;
    const residual = interpVertexScalar(
      tempData.vertexResiduals,
      tempData.keyframeTimes,
      tCur,
      probeVertex,
      tempData.vertexResidualMid,
    );
    const flux = interpVertexScalar(
      tempData.vertexFluxMag,
      tempData.keyframeTimes,
      tCur,
      probeVertex,
    );
    return { tCur, tempK, residual, flux, xyz: meshData.vertices[probeVertex] };
  }, [tempData, meshData, frameIdx, probeVertex]);

  const handleExportCsv = () => {
    if (!meshData || !tempData) return;
    const tCur = tempData.times[frameIdx] ?? 0;
    const temps = tempData.temperatures[frameIdx];
    const rows = ['vertex_id,x,y,z,temp_K,pde_residual,flux_mag'];
    for (let i = 0; i < meshData.vertices.length; i++) {
      const [x, y, z] = meshData.vertices[i];
      const r = interpVertexScalar(
        tempData.vertexResiduals,
        tempData.keyframeTimes,
        tCur,
        i,
        tempData.vertexResidualMid,
      );
      const f = interpVertexScalar(tempData.vertexFluxMag, tempData.keyframeTimes, tCur, i);
      rows.push(`${i},${x},${y},${z},${temps[i]},${r.toFixed(5)},${f.toFixed(4)}`);
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aerotwin_blade_t${tCur.toFixed(2)}s.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Virtual thermocouple T(t) curve SVG for clicked vertex
  const probeChart = useMemo(() => {
    if (!tempData) return null;
    const w = 320;
    const h = 112;
    const padL = 38;
    const padR = 10;
    const padT = 10;
    const padB = 22;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    const tMax = tempData.times[tempData.times.length - 1] || 10;
    const yMin = 250;
    const yMax = 1280;
    const xPx = (t: number) => padL + (t / tMax) * pw;
    const yPx = (k: number) => padT + (1 - Math.max(0, Math.min(1, (k - yMin) / (yMax - yMin)))) * ph;
    const path = tempData.times
      .map((t, i) => `${i === 0 ? 'M' : 'L'}${xPx(t).toFixed(1)},${yPx(tempData.temperatures[i][probeVertex]).toFixed(1)}`)
      .join(' ');
    return { w, h, padL, padR, padT, padB, pw, ph, xPx, yPx, path, tCur: tempData.times[frameIdx] };
  }, [tempData, probeVertex, frameIdx]);

  // Residual histogram SVG geometry
  const histMax = useMemo(
    () => Math.max(1, ...(metrics?.residualHistogram.map((b) => b.count) ?? [1])),
    [metrics],
  );

  // Loss curve SVG geometry (log10)
  const lossPaths = useMemo(() => {
    if (!metrics || metrics.lossHistory.length === 0) return null;
    const w = 440;
    const h = 165;
    const padL = 46;
    const padR = 14;
    const padT = 12;
    const padB = 26;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    const maxEp = metrics.lossHistory[metrics.lossHistory.length - 1].epoch;
    const allVals = metrics.lossHistory.flatMap((p) => [p.total, p.pde, p.bc, p.ic]).filter((v) => v > 0);
    const minLog = Math.floor(Math.log10(Math.min(...allVals)));
    const maxLog = Math.ceil(Math.log10(Math.max(...allVals)));
    const xPx = (ep: number) => padL + (ep / maxEp) * pw;
    const yPx = (v: number) =>
      padT + (1 - (Math.log10(Math.max(v, 1e-9)) - minLog) / Math.max(1, maxLog - minLog)) * ph;
    const build = (key: keyof LossPoint) =>
      metrics.lossHistory
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${xPx(p.epoch).toFixed(1)},${yPx(p[key]).toFixed(1)}`)
        .join(' ');
    return {
      w,
      h,
      padL,
      padR,
      padT,
      padB,
      pw,
      ph,
      minLog,
      maxLog,
      maxEp,
      total: build('total'),
      pde: build('pde'),
      bc: build('bc'),
      ic: build('ic'),
    };
  }, [metrics]);

  if (error) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-rose-900">
        <h2 className="font-semibold text-base">Failed to load 3D PINN export</h2>
        <p className="text-sm mt-1">{error}</p>
        <p className="text-xs font-mono mt-3">
          Run: <code>python -m aerotwin.export_frontend</code> from <code>sciml/</code>
        </p>
      </div>
    );
  }

  if (!meshData || !tempData || !metrics || !frameStats || !currentProbe) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
        Loading 3D cambered turbine-blade PINN export…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + Honest Scope Tag + Export */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.08em] text-blue-600 font-medium mb-1">
            AeroTwin 3D Digital Twin · {metrics.nVertices} Vertices · {metrics.nFaces ?? meshData.faces.length} Faces
          </p>
          <h1 className="text-2xl lg:text-3xl font-semibold tracking-tight text-slate-900">
            Cambered Turbine Blade Thermal Monitor
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            Real 3D PyTorch PINN conduction solution with a smooth {tempData.tRampS ?? 1.0}s startup ramp,
            machined rotor disk mount, hotspot tracking, and full-window Physics Audit.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV (t={frameStats.t.toFixed(2)}s)
          </button>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
            Synthetic Conduction-Only · Not Navier–Stokes CFD
          </span>
        </div>
      </div>

      {/* Live Thermal Safety Banner */}
      <div
        className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
          frameStats.status === 'CRITICAL'
            ? 'bg-rose-50 border-rose-200 text-rose-900'
            : frameStats.status === 'WARNING'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
        }`}
      >
        <div className="flex items-center gap-2.5 text-sm">
          {frameStats.status === 'SAFE' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span className="font-semibold">{frameStats.status}</span>
          <span>
            Peak blade temperature <strong>{frameStats.max.toFixed(1)} K</strong> vs{' '}
            <strong>{selectedAlloy.name}</strong> safe limit ({selectedAlloy.limitK} K) at{' '}
            <span className="font-mono">{frameStats.t.toFixed(2)} s</span>
          </span>
        </div>
        <span className="text-xs font-mono font-medium">
          {frameStats.pctAbove.toFixed(1)}% of surface ≥ limit
        </span>
      </div>

      {/* Main 3D Interactive Stage + Engineering Control Dock */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* 3D Canvas */}
        <div className="xl:col-span-8 bg-[#090f1d] border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="relative h-[470px]">
            <div ref={mountRef} className="w-full h-full cursor-crosshair" />

            {/* Floating calibrated colorbar */}
            <div className="pointer-events-none absolute right-3.5 top-4 bottom-10 flex items-center gap-2">
              <div className="h-full flex flex-col justify-between text-[10px] font-mono text-slate-100 text-right drop-shadow">
                <span>{fieldMode === 'temperature' ? `${tempData.tMaxK} K` : 'High |∇T|'}</span>
                <span>{fieldMode === 'temperature' ? `${Math.round(0.5 * (tempData.tMaxK + tempData.tMinK))} K` : 'Mid'}</span>
                <span>{fieldMode === 'temperature' ? `${tempData.tMinK} K` : 'Low'}</span>
              </div>
              <div
                className="w-3.5 h-full rounded-sm border border-white/25 shadow"
                style={{ background: cssGradient(colormap) }}
              />
            </div>

            {/* Floating top-left HUD */}
            <div className="pointer-events-none absolute left-3.5 top-3.5 bg-slate-950/75 backdrop-blur-sm border border-white/15 rounded-lg px-3 py-2 text-[11px] font-mono text-slate-200 flex flex-wrap gap-3">
              <span>t = {frameStats.t.toFixed(2)} s</span>
              <span>Min {frameStats.min.toFixed(0)} K</span>
              <span>Mean {frameStats.mean.toFixed(0)} K</span>
              <span className="text-amber-300">Peak {frameStats.max.toFixed(0)} K</span>
            </div>

            {/* Floating bottom hint inside canvas */}
            <div className="pointer-events-none absolute left-3.5 bottom-3 bg-slate-950/70 rounded px-2.5 py-1 text-[10px] font-mono text-slate-300">
              Click blade to probe · Red/amber ring = peak T · Drag to orbit
            </div>
          </div>

          {/* Playback bar */}
          <div className="px-4 py-3 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center gap-3 text-slate-100">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium cursor-pointer shrink-0"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? 'Pause' : 'Play 10s'}
            </button>
            <input
              type="range"
              min={0}
              max={tempData.times.length - 1}
              value={frameIdx}
              onChange={(e) => setFrameIdx(Number(e.target.value))}
              aria-label="Simulation time frame"
              className="flex-1 min-w-[140px] accent-blue-500 cursor-pointer"
            />
            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              aria-label="Playback speed"
              className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono cursor-pointer"
            >
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
            </select>
          </div>
        </div>

        {/* Right Engineering Control Dock */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4 justify-between">
          <div className="space-y-4">
            {/* Field Mode */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Visualized Physics Field</label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setFieldMode('temperature')}
                  className={`px-2 py-1.5 rounded-md text-xs border cursor-pointer ${
                    fieldMode === 'temperature'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Temperature (K)
                </button>
                <button
                  type="button"
                  onClick={() => setFieldMode('flux')}
                  className={`px-2 py-1.5 rounded-md text-xs border cursor-pointer ${
                    fieldMode === 'flux'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Heat Flux |∇T|
                </button>
              </div>
            </div>

            {/* Alloy Preset */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Material Safe Limit</label>
              <select
                value={alloyId}
                onChange={(e) => setAlloyId(e.target.value)}
                aria-label="Blade alloy preset"
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 cursor-pointer"
              >
                {ALLOYS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} — {a.limitK} K ({a.note})
                  </option>
                ))}
              </select>
            </div>

            {/* Colormap */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Colormap</label>
              <div className="flex flex-wrap gap-1.5">
                {(['inferno', 'turbo', 'coolwarm'] as ColormapName[]).map((cm) => (
                  <button
                    key={cm}
                    type="button"
                    onClick={() => setColormap(cm)}
                    className={`flex-1 min-w-[64px] px-2 py-1.5 rounded text-[11px] capitalize border cursor-pointer text-center ${
                      colormap === cm
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {cm}
                  </button>
                ))}
              </div>
            </div>

            {/* Toggles */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setShowCollocation((v) => !v)}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md text-[11px] font-medium border cursor-pointer ${
                  showCollocation
                    ? 'bg-blue-50 text-blue-700 border-blue-300'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                Collocation
              </button>
              <button
                type="button"
                onClick={() => setShowWireframe((v) => !v)}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md text-[11px] font-medium border cursor-pointer ${
                  showWireframe
                    ? 'bg-blue-50 text-blue-700 border-blue-300'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Grid className="w-3.5 h-3.5 shrink-0" />
                Wireframe
              </button>
              <button
                type="button"
                onClick={() => setShowGasFlow((v) => !v)}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md text-[11px] font-medium border cursor-pointer ${
                  showGasFlow
                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Wind className="w-3.5 h-3.5 shrink-0" />
                Gas Flow
              </button>
              <button
                type="button"
                onClick={() => {
                  setSliceFrac(1.0);
                  resetCamRef.current?.();
                }}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md text-[11px] font-medium border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                Reset View
              </button>
            </div>

            {/* Cross-Section Slice */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-700">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Scissors className="w-3.5 h-3.5 text-slate-500" />
                  Span Cutaway Slice
                </span>
                <span className="font-mono text-[11px] text-slate-500">{Math.round(sliceFrac * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.15}
                max={1.0}
                step={0.01}
                value={sliceFrac}
                onChange={(e) => setSliceFrac(Number(e.target.value))}
                aria-label="Span cutaway height"
                className="w-full accent-slate-800 cursor-pointer"
              />
            </div>
          </div>

          {/* Virtual Thermocouple Probe + Sparkline */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Eye className="w-3.5 h-3.5 text-sky-600" />
                Thermocouple Probe · Vertex #{probeVertex}
              </div>
              <button
                type="button"
                onClick={() => setProbeVertex(frameStats.hotIdx)}
                className="text-[10px] font-medium text-rose-700 hover:underline cursor-pointer"
              >
                Jump to Hotspot
              </button>
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px] font-mono text-slate-700">
              <div>T({currentProbe.tCur.toFixed(2)}s): <strong>{currentProbe.tempK.toFixed(1)} K</strong></div>
              <div>|∇T| flux: <strong>{currentProbe.flux.toFixed(3)}</strong></div>
              <div>|PDE res|: <strong>{currentProbe.residual.toFixed(4)}</strong></div>
              <div className="truncate text-slate-500">
                ({currentProbe.xyz[0].toFixed(2)}, {currentProbe.xyz[1].toFixed(2)}, {currentProbe.xyz[2].toFixed(2)})
              </div>
            </div>
            {probeChart && (
              <svg viewBox={`0 0 ${probeChart.w} ${probeChart.h}`} className="w-full h-auto bg-white rounded border border-slate-200">
                <line
                  x1={probeChart.padL}
                  x2={probeChart.w - probeChart.padR}
                  y1={probeChart.yPx(selectedAlloy.limitK)}
                  y2={probeChart.yPx(selectedAlloy.limitK)}
                  stroke="#ef4444"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <text x={probeChart.padL + 3} y={Math.max(10, probeChart.yPx(selectedAlloy.limitK) - 3)} fontSize={8} fill="#b91c1c">
                  {selectedAlloy.name} ({selectedAlloy.limitK} K)
                </text>
                <path d={probeChart.path} fill="none" stroke="#2563eb" strokeWidth={2} />
                <line
                  x1={probeChart.xPx(probeChart.tCur)}
                  x2={probeChart.xPx(probeChart.tCur)}
                  y1={probeChart.padT}
                  y2={probeChart.h - probeChart.padB}
                  stroke="#0f172a"
                  strokeWidth={1}
                  strokeOpacity={0.35}
                />
                <circle
                  cx={probeChart.xPx(probeChart.tCur)}
                  cy={probeChart.yPx(currentProbe.tempK)}
                  r={3.2}
                  fill="#0284c7"
                />
                <text x={4} y={probeChart.yPx(1200) + 3} fontSize={8} fill="#64748b">1200</text>
                <text x={10} y={probeChart.yPx(300) + 3} fontSize={8} fill="#64748b">300</text>
                <text x={probeChart.padL} y={probeChart.h - 6} fontSize={8} fill="#64748b">0s</text>
                <text x={probeChart.w - 22} y={probeChart.h - 6} fontSize={8} fill="#64748b">10s</text>
              </svg>
            )}
          </div>
        </div>
      </div>

      {/* Physics Audit & Efficiency KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            Full-Window Physics Audit
          </div>
          <div className="mt-1 text-2xl font-semibold font-mono text-slate-900">
            {metrics.auditResidual.mean.toFixed(5)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            median {metrics.auditResidual.median.toFixed(5)} · p95 {metrics.auditResidual.p95.toFixed(4)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Thermometer className="w-4 h-4 text-orange-500" />
            Held-Out Boundary MAE
          </div>
          <div className="mt-1 text-2xl font-semibold font-mono text-slate-900">
            {metrics.outerBoundaryMAE_K.toFixed(1)} K
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Root cap MAE: {metrics.rootBoundaryMAE_K.toFixed(1)} K
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Activity className="w-4 h-4 text-blue-600" />
            Inference Speed (41 Frames)
          </div>
          <div className="mt-1 text-2xl font-semibold font-mono text-slate-900">
            {metrics.inferenceMsAllFrames.toFixed(1)} ms
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Train: {metrics.trainSeconds.toFixed(1)} s ({metrics.device.toUpperCase()})
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Layers className="w-4 h-4 text-sky-600" />
            Unclipped Range Check
          </div>
          <div className="mt-1 text-lg font-semibold font-mono text-slate-900">
            {metrics.rawMinK !== undefined ? `${metrics.rawMinK.toFixed(0)}–${metrics.rawMaxK?.toFixed(0)} K` : `${tempData.tMinK}–${tempData.tMaxK} K`}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {metrics.overshootVertices !== undefined
              ? `${metrics.overshootVertices} vertices out-of-range`
              : `${metrics.nCollocation.toLocaleString()} collocation pts`}
          </div>
        </div>
      </div>

      {/* Histogram + Loss Curves */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Held-Out PDE Residual Distribution ({metrics.nAuditHeldOut} Unseen Interior Pts)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {metrics.auditWindow ?? '0.0 – 10.0 s full window'}
            {metrics.earlyWindowResidualMean !== undefined
              ? ` · Early [0–0.5s] mean: ${metrics.earlyWindowResidualMean.toFixed(5)}`
              : ''}
          </p>
          <svg viewBox="0 0 440 165" className="w-full h-auto mt-3">
            {metrics.residualHistogram.map((bin, idx) => {
              const barW = 380 / metrics.residualHistogram.length;
              const bh = (bin.count / histMax) * 116;
              return (
                <rect
                  key={idx}
                  x={42 + idx * barW + 1}
                  y={132 - bh}
                  width={Math.max(2, barW - 3)}
                  height={bh}
                  rx={2}
                  className="fill-blue-600/85"
                />
              );
            })}
            <line x1={40} y1={132} x2={425} y2={132} stroke="#94a3b8" strokeWidth={1} />
            <text x={42} y={148} fontSize={9} fill="#64748b">
              {metrics.residualHistogram[0]?.binStart.toFixed(4)}
            </text>
            <text x={420} y={148} fontSize={9} textAnchor="end" fill="#64748b">
              max {metrics.auditResidual.max.toFixed(4)}
            </text>
            <text x={14} y={24} fontSize={9} fill="#64748b">{histMax}</text>
            <text x={18} y={132} fontSize={9} fill="#64748b">0</text>
          </svg>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            3D PINN Loss Convergence (log₁₀ · {metrics.epochs} Epochs)
          </h2>
          <div className="flex flex-wrap gap-3 text-[11px] mt-0.5 text-slate-600">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-0.5 bg-slate-900 inline-block" />Total</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-0.5 bg-blue-600 inline-block" />PDE</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-0.5 bg-orange-500 inline-block" />BC</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-0.5 bg-emerald-600 inline-block" />IC</span>
          </div>
          {lossPaths && (
            <svg viewBox={`0 0 ${lossPaths.w} ${lossPaths.h}`} className="w-full h-auto mt-3">
              <line x1={lossPaths.padL} y1={lossPaths.padT} x2={lossPaths.padL} y2={lossPaths.h - lossPaths.padB} stroke="#cbd5e1" />
              <line x1={lossPaths.padL} y1={lossPaths.h - lossPaths.padB} x2={lossPaths.w - lossPaths.padR} y2={lossPaths.h - lossPaths.padB} stroke="#cbd5e1" />
              <path d={lossPaths.total} fill="none" stroke="#0f172a" strokeWidth={2} />
              <path d={lossPaths.pde} fill="none" stroke="#2563eb" strokeWidth={1.6} />
              <path d={lossPaths.bc} fill="none" stroke="#f97316" strokeWidth={1.6} />
              <path d={lossPaths.ic} fill="none" stroke="#16a34a" strokeWidth={1.6} />
              <text x={4} y={lossPaths.padT + 8} fontSize={9} fill="#64748b">1e{lossPaths.maxLog}</text>
              <text x={4} y={lossPaths.h - lossPaths.padB} fontSize={9} fill="#64748b">1e{lossPaths.minLog}</text>
              <text x={lossPaths.padL} y={lossPaths.h - 8} fontSize={9} fill="#64748b">1</text>
              <text x={lossPaths.w - lossPaths.padR} y={lossPaths.h - 8} fontSize={9} textAnchor="end" fill="#64748b">
                {lossPaths.maxEp} epochs
              </text>
            </svg>
          )}
        </div>
      </div>

      {/* Verified Benchmarks Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Verified Weeks 1–2 Numerical Benchmarks</h2>
          <span className="text-[11px] font-mono text-slate-500">
            {metrics.architecture} · checkpoint: {metrics.checkpoint ?? 'none'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-5 py-2.5">Experiment</th>
                <th className="px-5 py-2.5">Relative L₂ Error</th>
                <th className="px-5 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {metrics.benchmarks.map((row) => (
                <tr key={row.label} className="hover:bg-slate-50/70">
                  <td className="px-5 py-2.5 font-medium text-slate-800">{row.label}</td>
                  <td className="px-5 py-2.5 font-mono text-slate-700">{row.relL2.toFixed(6)}</td>
                  <td className="px-5 py-2.5">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        row.status === 'PASS'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : row.status === 'Reference'
                            ? 'bg-slate-100 text-slate-700 border border-slate-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
