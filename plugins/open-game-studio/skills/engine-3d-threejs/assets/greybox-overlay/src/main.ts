import * as THREE from "three";
import "./styles.css";
import { createGreyLook, ROLE, type Look } from "./game/look.ts";
import { SETTINGS as S } from "./game/settings.ts";
import { bots, createSim, type Input, type Sim } from "./game/sim.ts";
import { createAdaptiveQuality } from "./quality/index.ts";
import { disposeObject } from "./utils/dispose.ts";

const STEP = 1 / 60;
const MAX_FRAME = 0.1;
const params = new URLSearchParams(window.location.search);

const canvas = document.getElementById("game-canvas") as HTMLCanvasElement;
const hud = document.getElementById("hud") as HTMLDivElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const qualityMount = document.createElement("div");
qualityMount.id = "quality-mount";
document.body.append(qualityMount);
const quality = createAdaptiveQuality({ gameId: "greybox", canvas, mount: qualityMount });

const scene = new THREE.Scene();
scene.background = new THREE.Color(ROLE.sky);
scene.fog = new THREE.Fog(ROLE.sky, 40, 90);
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7280, 2.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(4, 10, 6);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);

let seed = Number(params.get("seed")) || S.seed;
let sim: Sim;
let look: Look | undefined;
let bot: keyof typeof bots | null = null;
let eventsSeen = 0;

function start(nextSeed: number): void {
  seed = nextSeed;
  if (look) {
    scene.remove(look.root);
    disposeObject(look.root);
  }
  sim = createSim(seed);
  look = createGreyLook(sim);
  scene.add(look.root);
  eventsSeen = 0;
  held.clear();
  render();
}

const held = new Set<string>();
let touchSteer = 0;

function readInput(): Input {
  if (bot) return bots[bot](sim);
  const right = held.has("ArrowRight") || held.has("KeyD") ? 1 : 0;
  const left = held.has("ArrowLeft") || held.has("KeyA") ? 1 : 0;
  return { steer: right - left || touchSteer };
}

window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  if (e.code === "KeyR" || (sim.over && e.code === "Space")) start(seed);
  else held.add(e.code);
});
window.addEventListener("keyup", (e) => held.delete(e.code));
window.addEventListener("blur", () => held.clear());
canvas.addEventListener("pointerdown", (e) => {
  if (sim.over) start(seed);
  else touchSteer = e.clientX < window.innerWidth / 2 ? -1 : 1;
});
for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, () => (touchSteer = 0));

/** Rules report what happened; pictures and sound react here. Stage 4 (feel) hangs its juice on this. */
function handleEvents(): void {
  while (eventsSeen < sim.events.length) eventsSeen++;
}

function render(): void {
  look?.update(sim);
  camera.position.set(sim.x * 0.5, 4.6, -sim.z + 7.5);
  camera.lookAt(sim.x * 0.6, 0.6, -sim.z - 9);
  hud.textContent = sim.over
    ? `${sim.over === "win" ? "Finished" : "Crashed"} with ${sim.score}. Space or tap to retry.`
    : `Health ${sim.health}   Score ${sim.score}`;
  renderer.render(scene, camera);
}

function step(): void {
  sim.step(STEP, readInput());
  handleEvents();
}

function resize(): void {
  const { innerWidth: w, innerHeight: h } = window;
  quality.applyPixelRatio((ratio) => renderer.setPixelRatio(ratio));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 78 : 60;
  camera.far = 200 * quality.current().budget.farScale;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", () => {
  resize();
  render();
});

const hooks = {
  setSeed: (next: number) => start(next),
  setState(next: string) {
    if (next !== "win" && next !== "lose") return start(seed);
    const playedBy = next === "win" ? bots.careful : bots.idle;
    start(seed);
    while (!sim.over) sim.step(STEP, playedBy(sim));
    render();
  },
  step(frames = 1) {
    for (let i = 0; i < frames; i++) step();
    render();
  },
  playBot(name: keyof typeof bots | null) {
    bot = name;
  },
  restart: () => start(seed),
  getDiagnostics: () => ({
    state: sim.over || "active",
    seed,
    time: Number(sim.time.toFixed(2)),
    distance: Number(sim.z.toFixed(1)),
    score: sim.score,
    hits: sim.hits,
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    quality: quality.preset,
    qualityOverride: quality.override,
    targetFps: quality.targetFps,
    fpsPolicy: quality.fpsPolicy,
    viewmodelLod: quality.viewmodelLod,
    pixelRatio: renderer.getPixelRatio(),
  }),
  setQuality: (next: string) => {
    quality.setOverride(next as typeof quality.override);
    resize();
    render();
  },
};
(window as unknown as Record<string, unknown>).__GAME_TEST_HOOKS__ = hooks;

resize();
start(seed);

if (params.get("capture") !== "1") {
  let last = performance.now();
  let owed = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    owed += dt;
    last = now;
    const governed = quality.step(dt);
    if (governed.changed) resize();
    while (owed >= STEP) {
      step();
      owed -= STEP;
    }
    if (governed.present) render();
  });
}
