"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  displayDistanceUnits,
  displayRadiusUnits,
  sampleOrbit,
  type ScaleMode,
  type SolarSnapshot,
  type Vec3,
} from "@/lib/solar";
import { BELT_INNER_AU, BELT_OUTER_AU, SOLAR_FACTS, SOLAR_ORDER, type SolarBodyId } from "@/lib/solarFacts";

export type SolarSceneStatus =
  | { phase: "loading" }
  | { phase: "ready"; detail: string }
  | { phase: "error"; message: string };

export type ViewCommand = "sun" | "earth" | "system";

type Props = {
  /** Positions for the selected instant (recomputed by the screen when time changes). */
  snapshot: SolarSnapshot;
  selected: SolarBodyId | null;
  scale: ScaleMode;
  lowQuality: boolean;
  reducedMotion: boolean;
  command: { id: number; kind: ViewCommand } | null;
  onSelect: (id: SolarBodyId) => void;
  onStatus: (status: SolarSceneStatus) => void;
  onInteract?: () => void;
};

/* ------------------------------------------------------------------ */
/* Constants                                                            */
/* ------------------------------------------------------------------ */

const DEG = Math.PI / 180;
const FOV_DEG = 42;
const TAN_HALF_FOV = Math.tan((FOV_DEG / 2) * DEG);
const RING_TEXTURE = "2k_saturn_ring_alpha.png";
const ORBIT_BUCKET_MS = 5 * 86_400_000; // re-sample the orbit paths every 5 days
const DEFAULT_HALF_WIDTH = 30; // world units visible left/right in the opening view

/** Quality ladder: index 0 = best, 3 = lightest. */
const LEVELS = [
  { label: "High", tex: 2048, belt: 1600, stars: 650, segs: 48, dpr: 2, ambient: 0.09 },
  { label: "Medium", tex: 1024, belt: 900, stars: 450, segs: 32, dpr: 1.5, ambient: 0.07 },
  { label: "Low", tex: 512, belt: 450, stars: 220, segs: 24, dpr: 1, ambient: 0 },
  { label: "Minimum", tex: 256, belt: 200, stars: 0, segs: 16, dpr: 1, ambient: 0 },
] as const;

type BodyNode = {
  id: SolarBodyId;
  group: THREE.Group;
  tilt: THREE.Group;
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.Material>;
  material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
  radius: number;
  world: THREE.Vector3;
  label: HTMLDivElement;
  image: HTMLImageElement | null;
  imageFailed: boolean;
};

