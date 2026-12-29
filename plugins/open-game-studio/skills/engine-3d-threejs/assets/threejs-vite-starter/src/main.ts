import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import "./styles.css";
import { createAdaptiveQuality } from "./quality/index.ts";
import { SeededRng } from "./utils/random";

const canvas = document.getElementById("game-canvas") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const quality = createAdaptiveQuality({ gameId: "threejs-starter", canvas, mount: document.getElementById("hud") });
quality.applyPixelRatio((ratio) => renderer.setPixelRatio(ratio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = quality.current().budget.shadowMapSize > 0;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f172a);
scene.fog = new THREE.FogExp2(0x0f172a, 0.018);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;
pmrem.dispose();

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(0, 7, 11);
camera.lookAt(0, 0.8, 0);

const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.8);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
sun.position.set(12, 18, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -16;
sun.shadow.camera.right = 16;
sun.shadow.camera.top = 16;
sun.shadow.camera.bottom = -16;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(18, 48),
  new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9, metalness: 0.05 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const hero = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.45, 0.9, 8, 16),
  new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.2 })
);
hero.position.set(0, 0.9, 0);
hero.castShadow = true;
scene.add(hero);

const rng = new SeededRng(42);
const keys = new Set<string>();
window.addEventListener("keydown", (e) => keys.add(e.code));
window.addEventListener("keyup", (e) => keys.delete(e.code));

let elapsed = 0;
let state = "active";
const FIXED_DT = 1 / 60;
let accumulator = 0;
let lastMs = performance.now();

function applyQuality(): void {
  const step = quality.current();
  quality.applyPixelRatio((ratio) => renderer.setPixelRatio(ratio));
  camera.far = 200 * step.budget.farScale;
  camera.updateProjectionMatrix();
  scene.fog = new THREE.FogExp2(0x0f172a, 0.018 * step.budget.fogDensityScale);
  sun.castShadow = step.budget.shadowMapSize >= 512;
  sun.shadow.mapSize.set(step.budget.shadowMapSize, step.budget.shadowMapSize);
}

function stepFixed(dt: number): void {
  elapsed += dt;
  const speed = 6;
  const dx = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
  const dz = (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) - (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0);
  const len = Math.hypot(dx, dz);
  if (len > 0) {
    hero.position.x = THREE.MathUtils.clamp(hero.position.x + (dx / len) * speed * dt, -14, 14);
    hero.position.z = THREE.MathUtils.clamp(hero.position.z + (dz / len) * speed * dt, -14, 14);
  }
  hero.position.y = 0.9 + Math.sin(elapsed * 3) * 0.06;
  camera.lookAt(hero.position.x * 0.35, 0.8, hero.position.z * 0.35);
}

function renderFrame(): void {
  renderer.render(scene, camera);
}

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  quality.applyPixelRatio((ratio) => renderer.setPixelRatio(ratio));
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const params = new URLSearchParams(window.location.search);
const captureMode = params.get("capture") === "1";

(window as unknown as Record<string, unknown>).__GAME_TEST_HOOKS__ = {
  setSeed(seed: number) {
    rng.reseed(seed);
  },
  setState(next: string) {
    state = next;
    renderFrame();
  },
  setQuality(next: string) {
    quality.setOverride(next as typeof quality.override);
    applyQuality();
    renderFrame();
  },
  step(frames = 1) {
    for (let i = 0; i < frames; i++) stepFixed(FIXED_DT);
    renderFrame();
  },
  getDiagnostics() {
    return {
      state,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      elapsed: Number(elapsed.toFixed(2)),
      quality: quality.preset,
      qualityOverride: quality.override,
      targetFps: quality.targetFps,
      fpsPolicy: quality.fpsPolicy,
      viewmodelLod: quality.viewmodelLod,
      pixelRatio: renderer.getPixelRatio(),
    };
  },
};

applyQuality();

if (captureMode) {
  renderFrame();
} else {
  renderer.setAnimationLoop((nowMs) => {
    const dt = Math.min((nowMs - lastMs) / 1000, 0.1);
    lastMs = nowMs;
    const governed = quality.step(dt);
    if (governed.changed) applyQuality();
    accumulator += dt;
    while (accumulator >= FIXED_DT) {
      stepFixed(FIXED_DT);
      accumulator -= FIXED_DT;
    }
    if (governed.present) renderFrame();
  });
}
