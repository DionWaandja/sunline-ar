"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

export type ViewAction = "reset" | "observer";

export type ObserverPoint = { latitude: number; longitude: number; label: string };

export type SceneQuality = "high" | "reduced";

export type SceneStatus =
  | { phase: "loading" }
  | { phase: "ready"; quality: SceneQuality; detail: string }
  | { phase: "error"; message: string };

type Props = {
  /** Selected instant in milliseconds (drives the slow cloud drift). */
  instantMs: number;
  sunSub: { latitude: number; longitude: number };
  moonSub: { latitude: number; longitude: number };
  /** Greenwich apparent sidereal time, degrees: turns the star field with the real Earth rotation. */
  gastDeg: number;
  observer: ObserverPoint;
  /** User choice: low quality (no clouds, lower pixel ratio). */
  lowQuality: boolean;
  reducedMotion: boolean;
  command: { id: number; action: ViewAction } | null;
  onStatus: (status: SceneStatus) => void;
  onInteract?: () => void;
};

/* ------------------------------------------------------------------ */
/* Scene constants (Earth radius = 1 unit)                             */
/* ------------------------------------------------------------------ */

const EARTH_R = 1;
const SUN_DIST = 60;
const MOON_DIST = 14;
const STAR_R = 90;
const CAM_MIN = 1.16;
const CAM_MAX = 40;
const DRIFT_PER_HOUR = 0.004; // cloud layer: about 0.23° per hour faster than the ground

const DEG = Math.PI / 180;