type OrbitLine = {
  id: SolarBodyId;
  line: THREE.LineLoop<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  samples: Vec3[];
  bucket: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function lengthOf(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

/** Ecliptic J2000 (AU) → three.js world direction (x, z, −y) × `units`. */
function mapToWorld(v: Vec3, units: number, out: THREE.Vector3): THREE.Vector3 {
  const len = lengthOf(v) || 1;
  const s = units / len;
  return out.set(v.x * s, v.z * s, -v.y * s);
}

/** Drawn radial glow, made once in a small canvas (a drawn element, not data). */
function makeGlowTexture(inner: string, mid: string, size = 256): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.22, mid);
    g.addColorStop(0.55, "rgba(255, 190, 100, 0.10)");
    g.addColorStop(1, "rgba(255, 160, 60, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

type Api = {
  sync: (snapshot: SolarSnapshot, selected: SolarBodyId | null, scale: ScaleMode) => void;
  setLowQuality: (low: boolean) => void;
  setReducedMotion: (value: boolean) => void;
  command: (kind: ViewCommand) => void;
};

/**
 * The 3D Solar System scene. Loaded only when the Solar System tab opens.
 *
 * Everything that carries a position — planets, Moon, Pluto, orbit lines — is
 * computed from astronomy-engine in lib/solar.ts for the instant passed in.
 * The Sun's glow, the star field and the asteroid belt are drawn elements and
 * are labelled as such in the screen.
 */
export default function SolarScene({
  snapshot,
  selected,
  scale,
  lowQuality,
  reducedMotion,
  command,
  onSelect,
  onStatus,
  onInteract,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const apiRef = useRef<Api | null>(null);
  const latest = useRef({ snapshot, selected, scale, lowQuality, reducedMotion, onSelect, onStatus, onInteract });
  latest.current = { snapshot, selected, scale, lowQuality, reducedMotion, onSelect, onStatus, onInteract };

  /* ---------- Build the scene once ---------- */
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const report = (status: SolarSceneStatus) => latest.current.onStatus(status);
    report({ phase: "loading" });

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: "high-performance",
        logarithmicDepthBuffer: true,
      });
    } catch {
      report({
        phase: "error",
        message: "This device could not start the 3D view (WebGL is not available). The planet list, time controls and numbers still work.",
      });
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x02040a, 1);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.01, 8000);
    scene.add(camera);

    let viewW = 1;
    let viewH = 1;
    let disposed = false;
    const cleanups: Array<() => void> = [];
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    /* ---------- Lights ---------- */
    const sunLight = new THREE.PointLight(0xfff1dc, 3.6, 0, 0); // decay 0: outer planets stay lit so they remain visible
    sunLight.position.set(0, 0, 0);
    scene.add(sunLight);
    const ambient = new THREE.AmbientLight(0xbfd0ee, 0.09);
    scene.add(ambient);

    /* ---------- Shared geometry and materials ---------- */
    let sphereGeo = track(new THREE.SphereGeometry(1, 48, 32));
    const nodes = {} as Record<SolarBodyId, BodyNode>;
    const labelLayer = document.createElement("div");
    labelLayer.className = "solar-labels";
    labelLayer.setAttribute("aria-hidden", "true");
    wrap.appendChild(labelLayer);
    cleanups.push(() => labelLayer.remove());

    const glowTexture = track(makeGlowTexture("rgba(255, 250, 232, 1)", "rgba(255, 214, 140, 0.55)"));
    const glowMaterial = track(
      new THREE.SpriteMaterial({ map: glowTexture, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.95 }),
    );
    const sunGlow = new THREE.Sprite(glowMaterial);
    scene.add(sunGlow);

    for (const id of SOLAR_ORDER) {
      const facts = SOLAR_FACTS[id];
      const group = new THREE.Group();
      const tilt = new THREE.Group();
      group.add(tilt);
      scene.add(group);

      const material =
        id === "sun"
          ? track(new THREE.MeshBasicMaterial({ color: 0xffcf7a }))
          : track(new THREE.MeshStandardMaterial({ color: new THREE.Color(facts.color), roughness: 0.95, metalness: 0 }));
      const mesh: THREE.Mesh<THREE.SphereGeometry, THREE.Material> = new THREE.Mesh(sphereGeo, material);
      tilt.add(mesh);
      tilt.rotation.z = facts.axialTiltDeg * DEG;

      const label = document.createElement("div");
      label.className = "solar-label";
      const dot = document.createElement("i");
      dot.style.background = facts.color;
      const text = document.createElement("span");
      text.textContent = facts.name;
      const ring = document.createElement("b");
      ring.className = "solar-ring";
      ring.style.borderColor = facts.color;
      label.append(ring, dot, text);
      labelLayer.appendChild(label);

      nodes[id] = {
        id,
        group,
        tilt,
        mesh,
        material,
        radius: 1,
        world: new THREE.Vector3(),
        label,
        image: null,
        imageFailed: !facts.texture,
      };
    }

    /* Saturn's rings: real ring plane (planet's equator), drawn from a ring strip texture. */
    const saturn = nodes.saturn;
    const ringGeo = track(new THREE.RingGeometry(1.24, 2.27, 96, 1));
    {
      // RingGeometry lies in the XY plane with planar UVs; remap U along the radius for the strip texture.
      const pos = ringGeo.attributes.position;
      const uv = ringGeo.attributes.uv;
      for (let i = 0; i < pos.count; i += 1) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const r = Math.hypot(x, y);
        uv.setXY(i, clamp((r - 1.24) / (2.27 - 1.24), 0, 1), 0.5);
      }
      uv.needsUpdate = true;
    }
    const ringMaterial = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 1,
        metalness: 0,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const ringMesh = new THREE.Mesh(ringGeo, ringMaterial);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.visible = false;
    saturn.tilt.add(ringMesh);

    /* ---------- Stars (drawn backdrop, moves with the camera) ---------- */
    let stars: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null = null;
    const buildStars = (count: number) => {
      if (stars) {
        camera.remove(stars);
        stars.geometry.dispose();
        stars.material.dispose();
        stars = null;
      }
      if (count <= 0) return;
      const rng = seeded(7919);
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        const u = rng() * 2 - 1;
        const a = rng() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        positions[i * 3] = 900 * s * Math.cos(a);
        positions[i * 3 + 1] = 900 * u;
        positions[i * 3 + 2] = 900 * s * Math.sin(a);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({ color: 0xc9d3e4, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.7, depthWrite: false });
      stars = new THREE.Points(geo, mat);
      stars.frustumCulled = false;
      camera.add(stars);
    };

    /* ---------- Asteroid belt (a representation, not every asteroid) ---------- */
    let belt: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null = null;
    const beltMaterial = track(new THREE.PointsMaterial({ color: 0xa89883, size: 0.32, sizeAttenuation: true, transparent: true, opacity: 0.72, depthWrite: false }));
    const mapDistance = (au: number, mode: ScaleMode): number => displayDistanceUnits("earth", au, mode);
    const buildBelt = (count: number, mode: ScaleMode) => {
      if (belt) {
        scene.remove(belt);
        belt.geometry.dispose();
        belt = null;
      }
      if (count <= 0) return;
      const rng = seeded(4242);
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        const au = BELT_INNER_AU + rng() * (BELT_OUTER_AU - BELT_INNER_AU);
        const angle = rng() * Math.PI * 2;
        const r = mapDistance(au, mode);
        const y = (rng() - 0.5) * r * 0.05;
        positions[i * 3] = r * Math.cos(angle);
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = -r * Math.sin(angle);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      belt = new THREE.Points(geo, beltMaterial);
      belt.frustumCulled = false;
      scene.add(belt);
    };

    /* ---------- Orbit lines ---------- */
    const orbits = {} as Record<SolarBodyId, OrbitLine>;
    for (const id of SOLAR_ORDER) {
      if (id === "sun") continue;
      const facts = SOLAR_FACTS[id];
      const material = track(new THREE.LineBasicMaterial({ color: new THREE.Color(facts.color), transparent: true, opacity: 0.32 }));
      const geometry = new THREE.BufferGeometry();
      const line = new THREE.LineLoop(geometry, material);
      line.frustumCulled = false;
      scene.add(line);
      orbits[id] = { id, line, samples: [], bucket: -1 };
    }

    /* ---------- State ---------- */
    let mode: ScaleMode = latest.current.scale;
    let selectedId: SolarBodyId | null = latest.current.selected;
    let autoLevel = 0;
    let userLow = latest.current.lowQuality;
    let reduced = latest.current.reducedMotion;
    let texturesMissing = 0;
    let seamsLoaded = false;
    let firstSync = true;
    let lastSyncTime = -1;
    let ringCache: HTMLImageElement | null = null;
    let lowStreak = 0;

    const view = { theta: 0.62, phi: 1.02, dist: 150, target: new THREE.Vector3() };
    const goal = { theta: 0.62, phi: 1.02, dist: 150, target: new THREE.Vector3() };
    let targetBody: SolarBodyId | "origin" = "origin";
    let viewMode: "default" | "system" = "default";

    const scratch = new THREE.Vector3();
    const scratch2 = new THREE.Vector3();

    /* ---------- Scale helpers that need the current viewport ---------- */
    const aspect = () => viewW / Math.max(1, viewH);
    const defaultDist = () => {
      // Shows the inner planets and the Sun comfortably on a phone held upright.
      return DEFAULT_HALF_WIDTH / (TAN_HALF_FOV * Math.min(1, Math.max(0.35, aspect())));
    };
    const wholeSystemDist = () => {
      const pluto = latest.current.snapshot.bodies.pluto;
      const outer = displayDistanceUnits("pluto", pluto.distanceFromSunKm / 149597870.7, mode) + displayRadiusUnits("pluto", mode) + 4;
      const halfAngle = Math.atan(TAN_HALF_FOV * Math.min(1, aspect()));
      return (outer / Math.sin(halfAngle)) * 1.06;
    };
    const focusDist = (id: SolarBodyId) => {
      const r = displayRadiusUnits(id, mode);
      return Math.max(r * 5, id === "sun" ? 6 : 0.9);
    };
    const minDist = () => {
      if (targetBody === "origin" || targetBody === "sun") return 0.4;
      return Math.max(nodes[targetBody].radius * 1.35, 0.0004);
    };
    const maxDist = () => 8000;
    const clampZoom = (value: number) => clamp(value, minDist(), maxDist());

    /* ---------- Positions and sizes ---------- */
    const updateRadii = () => {
      for (const id of SOLAR_ORDER) {
        const r = displayRadiusUnits(id, mode);
        nodes[id].radius = r;
        nodes[id].mesh.scale.setScalar(r);
      }
      sunGlow.scale.setScalar(Math.max(nodes.sun.radius * 7.5, 0.01));
    };

    const bodyWorld = (id: SolarBodyId, snap: SolarSnapshot, out: THREE.Vector3): THREE.Vector3 => {
      const bodies = snap.bodies;
      if (id === "sun") return out.set(0, 0, 0);
      if (id === "moon") {
        const rel = bodies.moon.relAu;
        const au = lengthOf(rel);
        mapToWorld(rel, displayDistanceUnits("moon", au, mode), out);
        const earthAu = lengthOf(bodies.earth.helioAu);
        mapToWorld(bodies.earth.helioAu, displayDistanceUnits("earth", earthAu, mode), scratch2);
        return out.add(scratch2);
      }
      const helio = bodies[id].helioAu;
      const au = lengthOf(helio);
      return mapToWorld(helio, displayDistanceUnits(id, au, mode), out);
    };

    const updatePositions = (snap: SolarSnapshot) => {
      for (const id of SOLAR_ORDER) {
        bodyWorld(id, snap, nodes[id].world);
        nodes[id].group.position.copy(nodes[id].world);
      }
      sunGlow.position.set(0, 0, 0);
      if (orbits.moon) orbits.moon.line.position.copy(nodes.earth.world);
    };

    /* ---------- Orbit geometry ---------- */
    const refreshOrbits = (timeMs: number, force = false) => {
      const bucket = Math.floor(timeMs / ORBIT_BUCKET_MS);
      for (const id of SOLAR_ORDER) {
        if (id === "sun") continue;
        const orbit = orbits[id];
        if (force || orbit.bucket !== bucket || orbit.samples.length === 0) {
          const segments = id === "moon" ? 72 : id === "mercury" || id === "venus" || id === "earth" || id === "mars" ? 128 : 96;
          orbit.samples = sampleOrbit(id, bucket * ORBIT_BUCKET_MS, segments);
          orbit.bucket = bucket;
        }
        const count = orbit.samples.length;
        let attr = orbit.line.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
        if (!attr || attr.count !== count) {
          orbit.line.geometry.dispose();
          orbit.line.geometry = new THREE.BufferGeometry();
          orbit.line.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
          attr = orbit.line.geometry.getAttribute("position") as THREE.BufferAttribute;
        }
        const array = attr.array as Float32Array;
        for (let i = 0; i < count; i += 1) {
          const p = orbit.samples[i];
          const au = lengthOf(p);
          mapToWorld(p, displayDistanceUnits(id, au, mode), scratch);
          array[i * 3] = scratch.x;
          array[i * 3 + 1] = scratch.y;
          array[i * 3 + 2] = scratch.z;
        }
        attr.needsUpdate = true;
        orbit.line.geometry.computeBoundingSphere();
      }
      if (orbits.moon) orbits.moon.line.position.copy(nodes.earth.world);
      applyOrbitHighlight();
    };

    const applyOrbitHighlight = () => {
      for (const id of SOLAR_ORDER) {
        if (id === "sun") continue;
        const orbit = orbits[id];
        const active = id === selectedId || (selectedId === "moon" && id === "earth");
        orbit.line.material.opacity = active ? 0.85 : 0.3;
      }
    };

    /* ---------- Textures ---------- */
    const makeTexture = (img: HTMLImageElement, w: number, h: number): THREE.CanvasTexture => {
      const c = document.createElement("canvas");
      c.width = Math.max(2, Math.round(w));
      c.height = Math.max(2, Math.round(h));
      const ctx = c.getContext("2d");
      if (ctx) ctx.drawImage(img, 0, 0, c.width, c.height);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.anisotropy = 1;
      return tex;
    };

    const loadImages = () => {
      for (const id of SOLAR_ORDER) {
        const facts = SOLAR_FACTS[id];
        if (!facts.texture) continue;
        const node = nodes[id];
        const img = new Image();
        img.decoding = "async";
        img.onload = () => {
          if (disposed) return;
          node.image = img;
          node.imageFailed = false;
          applyTextures();
        };
        img.onerror = () => {
          if (disposed) return;
          node.imageFailed = true;
          texturesMissing += 1;
          reportReady();
        };
        img.src = `/textures/${facts.texture}`;
      }
      const ringImg = new Image();
      ringImg.decoding = "async";
      ringImg.onload = () => {
        if (disposed) return;
        seamsLoaded = true;
        applyTextures();
      };
      ringImg.onerror = () => {
        if (disposed) return;
        texturesMissing += 1;
        reportReady();
      };
      ringImg.src = `/textures/${RING_TEXTURE}`;
      ringCache = ringImg;
    };

    const applyTextures = () => {
      const level = effectiveLevel();
      const size = LEVELS[level].tex;
      for (const id of SOLAR_ORDER) {
        const node = nodes[id];
        const material = node.material;
        if (material instanceof THREE.MeshStandardMaterial) {
          if (node.image) {
            const tex = makeTexture(node.image, size, size / 2);
            if (material.map) material.map.dispose();
            material.map = tex;
            material.color.set(0xffffff);
            material.needsUpdate = true;
          } else if (material.map) {
            material.map.dispose();
            material.map = null;
            material.color.set(SOLAR_FACTS[id].color);
            material.needsUpdate = true;
          }
        }
      }
      if (seamsLoaded && ringCache) {
        const tex = makeTexture(ringCache, size, Math.max(8, (size * ringCache.naturalHeight) / ringCache.naturalWidth));
        if (ringMaterial.map) ringMaterial.map.dispose();
        ringMaterial.map = tex;
        ringMaterial.needsUpdate = true;
        ringMesh.visible = true;
      }
    };

    /* ---------- Quality ---------- */
    const effectiveLevel = () => (userLow ? Math.max(2, autoLevel) : autoLevel);
    const reportReady = () => {
      const level = LEVELS[effectiveLevel()].label;
      const extra = texturesMissing > 0 ? ` · ${texturesMissing} texture${texturesMissing > 1 ? "s" : ""} missing` : "";
      report({ phase: "ready", detail: `Quality: ${level}${userLow ? " (low quality on)" : ""}${extra}` });
    };
    const applyQuality = () => {
      const level = effectiveLevel();
      const q = LEVELS[level];
      applyTextures();
      buildBelt(q.belt, mode);
      buildStars(q.stars);
      ambient.intensity = q.ambient;
      sunLight.intensity = q.ambient > 0 ? 3.6 : 3.9;
      const segs = q.segs;
      if (sphereGeo.parameters.widthSegments !== segs) {
        const next = track(new THREE.SphereGeometry(1, segs, Math.round(segs * 0.66)));
        for (const id of SOLAR_ORDER) {
          nodes[id].mesh.geometry = next;
          nodes[id].mesh.scale.setScalar(nodes[id].radius);
        }
        sphereGeo.dispose();
        sphereGeo = next;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.dpr));
      resize();
      reportReady();
    };

    /* ---------- Resize ---------- */
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      viewW = Math.max(1, Math.round(rect.width));
      viewH = Math.max(1, Math.round(rect.height));
      renderer.setSize(viewW, viewH, false);
      camera.aspect = viewW / viewH;
      camera.updateProjectionMatrix();
    };

    /* ---------- Focus and view commands ---------- */
    let lastFocusChange = 0;
    const goTo = (target: SolarBodyId | "origin", modeName: "default" | "system" = "default") => {
      targetBody = target;
      viewMode = modeName;
      if (target === "origin") {
        goal.dist = modeName === "system" ? wholeSystemDist() : defaultDist();
      } else {
        goal.dist = focusDist(target);
      }
      lastFocusChange = performance.now();
    };

    const syncSelection = () => {
      for (const id of SOLAR_ORDER) {
        nodes[id].label.classList.toggle("is-selected", id === selectedId);
      }
      applyOrbitHighlight();
    };

    /* ---------- Pointer control ---------- */
    const pointers = new Map<number, { x: number; y: number }>();
    let drag: { x: number; y: number; time: number; moved: boolean } | null = null;
    let pinchDistance = 0;

    const noteInteraction = () => {
      latest.current.onInteract?.();
    };

    const project = (world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => {
      out.copy(world).project(camera);
      return out;
    };

    const pixelRadius = (node: BodyNode): number => {
      const dist = camera.position.distanceTo(node.world);
      if (dist <= 0) return 0;
      return (node.radius / dist) * (viewH / 2) / TAN_HALF_FOV;
    };

    const pick = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      let best: SolarBodyId | null = null;
      let bestScore = Infinity;
      for (const id of SOLAR_ORDER) {
        const node = nodes[id];
        project(node.world, scratch);
        if (scratch.z >= 1 || scratch.z <= -1) continue;
        const sx = (scratch.x * 0.5 + 0.5) * viewW;
        const sy = (-scratch.y * 0.5 + 0.5) * viewH;
        if (sx < -40 || sx > viewW + 40 || sy < -40 || sy > viewH + 40) continue;
        const r = Math.min(pixelRadius(node), 90);
        const d = Math.hypot(sx - x, sy - y);
        const score = d - r;
        const limit = Math.max(r + 14, 26);
        if (d <= limit && score < bestScore) {
          bestScore = score;
          best = id;
        }
      }
      if (best) {
        noteInteraction();
        latest.current.onSelect(best);
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      canvas.setPointerCapture?.(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 1) {
        drag = { x: event.clientX, y: event.clientY, time: performance.now(), moved: false };
      } else if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
        if (drag) drag.moved = true;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const prev = pointers.get(event.pointerId);
      if (!prev) return;
      const cur = { x: event.clientX, y: event.clientY };
      pointers.set(event.pointerId, cur);
      if (pointers.size === 1 && drag) {
        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;
        if (!drag.moved && Math.hypot(cur.x - drag.x, cur.y - drag.y) > 6) {
          drag.moved = true;
          noteInteraction();
        }
        if (drag.moved) {
          goal.theta -= dx * 0.0065;
          goal.phi = clamp(goal.phi - dy * 0.0065, 0.1, Math.PI - 0.1);
        }
      } else if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDistance > 0 && d > 0) {
          goal.dist = clampZoom(goal.dist * (pinchDistance / d));
          noteInteraction();
        }
        pinchDistance = d;
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const wasSingle = pointers.size === 1;
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinchDistance = 0;
      if (drag && wasSingle) {
        const d = drag;
        drag = null;
        if (!d.moved && performance.now() - d.time < 450) pick(event.clientX, event.clientY);
      }
      if (pointers.size === 0) drag = null;
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      noteInteraction();
      goal.dist = clampZoom(goal.dist * Math.exp(event.deltaY * 0.0012));
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    cleanups.push(() => {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
    });

    /* ---------- Public API ---------- */
    apiRef.current = {
      sync: (snap, sel, sc) => {
        const scaleChanged = sc !== mode;
        const timeChanged = snap.timeMs !== lastSyncTime;
        const selectionChanged = sel !== selectedId;
        const wasFirst = firstSync;
        firstSync = false;
        selectedId = sel;
        lastSyncTime = snap.timeMs;

        if (wasFirst) {
          mode = sc;
          updateRadii();
          updatePositions(snap);
          refreshOrbits(snap.timeMs, true);
          goTo("origin", "default");
          goal.theta = 0.62;
          goal.phi = 1.02;
          view.theta = goal.theta;
          view.phi = goal.phi;
          view.dist = goal.dist;
          view.target.set(0, 0, 0);
          syncSelection();
          return;
        }

        if (scaleChanged) {
          mode = sc;
          updateRadii();
          updatePositions(snap);
          refreshOrbits(snap.timeMs, true);
          if (belt) buildBelt(LEVELS[effectiveLevel()].belt, mode);
          if (targetBody === "origin") goal.dist = viewMode === "system" ? wholeSystemDist() : defaultDist();
          else goal.dist = focusDist(targetBody);
        } else if (timeChanged) {
          updatePositions(snap);
          refreshOrbits(snap.timeMs);
        }

        if (selectionChanged) {
          syncSelection();
          if (sel) goTo(sel, "default");
          else if (targetBody !== "origin") goTo("origin", "default");
        }
      },
      setLowQuality: (low) => {
        userLow = low;
        autoLevel = 0;
        lowStreak = 0;
        applyQuality();
      },
      setReducedMotion: (value) => {
        reduced = value;
      },
      command: (kind) => {
        if (kind === "sun") goTo("origin", "default");
        else if (kind === "earth") goTo("earth", "default");
        else goTo("origin", "system");
      },
    };

    /* ---------- Start ---------- */
    loadImages();
    updateRadii();
    updatePositions(latest.current.snapshot);
    refreshOrbits(latest.current.snapshot.timeMs, true);
    applyQuality();
    syncSelection();

    const resizeObserver = new ResizeObserver(() => {
      resize();
    });
    resizeObserver.observe(wrap);
    cleanups.push(() => resizeObserver.disconnect());
    resize();

    /* ---------- Per-frame loop ---------- */
    let raf = 0;
    let lastT = 0;
    let elapsed = 0;
    let frames = 0;
    let windowTime = 0;

    const ndc = new THREE.Vector3();
    const camWorld = new THREE.Vector3();

    const tick = (now: number) => {
      raf = window.requestAnimationFrame(tick);
      const raw = lastT ? (now - lastT) / 1000 : 0.016;
      lastT = now;
      if (document.hidden) return;
      const dt = Math.min(0.1, Math.max(0.001, raw));
      elapsed += dt;
      const snap = latest.current.snapshot;

      /* Follow the focused body as time moves. */
      if (targetBody === "origin") goal.target.set(0, 0, 0);
      else goal.target.copy(nodes[targetBody].world);

      /* Smooth camera (instant when reduced motion is on). */
      const k = reduced ? 1 : 1 - Math.exp(-dt * 5.5);
      view.theta += (goal.theta - view.theta) * k;
      view.phi += (goal.phi - view.phi) * k;
      view.dist += (goal.dist - view.dist) * k;
      view.target.lerp(goal.target, k);

      const sinPhi = Math.sin(view.phi);
      camWorld.set(
        view.dist * sinPhi * Math.sin(view.theta),
        view.dist * Math.cos(view.phi),
        view.dist * sinPhi * Math.cos(view.theta),
      );
      camera.position.copy(view.target).add(camWorld);
      camera.up.set(0, 1, 0);
      camera.lookAt(view.target);
      camera.near = Math.max(view.dist * 0.02, 0.00005);
      camera.far = Math.max(4000, view.dist * 80 + 2600);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();

      /* Real rotation periods: spin each body about its tilted axis. */
      for (const id of SOLAR_ORDER) {
        if (id === "sun") continue;
        const hours = SOLAR_FACTS[id].rotationPeriodHours;
        const angle = ((Math.PI * 2 * (snap.timeMs / 3_600_000)) / hours) % (Math.PI * 2);
        nodes[id].mesh.rotation.y = angle;
      }

      /* Labels and finder rings. */
      for (const id of SOLAR_ORDER) {
        const node = nodes[id];
        const label = node.label;
        project(node.world, ndc);
        const onScreen = ndc.z < 1 && ndc.z > -1 && ndc.x > -1.08 && ndc.x < 1.08 && ndc.y > -1.08 && ndc.y < 1.08;
        if (!onScreen) {
          label.style.opacity = "0";
          continue;
        }
        const px = (ndc.x * 0.5 + 0.5) * viewW;
        const py = (-ndc.y * 0.5 + 0.5) * viewH;
        const r = pixelRadius(node);
        const finder = r < 2.2;
        label.style.opacity = "1";
        label.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
        label.classList.toggle("is-finder", finder);
        label.classList.toggle("is-selected", id === selectedId);
      }

      renderer.render(scene, camera);

      /* Adaptive quality: if the frame rate stays low, step down textures, belt, stars and geometry.
         Frames after a long stall (tab switch, snapshot, system pause) are not counted. */
      if (raw < 0.35) {
        frames += 1;
        windowTime += raw;
      }
      if (windowTime >= 1 && elapsed > 3) {
        const fps = frames / windowTime;
        frames = 0;
        windowTime = 0;
        if (!userLow && autoLevel < 3) {
          if (fps < 42) {
            lowStreak += 1;
            if (lowStreak >= 3) {
              lowStreak = 0;
              autoLevel += 1;
              applyQuality();
            }
          } else {
            lowStreak = 0;
          }
        }
      }
    };
    raf = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(raf);
      apiRef.current = null;
      for (const cleanup of cleanups) cleanup();
      // Geometries and materials that are rebuilt over time are not in `disposables`: free the current ones here.
      for (const id of SOLAR_ORDER) {
        if (id === "sun") continue;
        orbits[id].line.geometry.dispose();
      }
      if (belt) belt.geometry.dispose();
      if (stars) {
        stars.geometry.dispose();
        stars.material.dispose();
      }
      for (const item of disposables) {
        try {
          item.dispose();
        } catch {
          /* already gone */
        }
      }
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- Prop sync ---------- */
  useEffect(() => {
    apiRef.current?.sync(snapshot, selected, scale);
  }, [snapshot, selected, scale]);

  useEffect(() => {
    apiRef.current?.setLowQuality(lowQuality);
  }, [lowQuality]);

  useEffect(() => {
    apiRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    if (command) apiRef.current?.command(command.kind);
  }, [command]);

  return (
    <div ref={wrapRef} className="solar-stage">
      <canvas
        ref={canvasRef}
        className="solar-canvas"
        role="img"
        aria-label="3D map of the Solar System: the Sun at the centre with the planets, the Moon and Pluto at their calculated positions for the selected time"
      />
    </div>
  );
}
