/**
 * Seeded tile-level solver: picks the most constrained cell, places a tile, and removes neighbours whose
 * edges no longer match. Runs in Node and in the browser, with no dependencies.
 *
 * This is an original implementation of the "simple tiled" idea popularised by mxgmn/WaveFunctionCollapse
 * (MIT); it contains no code or tiles from that project. Matching edges alone do not make a level playable,
 * so every result is also flood filled and rejected when start and exit are not connected.
 *
 * Tileset: { open: string[], edge?: string, tiles: [{ name, sockets: [north, east, south, west], turns?: 1|2|4, weight? }] }
 *   sockets  edge labels; two tiles may touch when their shared edge has the same label
 *   open     labels the player can walk through
 *   edge     label every outer border must have
 */

const DIRS = [
  { dx: 0, dy: -1, back: 2 },
  { dx: 1, dy: 0, back: 3 },
  { dx: 0, dy: 1, back: 0 },
  { dx: -1, dy: 0, back: 1 },
];

function makeRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function expandTiles(tileset) {
  if (!Array.isArray(tileset?.tiles) || tileset.tiles.length === 0) throw new Error("tileset.tiles must be a non-empty array");
  if (!Array.isArray(tileset.open)) throw new Error("tileset.open must list the walkable edge labels");
  const variants = [];
  for (const tile of tileset.tiles) {
    if (!Array.isArray(tile.sockets) || tile.sockets.length !== 4) throw new Error(`tile "${tile.name}" needs 4 sockets`);
    const turns = tile.turns ?? 1;
    if (![1, 2, 4].includes(turns)) throw new Error(`tile "${tile.name}" turns must be 1, 2 or 4`);
    const weight = tile.weight ?? 1;
    if (!(weight > 0)) throw new Error(`tile "${tile.name}" weight must be above 0`);
    for (let r = 0; r < turns; r++) {
      variants.push({ name: tile.name, turn: r, weight, sockets: [0, 1, 2, 3].map((d) => tile.sockets[(d - r + 4) % 4]) });
    }
  }
  return variants;
}

function solveOnce(variants, width, height, edge, seed) {
  const random = makeRandom(seed);
  const cells = Array.from({ length: width * height }, () => new Set(variants.keys()));
  const queue = [];

  const allowed = (cell, dir) => new Set([...cells[cell]].map((v) => variants[v].sockets[dir]));
  const keepOnly = (cell, test) => {
    const before = cells[cell].size;
    for (const v of cells[cell]) if (!test(variants[v])) cells[cell].delete(v);
    if (cells[cell].size < before) queue.push(cell);
    return cells[cell].size > 0;
  };
  const spread = () => {
    while (queue.length) {
      const cell = queue.pop();
      const x = cell % width;
      const y = (cell - x) / width;
      for (let d = 0; d < 4; d++) {
        const nx = x + DIRS[d].dx;
        const ny = y + DIRS[d].dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const labels = allowed(cell, d);
        if (!keepOnly(ny * width + nx, (t) => labels.has(t.sockets[DIRS[d].back]))) return false;
      }
    }
    return true;
  };

  if (edge !== undefined) {
    for (let cell = 0; cell < cells.length; cell++) {
      const x = cell % width;
      const y = (cell - x) / width;
      const outer = [y === 0, x === width - 1, y === height - 1, x === 0];
      if (outer.some(Boolean) && !keepOnly(cell, (t) => outer.every((is, d) => !is || t.sockets[d] === edge))) return null;
    }
  }
  if (!spread()) return null;

  for (;;) {
    let best = -1;
    let bestSize = Infinity;
    for (let cell = 0; cell < cells.length; cell++) {
      const size = cells[cell].size;
      if (size < 2) continue;
      const score = size + random() * 0.5;
      if (score < bestSize) {
        best = cell;
        bestSize = score;
      }
    }
    if (best < 0) return cells.map((c) => variants[[...c][0]]);
    const options = [...cells[best]];
    let pick = random() * options.reduce((sum, v) => sum + variants[v].weight, 0);
    const chosen = options.find((v) => (pick -= variants[v].weight) <= 0) ?? options.at(-1);
    cells[best] = new Set([chosen]);
    queue.push(best);
    if (!spread()) return null;
  }
}

/** Distance in cells from `start`, or -1 where the player cannot go. */
export function walkDistances(grid, width, height, open, start) {
  const labels = new Set(open);
  const distance = new Array(grid.length).fill(-1);
  distance[start] = 0;
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    const x = cell % width;
    const y = (cell - x) / width;
    for (let d = 0; d < 4; d++) {
      const nx = x + DIRS[d].dx;
      const ny = y + DIRS[d].dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = ny * width + nx;
      if (distance[next] >= 0 || !labels.has(grid[cell].sockets[d])) continue;
      distance[next] = distance[cell] + 1;
      queue.push(next);
    }
  }
  return distance;
}

/**
 * Returns a playable level, or throws after `attempts` tries. Start and exit are the two ends of a long walk
 * inside the largest connected area, and `minReach` is the share of walkable cells that must be in that area.
 */
export function generateLevel(tileset, { width, height, seed = 1, attempts = 200, minReach = 0.8 } = {}) {
  for (const [name, value] of Object.entries({ width, height })) {
    if (!Number.isInteger(value) || value < 2 || value > 256) throw new Error(`${name} must be a whole number from 2 to 256`);
  }
  const variants = expandTiles(tileset);
  const open = new Set(tileset.open);
  let contradictions = 0;
  let unreachable = 0;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const grid = solveOnce(variants, width, height, tileset.edge, (Math.imul(seed, 7919) + attempt) >>> 0);
    if (!grid) {
      contradictions++;
      continue;
    }
    const walkable = grid.flatMap((t, i) => (t.sockets.some((s) => open.has(s)) ? [i] : []));
    let area = [];
    const seen = new Set();
    for (const cell of walkable) {
      if (seen.has(cell)) continue;
      const d = walkDistances(grid, width, height, tileset.open, cell);
      const region = walkable.filter((i) => d[i] >= 0);
      region.forEach((i) => seen.add(i));
      if (region.length > area.length) area = region;
    }
    if (area.length < 2 || area.length < walkable.length * minReach) {
      unreachable++;
      continue;
    }
    const farthest = (from) => {
      const d = walkDistances(grid, width, height, tileset.open, from);
      return area.reduce((best, i) => (d[i] > d[best] ? i : best), from);
    };
    const start = farthest(area[0]);
    const exit = farthest(start);
    const at = (i) => ({ x: i % width, y: Math.floor(i / width) });
    return {
      width,
      height,
      seed,
      attempts: attempt + 1,
      start: at(start),
      exit: at(exit),
      walkLength: walkDistances(grid, width, height, tileset.open, start)[exit],
      reach: Number((area.length / walkable.length).toFixed(3)),
      cells: grid.map(({ name, turn }) => ({ name, turn })),
    };
  }
  throw new Error(
    `no playable level in ${attempts} attempts (${contradictions} contradictions, ${unreachable} disconnected). ` +
      "Add a tile that joins the clashing edges, raise the weight of junctions, or lower minReach."
  );
}