/** Earth-fixed direction of a latitude / longitude (matches SphereGeometry UVs). */
function latLonToVec3(latitude: number, longitude: number, radius: number, out = new THREE.Vector3()): THREE.Vector3 {
  const lat = latitude * DEG;
  const lon = longitude * DEG;
  const c = Math.cos(lat);
  return out.set(radius * c * Math.cos(lon), radius * Math.sin(lat), -radius * c * Math.sin(lon));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function wrapPi(angle: number): number {
  return ((((angle + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** A soft round glow, drawn once into a small canvas texture. */
function makeGlowTexture(inner: string, outer: string, size = 128): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.35, outer);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A small gold ring + dot for the observer marker. */
function makeMarkerTexture(size = 96): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const c = size / 2;
    ctx.strokeStyle = "rgba(242, 214, 162, 0.95)";
    ctx.lineWidth = size * 0.07;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(255, 238, 200, 1)";
    ctx.beginPath();
    ctx.arc(c, c, size * 0.11, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

type Api = {
  reset: () => void;
  focusObserver: () => void;
  setLowQuality: (low: boolean) => void;
};

export default function EarthScene({
  instantMs,
  sunSub,
  moonSub,
  gastDeg,
  observer,
  lowQuality,
  reducedMotion,
  command,
  onStatus,
  onInteract,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sunLabelRef = useRef<HTMLDivElement>(null);
  const moonLabelRef = useRef<HTMLDivElement>(null);
  const youLabelRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<Api | null>(null);
  const latest = useRef({ instantMs, sunSub, moonSub, gastDeg, observer, reducedMotion, onStatus, onInteract });
  latest.current = { instantMs, sunSub, moonSub, gastDeg, observer, reducedMotion, onStatus, onInteract };

  /* ---------- Build the scene once (after the textures arrive) ---------- */
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const report = (status: SceneStatus) => latest.current.onStatus(status);
    report({ phase: "loading" });

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch {
      report({ phase: "error", message: "This device could not start WebGL, so the 3D Earth cannot be shown." });
      return;
    }

    let disposed = false;
    let raf = 0;
    const cleanups: Array<() => void> = [];
    const disposables: Array<{ dispose: () => void }> = [];

    renderer.setClearColor(0x02040a, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const baseDpr = Math.min(window.devicePixelRatio || 1, 2);

    /* ---------- Camera, view state, resize ---------- */
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const camera = new THREE.PerspectiveCamera(38, 1, 0.02, 600);
    const scroll = { theta: 0, phi: 1.1, dist: 3.4, roll: 0 };
    const current = { ...scroll };
    const home = { theta: 0, phi: 1.1, dist: 3.4, roll: 0 };

    const startViewForObserver = () => {
      const o = latest.current.observer;
      const dir = latLonToVec3(clamp(o.latitude, -85, 85), o.longitude, 1);
      home.theta = Math.atan2(dir.x, dir.z);
      home.phi = clamp(Math.acos(clamp(dir.y, -1, 1)) * 0.72 + 0.3, 0.35, Math.PI - 0.35);
      home.dist = 3.4;
      home.roll = 0;
    };
    startViewForObserver();
    Object.assign(scroll, home);
    Object.assign(current, home);

    let viewW = 1;
    let viewH = 1;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      viewW = Math.max(1, Math.round(rect.width));
      viewH = Math.max(1, Math.round(rect.height));
      renderer.setSize(viewW, viewH, false);
      camera.aspect = viewW / viewH;
      camera.updateProjectionMatrix();
    };

    /* ---------- Scene ---------- */
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x02040a);

    const sunDir = new THREE.Vector3(1, 0, 0);
    const moonDir = new THREE.Vector3(0, 1, 0);
    const sunWorld = new THREE.Vector3();
    const moonWorld = new THREE.Vector3();
    const youWorld = new THREE.Vector3();

    /* ---------- Stars (fixed in space; turned by sidereal time each frame) ---------- */
    const starGeo = new THREE.BufferGeometry();
    {
      const count = 2400;
      const positions = new Float32Array(count * 3);
      const colours = new Float32Array(count * 3);
      const rand = seeded(861342);
      for (let i = 0; i < count; i += 1) {
        const z = rand() * 2 - 1;
        const a = rand() * Math.PI * 2;
        const s = Math.sqrt(1 - z * z);
        positions[i * 3] = STAR_R * s * Math.cos(a);
        positions[i * 3 + 1] = STAR_R * z;
        positions[i * 3 + 2] = STAR_R * s * Math.sin(a);
        const warm = rand();
        const b = 0.55 + rand() * 0.45;
        colours[i * 3] = b * (warm > 0.8 ? 1.0 : 0.86);
        colours[i * 3 + 1] = b * (warm > 0.8 ? 0.9 : 0.92);
        colours[i * 3 + 2] = b * (warm > 0.8 ? 0.74 : 1.0);
      }
      starGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      starGeo.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    }
    const starMat = new THREE.PointsMaterial({ size: 0.42, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false });
    const stars = new THREE.Points(starGeo, starMat);
    disposables.push(starGeo, starMat);
    scene.add(stars);

    /* ---------- Sun marker ---------- */
    const sunGroup = new THREE.Group();
    const sunGlowTex = makeGlowTexture("rgba(255, 236, 190, 1)", "rgba(240, 190, 110, 0.35)");
    const sunGlowMat = new THREE.SpriteMaterial({ map: sunGlowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
    const sunGlow = new THREE.Sprite(sunGlowMat);
    sunGlow.scale.setScalar(9);
    const sunCoreGeo = new THREE.SphereGeometry(0.55, 20, 14);
    const sunCoreMat = new THREE.MeshBasicMaterial({ color: 0xffe9c2 });
    const sunCore = new THREE.Mesh(sunCoreGeo, sunCoreMat);
    sunGroup.add(sunGlow, sunCore);
    disposables.push(sunGlowTex, sunGlowMat, sunCoreGeo, sunCoreMat);
    scene.add(sunGroup);

    /* ---------- Sunlight direction line ---------- */
    const rayPositions = new Float32Array(6);
    const rayGeo = new THREE.BufferGeometry();
    rayGeo.setAttribute("position", new THREE.BufferAttribute(rayPositions, 3));
    const rayMat = new THREE.LineBasicMaterial({ color: 0xe8c484, transparent: true, opacity: 0, depthWrite: false });
    const sunRay = new THREE.Line(rayGeo, rayMat);
    disposables.push(rayGeo, rayMat);
    scene.add(sunRay);

    /* ---------- Moon marker ---------- */
    const moonGroup = new THREE.Group();
    const moonGlowTex = makeGlowTexture("rgba(226, 234, 248, 0.9)", "rgba(170, 186, 214, 0.22)");
    const moonGlowMat = new THREE.SpriteMaterial({ map: moonGlowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
    const moonGlow = new THREE.Sprite(moonGlowMat);
    moonGlow.scale.setScalar(3.4);
    const moonCoreGeo = new THREE.SphereGeometry(0.28, 18, 12);
    const moonCoreMat = new THREE.MeshBasicMaterial({ color: 0xdbe4f2 });
    const moonCore = new THREE.Mesh(moonCoreGeo, moonCoreMat);
    moonGroup.add(moonGlow, moonCore);
    disposables.push(moonGlowTex, moonGlowMat, moonCoreGeo, moonCoreMat);
    scene.add(moonGroup);

    /* ---------- Observer marker: ground ring, pin and dot ---------- */
    const markerGroup = new THREE.Group();
    const markerTex = makeMarkerTexture();
    const markerMat = new THREE.SpriteMaterial({ map: markerTex, transparent: true, depthWrite: false, depthTest: true });
    const markerSprite = new THREE.Sprite(markerMat);
    markerSprite.scale.setScalar(0.095);
    const pinLen = 0.085;
    const pinGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, pinLen, 0)]);
    const pinMat = new THREE.LineBasicMaterial({ color: 0xf2d6a2, transparent: true, opacity: 0.75, depthWrite: false });
    const pin = new THREE.Line(pinGeo, pinMat);
    const pinDotGeo = new THREE.SphereGeometry(0.011, 10, 8);
    const pinDotMat = new THREE.MeshBasicMaterial({ color: 0xfff0d0 });
    const pinDot = new THREE.Mesh(pinDotGeo, pinDotMat);
    pinDot.position.y = pinLen;
    markerGroup.add(pin, pinDot);
    disposables.push(markerTex, markerMat, pinGeo, pinMat, pinDotGeo, pinDotMat);
    scene.add(markerGroup, markerSprite);

    const placeObserver = () => {
      const o = latest.current.observer;
      const pos = latLonToVec3(clamp(o.latitude, -89.9, 89.9), o.longitude, EARTH_R * 1.001);
      markerGroup.position.copy(pos);
      markerGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pos.clone().normalize());
      markerSprite.position.copy(pos).multiplyScalar(1.004);
    };
    placeObserver();

    /* The saved place arrives after the first render. Follow it: move the pin, and re-aim the
       view while the user has not touched the camera yet. */
    let observerKey = "";
    let touched = false;
    const followObserver = () => {
      const o = latest.current.observer;
      const key = `${o.latitude.toFixed(4)},${o.longitude.toFixed(4)}`;
      if (key === observerKey) return;
      observerKey = key;
      placeObserver();
      if (!touched) {
        startViewForObserver();
        scroll.theta += wrapPi(home.theta - scroll.theta);
        scroll.phi = home.phi;
        scroll.dist = home.dist;
        scroll.roll = home.roll;
      }
    };
    followObserver();

    let earthMesh: THREE.Mesh | null = null;
    let cloudsMesh: THREE.Mesh | null = null;
    let autoLevel = 0; // 0 full · 1 clouds off · 2 half resolution · 3 stars off
    let userLow = lowQuality;

    const applyQuality = () => {
      const level = Math.max(autoLevel, userLow ? 1 : 0);
      if (cloudsMesh) cloudsMesh.visible = level < 1;
      renderer.setPixelRatio(level >= 2 ? Math.min(baseDpr, 1) : baseDpr);
      renderer.setSize(viewW, viewH, false);
      stars.visible = level < 3;
      const detail =
        level === 0 ? "Full detail" : level === 1 ? "Clouds off" : level === 2 ? "Clouds off · lower resolution" : "Lights only · lower resolution";
      if (!disposed) report({ phase: "ready", quality: level === 0 ? "high" : "reduced", detail });
    };

    /* ---------- Load textures, then build the Earth ---------- */
    const loader = new THREE.TextureLoader();
    const loadTexture = (url: string) =>
      new Promise<THREE.Texture>((resolve, reject) => {
        loader.load(url, resolve, undefined, () => reject(new Error(url)));
      });

    Promise.all([
      loadTexture("/textures/earth_atmos_2048.jpg"),
      loadTexture("/textures/earth_lights_2048.png"),
      loadTexture("/textures/earth_clouds_1024.png"),
    ])
      .then(([dayTex, nightTex, cloudTex]) => {
        if (disposed) {
          dayTex.dispose();
          nightTex.dispose();
          cloudTex.dispose();
          return;
        }
        const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        dayTex.colorSpace = THREE.SRGBColorSpace;
        nightTex.colorSpace = THREE.SRGBColorSpace;
        cloudTex.colorSpace = THREE.NoColorSpace;
        for (const tex of [dayTex, nightTex, cloudTex]) {
          tex.anisotropy = anisotropy;
          tex.wrapS = THREE.RepeatWrapping;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
        }
        disposables.push(dayTex, nightTex, cloudTex);

        /* Earth surface: day map, night lights, terminator from the real Sun direction, limb rim. */
        const earthMat = new THREE.ShaderMaterial({
          uniforms: {
            uDay: { value: dayTex },
            uNight: { value: nightTex },
            uSunDir: { value: sunDir },
          },
          vertexShader: `
            varying vec2 vUv;
            varying vec3 vNormalW;
            varying vec3 vPosW;
            void main() {
              vUv = uv;
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vPosW = wp.xyz;
              vNormalW = normalize(mat3(modelMatrix) * normal);
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
            uniform sampler2D uDay;
            uniform sampler2D uNight;
            uniform vec3 uSunDir;
            varying vec2 vUv;
            varying vec3 vNormalW;
            varying vec3 vPosW;
            void main() {
              vec3 n = normalize(vNormalW);
              vec3 s = normalize(uSunDir);
              float d = dot(n, s);
              float dayMix = smoothstep(-0.10, 0.16, d);
              vec3 dayCol = texture2D(uDay, vUv).rgb;
              vec3 nightCol = texture2D(uNight, vUv).rgb;
              vec3 lit = dayCol * (0.62 + 0.5 * clamp(d, 0.0, 1.0));
              lit = mix(lit, lit * vec3(1.06, 0.92, 0.8), smoothstep(0.28, 0.0, abs(d)) * 0.45);
              vec3 dark = nightCol * 2.4 + dayCol * 0.01;
              vec3 col = mix(dark, lit, dayMix);
              vec3 viewDir = normalize(cameraPosition - vPosW);
              float rim = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 3.2);
              col += vec3(0.22, 0.42, 0.85) * rim * (0.18 + 0.6 * dayMix);
              col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
              gl_FragColor = vec4(col, 1.0);
            }
          `,
        });
        const earthGeo = new THREE.SphereGeometry(EARTH_R, 96, 64);
        earthMesh = new THREE.Mesh(earthGeo, earthMat);
        scene.add(earthMesh);
        disposables.push(earthGeo, earthMat);

        /* Clouds: slightly faster rotation, white on the day side, gone on the night side. */
        const cloudMat = new THREE.ShaderMaterial({
          uniforms: {
            uCloud: { value: cloudTex },
            uSunDir: { value: sunDir },
          },
          transparent: true,
          depthWrite: false,
          vertexShader: `
            varying vec2 vUv;
            varying vec3 vNormalW;
            void main() {
              vUv = uv;
              vNormalW = normalize(mat3(modelMatrix) * normal);
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            uniform sampler2D uCloud;
            uniform vec3 uSunDir;
            varying vec2 vUv;
            varying vec3 vNormalW;
            void main() {
              vec4 c = texture2D(uCloud, vUv);
              float density = c.a * max(max(c.r, c.g), c.b);
              float alpha = smoothstep(0.04, 0.72, density) * 0.82;
              if (alpha < 0.004) discard;
              vec3 n = normalize(vNormalW);
              float d = dot(n, normalize(uSunDir));
              float dayMix = smoothstep(-0.12, 0.2, d);
              vec3 col = vec3(0.95, 0.97, 1.0) * (0.04 + (0.52 + 0.5 * clamp(d, 0.0, 1.0)) * dayMix);
              col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
              gl_FragColor = vec4(col, alpha);
            }
          `,
        });
        const cloudGeo = new THREE.SphereGeometry(EARTH_R * 1.006, 64, 48);
        cloudsMesh = new THREE.Mesh(cloudGeo, cloudMat);
        cloudsMesh.renderOrder = 1;
        scene.add(cloudsMesh);
        disposables.push(cloudGeo, cloudMat);

        /* Atmosphere: thin blue rim on the sunlit limb. */
        const atmoMat = new THREE.ShaderMaterial({
          uniforms: { uSunDir: { value: sunDir } },
          transparent: true,
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
          depthWrite: false,
          vertexShader: `
            varying vec3 vNormalW;
            varying vec3 vPosW;
            void main() {
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vPosW = wp.xyz;
              vNormalW = normalize(mat3(modelMatrix) * normal);
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
            uniform vec3 uSunDir;
            varying vec3 vNormalW;
            varying vec3 vPosW;
            void main() {
              vec3 n = normalize(vNormalW);
              vec3 viewDir = normalize(cameraPosition - vPosW);
              float intensity = pow(clamp(0.74 - dot(n, viewDir), 0.0, 1.0), 3.4);
              float dayMix = smoothstep(-0.35, 0.35, dot(n, normalize(uSunDir)));
              vec3 col = vec3(0.3, 0.55, 1.0) * intensity * (0.18 + 0.82 * dayMix) * 0.9;
              col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
              gl_FragColor = vec4(col, 1.0);
            }
          `,
        });
        const atmoGeo = new THREE.SphereGeometry(EARTH_R * 1.035, 64, 48);
        const atmosphereMesh = new THREE.Mesh(atmoGeo, atmoMat);
        atmosphereMesh.renderOrder = 2;
        scene.add(atmosphereMesh);
        disposables.push(atmoGeo, atmoMat);

        applyQuality();
      })
      .catch(() => {
        if (disposed) return;
        report({
          phase: "error",
          message: "The Earth textures could not load. Open the Observatory once while online, or try again.",
        });
      });

    /* ---------- Controls ---------- */
    const raycaster = new THREE.Raycaster();
    const pointers = new Map<number, { x: number; y: number }>();
    let pinchDist = 0;
    let pinchAngle = 0;
    let tapStart = { x: 0, y: 0, t: 0, id: -1 };
    let lastTap = { x: 0, y: 0, t: 0 };
    let interacted = false;

    const noteInteraction = () => {
      if (interacted) return;
      interacted = true;
      latest.current.onInteract?.();
    };

    const aimAtDirection = (dir: THREE.Vector3, dist: number) => {
      scroll.theta += wrapPi(Math.atan2(dir.x, dir.z) - scroll.theta);
      scroll.phi = clamp(Math.acos(clamp(dir.y, -1, 1)), 0.12, Math.PI - 0.12);
      scroll.dist = clamp(dist, CAM_MIN, CAM_MAX);
      scroll.roll = 0;
    };

    const focusPoint = (clientX: number, clientY: number) => {
      if (!earthMesh) return;
      const rect = canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(earthMesh, false);
      if (!hits.length) return;
      aimAtDirection(hits[0].point.clone().normalize(), Math.min(scroll.dist, 1.85));
    };

    const onPointerDown = (event: PointerEvent) => {
      touched = true;
      noteInteraction();
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* capture is optional */
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 1) {
        tapStart = { x: event.clientX, y: event.clientY, t: performance.now(), id: event.pointerId };
      } else if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        pinchAngle = Math.atan2(b.y - a.y, b.x - a.x);
        tapStart.id = -1;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const prev = pointers.get(event.pointerId);
      if (!prev) return;
      const dx = event.clientX - prev.x;
      const dy = event.clientY - prev.y;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (pointers.size === 1) {
        if (dx === 0 && dy === 0) return;
        const speed = event.pointerType === "touch" ? 0.0062 : 0.0052;
        scroll.theta -= dx * speed;
        scroll.phi = clamp(scroll.phi - dy * speed, 0.12, Math.PI - 0.12);
      } else if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        if (pinchDist > 0 && dist > 0) {
          scroll.dist = clamp(scroll.dist * (pinchDist / dist), CAM_MIN, CAM_MAX);
          scroll.roll = clamp(scroll.roll + (angle - pinchAngle), -Math.PI, Math.PI);
        }
        pinchDist = dist;
        pinchAngle = angle;
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinchDist = 0;
      if (tapStart.id === event.pointerId) {
        const dt = performance.now() - tapStart.t;
        const moved = Math.hypot(event.clientX - tapStart.x, event.clientY - tapStart.y);
        tapStart.id = -1;
        if (dt < 320 && moved < 12) {
          const now = performance.now();
          const isDouble = now - lastTap.t < 340 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 44;
          if (isDouble) {
            focusPoint(event.clientX, event.clientY);
            lastTap.t = 0;
          } else {
            lastTap = { x: event.clientX, y: event.clientY, t: now };
          }
        }
      }
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      touched = true;
      noteInteraction();
      scroll.dist = clamp(scroll.dist * Math.exp(event.deltaY * 0.0011), CAM_MIN, CAM_MAX);
    };

    const onDoubleClick = (event: MouseEvent) => {
      event.preventDefault();
      focusPoint(event.clientX, event.clientY);
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("dblclick", onDoubleClick);
    cleanups.push(() => {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDoubleClick);
    });

    /* ---------- Public commands ---------- */
    apiRef.current = {
      reset: () => {
        startViewForObserver();
        scroll.theta += wrapPi(home.theta - scroll.theta);
        scroll.phi = home.phi;
        scroll.dist = home.dist;
        scroll.roll = home.roll;
      },
      focusObserver: () => {
        const o = latest.current.observer;
        aimAtDirection(latLonToVec3(clamp(o.latitude, -85, 85), o.longitude, 1), 1.8);
      },
      setLowQuality: (low: boolean) => {
        userLow = low;
        applyQuality();
      },
    };

    const resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(wrap);
    cleanups.push(() => resizeObserver.disconnect());
    resize();

    /* ---------- Per-frame update ---------- */
    const dirScratch = new THREE.Vector3();
    const closestScratch = new THREE.Vector3();
    const upScratch = new THREE.Vector3();
    const quatScratch = new THREE.Quaternion();
    const ndcScratch = new THREE.Vector3();

    /** True when the straight line from the camera to `pos` passes through the Earth. */
    const hiddenByEarth = (camPos: THREE.Vector3, pos: THREE.Vector3): boolean => {
      dirScratch.subVectors(pos, camPos);
      const lenSq = dirScratch.lengthSq();
      if (lenSq <= 1e-9) return false;
      const t = clamp(-camPos.dot(dirScratch) / lenSq, 0, 1);
      closestScratch.copy(camPos).addScaledVector(dirScratch, t);
      return closestScratch.length() < EARTH_R * 0.985 && t < 1;
    };

    const placeLabel = (el: HTMLDivElement | null, pos: THREE.Vector3, camPos: THREE.Vector3, hideBehind: boolean) => {
      if (!el) return;
      ndcScratch.copy(pos).project(camera);
      const visible =
        ndcScratch.z < 1 &&
        ndcScratch.x > -1.08 &&
        ndcScratch.x < 1.08 &&
        ndcScratch.y > -1.08 &&
        ndcScratch.y < 1.08 &&
        !(hideBehind && hiddenByEarth(camPos, pos));
      el.style.opacity = visible ? "1" : "0";
      if (visible) {
        const x = (ndcScratch.x * 0.5 + 0.5) * viewW;
        const y = (-ndcScratch.y * 0.5 + 0.5) * viewH;
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      }
    };

    let lastT = 0;
    let elapsed = 0;
    let frames = 0;
    let windowTime = 0;
    let lowStreak = 0;

    const tick = (now: number) => {
      raf = window.requestAnimationFrame(tick);
      const raw = lastT ? (now - lastT) / 1000 : 0.016;
      lastT = now;
      if (document.hidden) return;
      const dt = Math.min(0.1, Math.max(0.001, raw));
      elapsed += dt;

      const p = latest.current;
      followObserver();

      /* Smooth damping (instant when reduced motion is on). */
      const k = reduced || p.reducedMotion ? 1 : 1 - Math.exp(-dt * 9);
      current.theta += (scroll.theta - current.theta) * k;
      current.phi += (scroll.phi - current.phi) * k;
      current.dist += (scroll.dist - current.dist) * k;
      current.roll += (scroll.roll - current.roll) * k;

      /* Camera on a sphere around the Earth's centre. */
      const sinPhi = Math.sin(current.phi);
      const camPos = dirScratch.set(
        current.dist * sinPhi * Math.sin(current.theta),
        current.dist * Math.cos(current.phi),
        current.dist * sinPhi * Math.cos(current.theta),
      );
      camera.position.copy(closestScratch.set(camPos.x, camPos.y, camPos.z));
      quatScratch.setFromAxisAngle(dirScratch.copy(camPos).normalize(), current.roll);
      upScratch.set(0, 1, 0).applyQuaternion(quatScratch);
      camera.up.copy(upScratch);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();

      /* Real directions from the engine (Earth-fixed frame). */
      latLonToVec3(p.sunSub.latitude, p.sunSub.longitude, 1, sunDir).normalize();
      latLonToVec3(p.moonSub.latitude, p.moonSub.longitude, 1, moonDir).normalize();
      sunWorld.copy(sunDir).multiplyScalar(SUN_DIST);
      moonWorld.copy(moonDir).multiplyScalar(MOON_DIST);
      youWorld.copy(markerGroup.position);

      sunGroup.position.copy(sunWorld);
      moonGroup.position.copy(moonWorld);

      /* A faint line from the Sun toward Earth shows the direction of the sunlight. */
      rayPositions[0] = sunDir.x * SUN_DIST * 0.96;
      rayPositions[1] = sunDir.y * SUN_DIST * 0.96;
      rayPositions[2] = sunDir.z * SUN_DIST * 0.96;
      rayPositions[3] = sunDir.x * EARTH_R * 1.04;
      rayPositions[4] = sunDir.y * EARTH_R * 1.04;
      rayPositions[5] = sunDir.z * EARTH_R * 1.04;
      rayGeo.attributes.position.needsUpdate = true;
      rayMat.opacity = clamp((current.dist - 3.5) / 6, 0, 0.2);

      /* Stars turn with the real rotation of the Earth (sidereal time). */
      stars.rotation.y = -p.gastDeg * DEG;
      stars.visible = autoLevel < 3;

      /* Cloud layer drifts a little faster than the ground; tied to the selected instant. */
      if (cloudsMesh) {
        const hours = p.instantMs / 3_600_000;
        cloudsMesh.rotation.y = (hours * DRIFT_PER_HOUR) % (Math.PI * 2);
      }

      /* Glows only from the front of the Earth. */
      sunGlow.visible = !hiddenByEarth(camera.position, sunWorld);
      moonGlow.visible = !hiddenByEarth(camera.position, moonWorld);

      /* Labels follow their points on screen. */
      placeLabel(sunLabelRef.current, sunWorld, camera.position, true);
      placeLabel(moonLabelRef.current, moonWorld, camera.position, true);
      placeLabel(youLabelRef.current, youWorld, camera.position, false);

      renderer.render(scene, camera);

      /* Adaptive quality: if the frame rate stays low, drop clouds, then resolution, then stars.
         Frames that follow a long stall (tab switch, snapshot, system pause) are not counted. */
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

  /* ---------- Low quality toggle ---------- */
  useEffect(() => {
    apiRef.current?.setLowQuality(lowQuality);
  }, [lowQuality]);

  /* ---------- View commands ---------- */
  useEffect(() => {
    if (!command) return;
    if (command.action === "reset") apiRef.current?.reset();
    else if (command.action === "observer") apiRef.current?.focusObserver();
  }, [command]);

  return (
    <div ref={wrapRef} className="obs-stage">
      <canvas ref={canvasRef} className="obs-canvas" aria-label="3D Earth with the real day and night sides" role="img" />
      <div ref={sunLabelRef} className="obs-label obs-label-sun" aria-hidden="true">
        <i />
        Sun
      </div>
      <div ref={moonLabelRef} className="obs-label obs-label-moon" aria-hidden="true">
        <i />
        Moon
      </div>
      <div ref={youLabelRef} className="obs-label obs-label-you" aria-hidden="true">
        <i />
        <span>You</span>
      </div>
    </div>
  );
}
