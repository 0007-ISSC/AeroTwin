import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Pause, Play, RotateCcw } from 'lucide-react';

interface TurbinePartInfo {
  name: string;
  material: string;
  role: string;
}

const PART_INFO: Record<string, TurbinePartInfo> = {
  rotor: {
    name: '12-Blade Axial Rotor',
    material: 'Nickel-alloy Inconel 718',
    role: 'Primary convective energy extraction stage rotating through heated flow.',
  },
  casing: {
    name: 'Split Diffuser Casing',
    material: 'Anodized Titanium Ti-6Al-4V',
    role: 'Contains pressurized gas path and mounts structural flange rings.',
  },
  core: {
    name: 'Thermal Liner Ring',
    material: 'Thermal-barrier Ceramic',
    role: 'Glowing ring mapped to live diffusivity α and heat flux intensity.',
  },
  manifold: {
    name: 'Cooling Fin Manifolds (×4)',
    material: 'Forged Copper-Aluminum',
    role: 'Conductive heat-rejection ribs modeling 1D/2D radial thermal decay.',
  },
  exhaust: {
    name: 'Acoustic Exhaust Cone',
    material: 'Brushed Stainless 316L',
    role: 'Recovers static pressure downstream of the turbine core.',
  },
};

function isSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (!dbg) return false;
    const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)).toLowerCase();
    return renderer.includes('swiftshader') || renderer.includes('llvmpipe') || renderer.includes('software');
  } catch {
    return true;
  }
}

