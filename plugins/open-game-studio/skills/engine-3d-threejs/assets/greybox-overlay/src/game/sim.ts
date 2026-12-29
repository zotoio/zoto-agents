/**
 * REFERENCE CASE STUDY / TECHNICAL FIXTURE ONLY — not a starter game idea.
 * Replace these placeholder rules immediately with the user's own quick-win core loop
 * (one verb, one goal, one feedback moment) while keeping the decoupled structure.
 *
 * Rules only. This file must never import three, touch the DOM, or read a clock: the same seed and
 * the same inputs always give the same run, so bots can play it in Node and bugs can be replayed.
 */
import { SeededRng } from "../utils/random.ts";
import { SETTINGS as S } from "./settings.ts";

export interface Input {
  steer: number;
}
export interface Block {
  x: number;
  z: number;
  halfWidth: number;
}
export interface Reward {
  x: number;
  z: number;
  taken: boolean;
}
export interface Way {
  x: number;
  z: number;
}
export type SimEvent = { type: "hit" | "reward" | "win" | "lose"; x: number; z: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function buildLevel(seed: number) {
  const rng = new SeededRng(seed);
  const blocks: Block[] = [];
  const rewards: Reward[] = [];
  const ways: Way[] = [];
  let side = rng.next() < 0.5 ? -1 : 1;
  let z = S.firstDangerAt;

  while (z < S.trackLength - 12) {
    const progress = z / S.trackLength;
    // The open gap always moves to the other side, so standing still never clears two rows.
    side = -side;
    const x = side * rng.range(S.wayMin, S.wayMax);
    ways.push({ x, z });

    const left = x - S.gapHalfWidth;
    const right = x + S.gapHalfWidth;
    if (left > -S.halfWidth) {
      blocks.push({ x: (left - S.halfWidth) / 2, z, halfWidth: (left + S.halfWidth) / 2 });
    }
    if (right < S.halfWidth) {
      blocks.push({ x: (right + S.halfWidth) / 2, z, halfWidth: (S.halfWidth - right) / 2 });
    }

    const rowGap = (S.speedStart + (S.speedEnd - S.speedStart) * progress) * S.rowSeconds;
    if (rng.next() < S.rewardChance) {
      // The next gap is on the other side, so a late reward leaves little time to cross back.
      rewards.push({ x: side * rng.range(3.4, 4.1), z: z + rowGap * rng.range(S.rewardEarliest, S.rewardLatest), taken: false });
    }
    z += rowGap;
  }
  return { blocks, rewards, ways };
}

export class Sim {
  readonly seed: number;
  readonly blocks: Block[];
  readonly rewards: Reward[];
  readonly ways: Way[];
  over: "" | "win" | "lose" = "";
  time = 0;
  x = 0;
  z = 0;
  vx = 0;
  speed = S.speedStart;
  health = S.health;
  hits = 0;
  score = 0;
  pause = 0;
  safe = 0;
  readonly events: SimEvent[] = [];

  constructor(seed: number) {
    this.seed = seed;
    const level = buildLevel(seed);
    this.blocks = level.blocks;
    this.rewards = level.rewards;
    this.ways = level.ways;
  }

  step(dt: number, input: Input): void {
    if (this.over) return;
    if (this.pause > 0) {
      this.pause -= dt;
      return;
    }
    this.time += dt;
    this.safe = Math.max(0, this.safe - dt);

    const target = S.speedStart + (S.speedEnd - S.speedStart) * (this.z / S.trackLength);
    this.speed += (target - this.speed) * Math.min(1, dt * 2);
    this.vx += (clamp(input.steer, -1, 1) * S.sideSpeed - this.vx) * (1 - Math.exp(-dt / S.sideResponse));

    const edge = S.halfWidth - S.playerRadius;
    const fromZ = this.z;
    this.x = clamp(this.x + this.vx * dt, -edge, edge);
    this.z += this.speed * dt;

    for (const block of this.blocks) {
      if (block.z <= fromZ || block.z > this.z || this.safe > 0) continue;
      if (Math.abs(block.x - this.x) >= block.halfWidth + S.playerRadius) continue;
      this.hits++;
      this.health--;
      this.safe = S.safeAfterHit;
      this.pause = S.hitPause;
      this.speed *= S.hitSlow;
      this.events.push({ type: "hit", x: this.x, z: block.z });
      if (this.health <= 0) {
        this.over = "lose";
        this.events.push({ type: "lose", x: this.x, z: this.z });
        return;
      }
    }

    for (const reward of this.rewards) {
      if (reward.taken || reward.z <= fromZ || reward.z > this.z) continue;
      if (Math.abs(reward.x - this.x) > S.rewardReach) continue;
      reward.taken = true;
      this.score++;
      this.events.push({ type: "reward", x: reward.x, z: reward.z });
    }

    if (this.z >= S.trackLength) {
      this.over = "win";
      this.events.push({ type: "win", x: this.x, z: this.z });
    }
  }
}

export const createSim = (seed: number): Sim => new Sim(seed);

const steerTo = (sim: Sim, x: number): Input => {
  const d = x - sim.x;
  return { steer: Math.abs(d) < 0.2 ? 0 : Math.sign(d) };
};
const nextWay = (sim: Sim) => sim.ways.find((w) => w.z > sim.z)?.x ?? 0;

/** The three players every greybox needs. `run_bots.mjs` plays them over many seeds. */
export const bots: Record<"idle" | "careful" | "greedy", (sim: Sim) => Input> = {
  idle: () => ({ steer: 0 }),
  careful: (sim) => steerTo(sim, nextWay(sim)),
  greedy: (sim) => {
    const reward = sim.rewards.find((r) => !r.taken && r.z > sim.z);
    const way = sim.ways.find((w) => w.z > sim.z);
    return steerTo(sim, reward && (!way || reward.z < way.z) ? reward.x : (way?.x ?? 0));
  },
};