export const Turbine3DView: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [spinning, setSpinning] = useState(true);
  const [heatFlux, setHeatFlux] = useState(0.62);
  const [cutaway, setCutaway] = useState(false);
  const [selectedPart, setSelectedPart] = useState<string>('rotor');
  const [glError, setGlError] = useState<string | null>(null);

  const stateRef = useRef({ spinning: true, heatFlux: 0.62, cutaway: false });
  const resetCamRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    stateRef.current = { spinning, heatFlux, cutaway };
  }, [spinning, heatFlux, cutaway]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const softwareGl = isSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !softwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setGlError('WebGL is unavailable in this browser context.');
      return;
    }

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 540;
    renderer.setPixelRatio(softwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !softwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);
    scene.fog = new THREE.Fog(0x0f172a, 14, 34);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    const initialPos = new THREE.Vector3(6.2, 3.6, 6.8);
    camera.position.copy(initialPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 3.2;
    controls.maxDistance = 18;
    controls.target.set(0, 1.35, 0);
    controls.update();

    resetCamRef.current = () => {
      camera.position.copy(initialPos);
      controls.target.set(0, 1.35, 0);
      controls.update();
    };

    // Lighting: warm key + cool hemisphere + subtle rim
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(7, 9, 6);
    keyLight.castShadow = !softwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 26;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-7, 4, -6);
    scene.add(rimLight);

    // Subtle test-cell floor grid
    const floorGeo = new THREE.CircleGeometry(18, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x111c33,
      roughness: 0.85,
      metalness: 0.15,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(20, 20, 0x334155, 0x1e293b);
    grid.position.y = 0.01;
    scene.add(grid);

    // Materials
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.82,
      roughness: 0.28,
      transparent: true,
      opacity: 1,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.9,
      roughness: 0.22,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      metalness: 0.85,
      roughness: 0.3,
    });
    const sledMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.55,
      roughness: 0.65,
    });
    const thermalMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 1.4,
      roughness: 0.35,
      metalness: 0.2,
    });

    const rig = new THREE.Group();
    scene.add(rig);

    // 1. Base mounting sled
    const sled = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.28, 2.8), sledMat);
    sled.position.y = 0.14;
    sled.castShadow = true;
    sled.receiveShadow = true;
    rig.add(sled);

    // 2. Twin pedestal cradles
    for (const xPos of [-1.25, 1.25]) {
      const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.0, 1.9), sledMat);
      cradle.position.set(xPos, 0.78, 0);
      cradle.castShadow = true;
      rig.add(cradle);
    }

    const axisY = 1.65;
    const interactiveMeshes: THREE.Object3D[] = [];
    const tag = (obj: THREE.Object3D, key: string) => {
      obj.userData.partKey = key;
      interactiveMeshes.push(obj);
    };

    // 3. Outer flanged diffuser casing (cutaway-aware)
    const casingGroup = new THREE.Group();
    casingGroup.position.set(0, axisY, 0);
    const outerShell = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.28, 2.5, 48, 1, true),
      titaniumMat,
    );
    outerShell.rotation.z = Math.PI / 2;
    outerShell.castShadow = true;
    outerShell.material = titaniumMat;
    titaniumMat.side = THREE.DoubleSide;
    tag(outerShell, 'casing');
    casingGroup.add(outerShell);

    // 4. Intake & Exhaust Flange Rings
    for (const xOff of [-1.25, 0, 1.25]) {
      const flange = new THREE.Mesh(
        new THREE.TorusGeometry(xOff === -1.25 ? 1.28 : 1.21, 0.09, 16, 48),
        steelMat,
      );
      flange.position.x = xOff;
      flange.rotation.y = Math.PI / 2;
      flange.castShadow = true;
      tag(flange, 'casing');
      casingGroup.add(flange);
    }
    rig.add(casingGroup);

    // 5. Thermal liner glowing core ring
    const thermalRing = new THREE.Mesh(new THREE.TorusGeometry(1.03, 0.085, 20, 48), thermalMat);
    thermalRing.position.set(-0.08, axisY, 0);
    thermalRing.rotation.y = Math.PI / 2;
    tag(thermalRing, 'core');
    rig.add(thermalRing);

    const thermalGlowLight = new THREE.PointLight(0xf97316, 3.2, 6.5);
    thermalGlowLight.position.set(0, axisY, 0);
    scene.add(thermalGlowLight);

    // 6. Central rotor shaft + hub + 12 contoured blades
    const rotorGroup = new THREE.Group();
    rotorGroup.position.set(0, axisY, 0);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 4.1, 32), steelMat);
    shaft.rotation.z = Math.PI / 2;
    shaft.castShadow = true;
    tag(shaft, 'rotor');
    rotorGroup.add(shaft);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.72, 32), brassMat);
    hub.rotation.z = Math.PI / 2;
    hub.position.x = -0.15;
    tag(hub, 'rotor');
    rotorGroup.add(hub);

    const bladeGeo = new THREE.BoxGeometry(0.22, 0.54, 0.06);
    const bladeCount = 12;
    for (let i = 0; i < bladeCount; i++) {
      const angle = (i / bladeCount) * Math.PI * 2;
      const bladePivot = new THREE.Group();
      bladePivot.rotation.x = angle;
      const blade = new THREE.Mesh(bladeGeo, steelMat);
      blade.position.set(-0.15, 0.76, 0);
      blade.rotation.y = 0.42;
      blade.castShadow = true;
      tag(blade, 'rotor');
      bladePivot.add(blade);
      rotorGroup.add(bladePivot);
    }

    // Secondary compressor stage blades
    const compBladeGeo = new THREE.BoxGeometry(0.14, 0.42, 0.045);
    for (let i = 0; i < 10; i++) {
      const angle = (i / 10) * Math.PI * 2;
      const pivot = new THREE.Group();
      pivot.rotation.x = angle + 0.15;
      const blade = new THREE.Mesh(compBladeGeo, brassMat);
      blade.position.set(-0.85, 0.62, 0);
      blade.rotation.y = -0.35;
      tag(blade, 'rotor');
      pivot.add(blade);
      rotorGroup.add(pivot);
    }
    rig.add(rotorGroup);

    // 7. 4 Cooling fin manifolds
    const finOffsets = [
      { y: axisY + 1.38, z: 0, rot: 0 },
      { y: axisY, z: 1.38, rot: Math.PI / 2 },
      { y: axisY, z: -1.38, rot: Math.PI / 2 },
      { y: axisY - 1.38, z: 0, rot: 0 },
    ];
    finOffsets.forEach((cfg, idx) => {
      if (idx === 3) return; // keep sled clear
      const manifold = new THREE.Group();
      manifold.position.set(0.05, cfg.y, cfg.z);
      manifold.rotation.x = cfg.rot;
      for (let f = -3; f <= 3; f++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.7), brassMat);
        fin.position.x = f * 0.22;
        tag(fin, 'manifold');
        manifold.add(fin);
      }
      rig.add(manifold);
    });

    // 8. Acoustic exhaust cone
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.66, 1.5, 36), steelMat);
    cone.rotation.z = -Math.PI / 2;
    cone.position.set(2.05, axisY, 0);
    cone.castShadow = true;
    tag(cone, 'exhaust');
    rig.add(cone);

    // 9. Intake bellmouth
    const intake = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.28, 0.55, 48, 1, true), steelMat);
    intake.rotation.z = Math.PI / 2;
    intake.position.set(-1.52, axisY, 0);
    tag(intake, 'casing');
    rig.add(intake);

    // Click picking via Raycaster
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const handlePointerDown = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactiveMeshes, false);
      if (hits.length > 0) {
        const key = hits[0].object.userData.partKey as string | undefined;
        if (key && PART_INFO[key]) {
          setSelectedPart(key);
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);

    // ResizeObserver for crisp responsiveness
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 1;
      const h = container.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    const clock = new THREE.Clock();
    const hotColor = new THREE.Color();
    let rafId = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const { spinning: isSpin, heatFlux: flux, cutaway: isCut } = stateRef.current;

      if (isSpin) {
        rotorGroup.rotation.x += dt * (1.2 + flux * 5.2);
      }

      // Smoothly map heat flux to thermal liner glow (cool cyan -> amber -> intense orange-red)
      hotColor.setHSL(THREE.MathUtils.lerp(0.55, 0.03, flux), 0.92, THREE.MathUtils.lerp(0.42, 0.56, flux));
      thermalMat.color.copy(hotColor);
      thermalMat.emissive.copy(hotColor);
      thermalMat.emissiveIntensity = 0.5 + flux * 2.1;
      thermalGlowLight.color.copy(hotColor);
      thermalGlowLight.intensity = 1.2 + flux * 4.5;

      // Cutaway shell opacity
      const targetOpacity = isCut ? 0.24 : 1.0;
      titaniumMat.opacity = THREE.MathUtils.lerp(titaniumMat.opacity, targetOpacity, 0.14);

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      controls.dispose();
      envTarget.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
    };
  }, []);

  const info = PART_INFO[selectedPart] ?? PART_INFO.rotor;

  return (
    <div className="space-y-4">
      <div className="border-b border-slate-200 pb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-slate-500">
            Interactive 3D Assembly
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-1">
            AeroTwin Thermal Turbine Rig
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Drag to orbit, scroll to zoom, and click any component on the rotor assembly to inspect material and thermal function.
          </p>
        </div>
        <div className="text-xs font-mono text-slate-600">
          Selected: <span className="font-semibold text-slate-900">{info.name}</span>
        </div>
      </div>

      {/* Isolated WebGL viewport with collapsible solid dock (no backdrop-filter over canvas) */}
      <div className="relative bg-slate-950 border border-slate-800 rounded-xl h-[560px] overflow-hidden">
        {glError ? (
          <div className="h-full flex items-center justify-center text-sm text-slate-300 p-6">
            {glError}
          </div>
        ) : (
          <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
        )}

        {/* Part inspector card (opaque surface, no backdrop-filter) */}
        <div className="absolute top-3 left-3 w-72 bg-slate-900 border border-slate-700 rounded-lg p-3.5 text-slate-100 pointer-events-auto">
          <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Component Inspector
          </p>
          <p className="text-sm font-semibold text-white mt-0.5">{info.name}</p>
          <p className="text-[11px] font-mono text-amber-300 mt-0.5">{info.material}</p>
          <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">{info.role}</p>
        </div>

        {/* Collapsible bottom dock */}
        <div className="absolute bottom-3 left-3 right-3 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-300">
              Rig Controls · Thermal Flux {(heatFlux * 100).toFixed(0)}%
            </span>
            <button
              onClick={() => setDockOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
            >
              {dockOpen ? 'Hide' : 'Controls'}
              {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            </button>
          </div>
          {dockOpen && (
            <div className="px-4 py-3 flex flex-wrap items-center gap-4">
              <button
                onClick={() => setSpinning((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-600 cursor-pointer"
              >
                {spinning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {spinning ? 'Pause Rotor' : 'Run Rotor'}
              </button>

              <button
                onClick={() => setCutaway((v) => !v)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer ${
                  cutaway
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {cutaway ? 'Cutaway: On' : 'Cutaway: Off'}
              </button>

              <label className="flex items-center gap-3 flex-1 min-w-[200px]">
                <span className="text-xs text-slate-300 whitespace-nowrap">Thermal Flux</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={heatFlux}
                  onChange={(e) => setHeatFlux(Number(e.target.value))}
                  className="lab-slider flex-1"
                />
                <span className="text-xs font-mono-tabular text-amber-300 w-10 text-right">
                  {(heatFlux * 100).toFixed(0)}%
                </span>
              </label>

              <button
                onClick={() => resetCamRef.current?.()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-600 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset View
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
