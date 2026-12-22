// Voxel world: generation (terrain, caves, trees, village, wish stars),
// Minecraft-style light propagation (sky + two coloured block-light channels),
// chunk meshing with per-vertex ambient occlusion and smooth lighting, DDA raycast.
import { Simplex, mulberry32, smooth, clamp } from './noise.js';
import { T, tileUV, VARIANTS, SPIN } from './atlas.js';
import { CONFIG } from './config.js';
import { addClimbs } from './climbs.js';
import { addBorder } from './border.js';

export const W = 192, H = 64, SEA = 14, CH = 32, NCH = W / CH;
export const B = { AIR: 0, SNOW: 1, GRASS: 2, DIRT: 3, STONE: 4, LOG: 5, LEAVES: 6, ICE: 7, PLANKS: 8, LANTERN: 9, CRYSTAL: 10, ROOF: 11, GIFT: 12, COBBLE: 13, DEEP: 14, GRAVEL: 15, OBSIDIAN: 16, BRICK: 17 };
// tiles: [top, side, bottom]; emit: 1 warm, 2 purple; pass: light cost if light can pass (0 = blocks light)
export const BLOCKS = [];
const def = (id, name, tiles, o = {}) => { BLOCKS[id] = { id, name, tiles, emit: 0, level: 0, pass: 0, hard: 1, ...o }; };
def(B.AIR, 'Air', [0, 0, 0], { pass: 1 });
def(B.SNOW, 'Snow', [T.SNOW, T.SNOW, T.SNOW], { hard: .4 });
def(B.GRASS, 'Snowy soil', [T.SNOW, T.SNOW_SIDE, T.DIRT], { hard: .6 });
def(B.DIRT, 'Dirt', [T.DIRT, T.DIRT, T.DIRT], { hard: .6 });
def(B.STONE, 'Stone', [T.STONE, T.STONE, T.STONE], { hard: 1.4 });
def(B.LOG, 'Pine log', [T.LOG_TOP, T.LOG, T.LOG_TOP], { hard: 1 });
def(B.LEAVES, 'Pine needles', [T.LEAVES_TOP, T.LEAVES, T.LEAVES_UNDER], { pass: 2, hard: .3 });
def(B.ICE, 'Packed ice', [T.ICE, T.ICE, T.ICE], { pass: 2, hard: .8 });
def(B.PLANKS, 'Planks', [T.PLANKS, T.PLANKS, T.PLANKS], { hard: .8 });
def(B.LANTERN, 'Lantern', [T.LANTERN_TOP, T.LANTERN, T.LANTERN_TOP], { emit: 1, level: 15, hard: .5 });
def(B.CRYSTAL, 'Wish crystal', [T.CRYSTAL, T.CRYSTAL, T.CRYSTAL], { emit: 2, level: 14, hard: .9 });
def(B.ROOF, 'Roof tiles', [T.ROOF, T.ROOF, T.PLANKS], { hard: .8 });
def(B.GIFT, 'Gift box', [T.GIFT_TOP, T.GIFT, T.GIFT], { hard: .4 });
def(B.COBBLE, 'Cobblestone', [T.COBBLE, T.COBBLE, T.COBBLE], { hard: 1.2 });
def(B.DEEP, 'Deep stone', [T.DEEP, T.DEEP, T.DEEP], { hard: 1.8 });
def(B.GRAVEL, 'Gravel', [T.GRAVEL, T.GRAVEL, T.GRAVEL], { hard: .6 });
def(B.OBSIDIAN, 'Obsidian', [T.OBSIDIAN, T.OBSIDIAN, T.OBSIDIAN], { hard: 3 });
def(B.BRICK, 'Frost bricks', [T.BRICK, T.BRICK, T.BRICK], { hard: 1.2 });

const PASS = new Uint8Array(32), EMIT = new Uint8Array(32), LVL = new Uint8Array(32), RENDER_EMIT = new Uint8Array(32);
BLOCKS.forEach(b => { PASS[b.id] = b.pass; EMIT[b.id] = b.emit; LVL[b.id] = b.level; RENDER_EMIT[b.id] = b.emit ? 1 : 0; });

const UVT = Array.from({ length: 64 }, (_, i) => tileUV(i));

export class World {
  constructor(seed) {
    this.seed = seed;
    const N = W * W * H;
    this.v = new Uint8Array(N);
    this.sky = new Uint8Array(N); this.warm = new Uint8Array(N); this.purp = new Uint8Array(N);
    this.top = new Int16Array(W * W);
    this.stars = []; this.extraLights = []; // {x,y,z,ch,level}
    this.dirty = new Set();
    this.q = new Int32Array(N);
  }
  idx(x, y, z) { return (y * W + z) * W + x; }
  get(x, y, z) {
    if (y < 0) return B.DEEP; if (y >= H) return B.AIR;
    if (x < 0 || z < 0 || x >= W || z >= W) return y <= SEA ? B.ICE : B.AIR;
    return this.v[(y * W + z) * W + x];
  }
  solid(x, y, z) { return this.get(Math.floor(x), Math.floor(y), Math.floor(z)) !== B.AIR; }
  set(x, y, z, b) { if (x < 0 || z < 0 || x >= W || z >= W || y < 0 || y >= H) return; this.v[this.idx(x, y, z)] = b; }
  topAt(x, z) { x = clamp(Math.floor(x), 0, W - 1); z = clamp(Math.floor(z), 0, W - 1); return this.top[z * W + x]; }
  recomputeTop(x, z) { let y = H - 1; while (y > 0 && this.v[this.idx(x, y, z)] === B.AIR) y--; this.top[z * W + x] = y; }
  // ground height below a point (first solid at or under y)
  groundBelow(x, y, z) {
    const ix = Math.floor(x), iz = Math.floor(z); let iy = Math.min(H - 1, Math.floor(y));
    while (iy > 0 && this.get(ix, iy, iz) === B.AIR) iy--;
    return iy + 1;
  }

  // ---------------- generation ----------------
  generate() {
    const R = mulberry32(this.seed), s1 = new Simplex(R), s2 = new Simplex(R), s3 = new Simplex(R), s4 = new Simplex(R);
    const c = W / 2, ang = R() * Math.PI * 2;
    const SC = W / 160; // the island grew from 160 to 192 blocks across; distances scale with it
    const peak = { x: c + Math.cos(ang) * 22 * SC, z: c + Math.sin(ang) * 22 * SC };
    const vil = { x: Math.round(c + Math.cos(ang + Math.PI) * 17 * SC), z: Math.round(c + Math.sin(ang + Math.PI) * 17 * SC) };
    const islets = [0, 1].map(k => { const a = ang + 1.3 + k * 2.4 + R() * .5; return { x: c + Math.cos(a) * 64 * SC, z: c + Math.sin(a) * 64 * SC }; });
    this.peak = peak; this.village = vil;
    const VH = SEA + 5;
    const heights = new Int16Array(W * W), island = new Float32Array(W * W);
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
      const dx = (x - c) / (W * .5), dz = (z - c) / (W * .5);
      const d = Math.hypot(dx, dz) + s1.n2(x * .03, z * .03) * .12;
      const isl = 1 - smooth(.5, .9, d);
      const hills = (s1.fbm2(x * .02, z * .02, 4) * .5 + .5) * 11;
      const md = Math.hypot(x - peak.x, z - peak.z), m = Math.max(0, 1 - md / 34);
      const ridge = 1 - Math.abs(s2.n2(x * .07, z * .07));
      const mountain = Math.pow(m, 1.5) * 30 + ridge * m * 7;
      let h = SEA - 7 + isl * (10 + hills) + mountain * isl;
      for (const il of islets) { const id = Math.hypot(x - il.x, z - il.z); h = Math.max(h, SEA - 6 + Math.max(0, 1 - id / 7) * 11 + s2.n2(x * .2, z * .2)); }
      const vd = Math.hypot(x - vil.x, z - vil.z), f = smooth(11, 19, vd);
      h = h * f + VH * (1 - f);
      heights[z * W + x] = clamp(Math.round(h), 3, H - 8);
      island[z * W + x] = isl;
    }
    const hAt = (x, z) => heights[clamp(z, 0, W - 1) * W + clamp(x, 0, W - 1)];
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
      const h = hAt(x, z);
      const slope = Math.max(Math.abs(h - hAt(x + 1, z)), Math.abs(h - hAt(x - 1, z)), Math.abs(h - hAt(x, z + 1)), Math.abs(h - hAt(x, z - 1)));
      const high = h > SEA + 24;
      for (let y = 0; y <= Math.max(h, SEA); y++) {
        let b;
        if (y > h) b = B.ICE;
        else if (y < 4) b = B.DEEP;
        else if (y < h - 3) b = y < 9 ? B.DEEP : B.STONE;
        else if (y < h) b = high || slope >= 3 ? B.STONE : B.DIRT;
        else { // surface
          if (h < SEA) b = B.GRAVEL;
          else if (slope >= 4 && !high) b = B.STONE;
          else if (high) b = slope >= 3 ? B.STONE : B.SNOW;
          else b = B.GRASS;
        }
        this.v[this.idx(x, y, z)] = b;
      }
    }
    // caves (two intersecting 3D noise "worms")
    const caveCells = [];
    for (let z = 2; z < W - 2; z++) for (let x = 2; x < W - 2; x++) {
      const h = hAt(x, z); if (island[z * W + x] < .35 || h <= SEA + 1) continue;
      for (let y = 5; y < h - 2; y++) {
        const a = s3.n3(x * .045, y * .075, z * .045), b = s4.n3(x * .045, y * .075, z * .045);
        if (a * a + b * b < .013) { this.v[this.idx(x, y, z)] = B.AIR; caveCells.push(x, y, z); }
      }
    }
    // crystals on cave floors/ceilings
    for (let i = 0; i < caveCells.length; i += 3) {
      const x = caveCells[i], y = caveCells[i + 1], z = caveCells[i + 2];
      if (this.get(x, y, z) !== B.AIR) continue;
      const r = R();
      if (r < .035 && this.get(x, y - 1, z) !== B.AIR && this.get(x, y - 1, z) !== B.CRYSTAL) this.set(x, y, z, B.CRYSTAL);
      else if (r > .985 && this.get(x, y + 1, z) !== B.AIR) this.set(x, y, z, B.CRYSTAL);
    }
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) this.recomputeTop(x, z);

    // pine trees
    const trees = [];
    const tooClose = (x, z, d) => trees.some(t => Math.abs(t.x - x) < d && Math.abs(t.z - z) < d);
    this.noTree = this.noTree || new Uint8Array(W * W);
    this.buildStructures(R, vil, peak, island);
    this.buildDecor(mulberry32((this.seed ^ 0xdec0) >>> 0), vil, peak, island);
    for (let k = 0; k < 3800 && trees.length < 210; k++) {
      const x = 3 + Math.floor(R() * (W - 6)), z = 3 + Math.floor(R() * (W - 6));
      const h = this.topAt(x, z);
      if (this.get(x, h, z) !== B.GRASS || h > SEA + 22 || island[z * W + x] < .45) continue;
      if (Math.hypot(x - vil.x, z - vil.z) < 20 || this.noTree[z * W + x]) continue;
      const dens = s2.n2(x * .05, z * .05);
      if (dens < -.15 && R() < .7) continue;
      if (tooClose(x, z, 5)) continue; // room to move between trees
      const th = 6 + Math.floor(R() * 5) + (dens > .4 ? 2 : 0);
      this.pine(x, h + 1, z, th, R); trees.push({ x, z, top: h + th + 1 });
    }

    this.buildVillage(vil, R);
    this.buildLamps(mulberry32((this.seed ^ 0x1a3b) >>> 0), vil);
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) this.recomputeTop(x, z);

    // ------- wish stars (12) -------
    const S = this.stars, far = (x, z, d) => S.every(s => Math.hypot(s.x - x, s.z - z) > d);
    const addStar = (x, y, z, hint, where) => S.push({ x: x + .5, y: y + .6, z: z + .5, hint, where, found: false });
    // 1 mountain peak
    let best = null; for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) if (!best || this.top[z * W + x] > best.h) best = { x, z, h: this.top[z * W + x] };
    addStar(best.x, best.h + 1, best.z, 'On the very top of the mountain', 'peak');
    // 2 tallest tree
    trees.sort((a, b) => b.top - a.top);
    const tt = trees.find(t => far(t.x, t.z, 20)); if (tt) { this.treeStairs(tt.x, tt.z, tt.top); addStar(tt.x, tt.top + 1, tt.z, 'Caught in the tallest pine (plank steps wind up the trunk)', 'tree'); }
    // 3 village roof (first cabin)
    if (this.cabinPeaks && this.cabinPeaks.length) { const p = this.cabinPeaks[0]; addStar(p.x, p.y, p.z, 'On a cabin roof in the village', 'roof'); }
    // 4-5 islets
    for (const il of islets) { const x = Math.round(il.x), z = Math.round(il.z); addStar(x, this.topAt(x, z) + 1, z, 'On a tiny island out on the frozen sea', 'islet'); }
    // 6 beneath the ice: carve a glowing pocket
    for (let k = 0; k < 400; k++) {
      const a = R() * Math.PI * 2, r = (50 + R() * 18) * SC, x = Math.round(c + Math.cos(a) * r), z = Math.round(c + Math.sin(a) * r);
      if (x < 4 || z < 4 || x > W - 5 || z > W - 5 || heights[z * W + x] > SEA - 4 || !far(x, z, 22)) continue;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (let y = SEA - 3; y <= SEA - 1; y++) if (dx * dx + dz * dz <= 5) this.set(x + dx, y, z + dz, B.AIR);
      this.set(x + 2, SEA - 3, z, B.CRYSTAL); this.set(x - 2, SEA - 3, z, B.CRYSTAL);
      const pl = this.exitPlan(x, SEA - 2, z, true); if (pl) this.carveExit(x, SEA - 2, z, pl);
      addStar(x, SEA - 3, z, 'Beneath the frozen sea: take the ice steps down', 'ice');
      break;
    }
    // 7-8 caves: deep cave floor cells
    const floors = [];
    for (let i = 0; i < caveCells.length; i += 3) {
      const x = caveCells[i], y = caveCells[i + 1], z = caveCells[i + 2];
      if (this.get(x, y, z) === B.AIR && this.get(x, y - 1, z) !== B.AIR && this.get(x, y + 1, z) === B.AIR && y < this.topAt(x, z) - 6) floors.push([x, y, z]);
    }
    for (let k = 0; k < 2 && floors.length; k++) {
      let pick = null;
      // only caves with a short way back up, and that way gets dug out as a lit staircase
      let plan = null;
      for (let t = 0; t < 600; t++) { const f = floors[Math.floor(R() * floors.length)]; if (!far(f[0], f[2], 24)) continue; const pl = this.exitPlan(f[0], f[1], f[2], false); if (pl && pl.n <= 22) { pick = f; plan = pl; break; } }
      if (pick) { this.carveExit(pick[0], pick[1], pick[2], plan); addStar(pick[0], pick[1], pick[2], 'In a crystal cave: look for the lantern-lit stairs', 'cave'); }
    }
    // rest: spread over land
    for (let t = 0; t < 4000 && S.length < 12; t++) {
      const x = 4 + Math.floor(R() * (W - 8)), z = 4 + Math.floor(R() * (W - 8)), h = this.topAt(x, z);
      if (h <= SEA + 1 || this.get(x, h, z) === B.LEAVES || !far(x, z, 30 - t / 400)) continue;
      const hint = h > SEA + 18 ? 'On a high mountain ledge' : s2.n2(x * .05, z * .05) > .2 ? 'Somewhere in the pine forest' : 'Out on the snowy fields';
      addStar(x, h + 1, z, hint, 'land');
    }
    this.seaText('BAKUMON.NET', W - 4, 1, +1);
    this.seaText('BAKUMON', 2, 2, -1);
    S.forEach((s, i) => { s.id = i; this.extraLights.push({ x: Math.floor(s.x), y: Math.floor(s.y), z: Math.floor(s.z), ch: 1, level: 13, star: i }); });

    this.spawn = { x: vil.x + .5, z: vil.z + 6.5 }; this.spawn.y = this.topAt(this.spawn.x, this.spawn.z) + 1;
    this.trees = trees;
    addClimbs(this, B, W, H); // ledges up the tall structures; must stay after the wishes are placed
    addBorder(this, B, W, SEA); // Christmas scenes and thank-you boards near the edge of the map
    this.relight(0, W - 1, 0, W - 1);
  }

  // plank steps spiralling up around a trunk, with the needles cleared above each step
  treeStairs(x, z, top) {
    const ring = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]], base = this.groundTop(x, z);
    let i = 0;
    for (let y = base + 1; y <= top - 1; y++, i++) {
      const [dx, dz] = ring[i % 8], cx = x + dx, cz = z + dz;
      this.set(cx, y, cz, B.PLANKS);
      for (let k = 1; k <= 3; k++) { const b = this.get(cx, y + k, cz); if (b === B.LEAVES) this.set(cx, y + k, cz, B.AIR); }
      if (i % 6 === 3) { const ox = x - dx, oz = z - dz; if (this.get(ox, y + 1, oz) === B.LEAVES) this.set(ox, y + 1, oz, B.LANTERN); }
    }
    for (const [dx, dz] of ring) this.recomputeTop(x + dx, z + dz);
  }
  // real ground height, ignoring trees
  groundTop(x, z) { let y = this.topAt(x, z); while (y > 0 && (this.get(x, y, z) === B.LEAVES || this.get(x, y, z) === B.LOG)) y--; return y; }
  // shortest straight staircase (1 across, 1 up per step) from a spot back to open air
  exitPlan(sx, sy, sz, allowSea) {
    let best = null;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let x = sx, y = sy, z = sz, n = 0, ok = true;
      while (n < 40) { x += dx; z += dz; y += 1; n++; if (x < 4 || z < 4 || x > W - 5 || z > W - 5) { ok = false; break; } if (y > this.groundTop(x, z)) break; }
      if (!ok || n >= 40) continue;
      if (this.groundTop(x, z) <= SEA && !allowSea) continue;
      if (!best || n < best.n) best = { dx, dz, n };
    }
    return best;
  }
  // dig that staircase: 2 wide, 3 tall, solid steps underfoot, a lantern every few steps
  carveExit(sx, sy, sz, plan) {
    const { dx, dz, n } = plan, px = dz ? 1 : 0, pz = dx ? 1 : 0, cols = new Set();
    for (let i = 0; i <= n + 1; i++) {
      const x = sx + dx * i, z = sz + dz * i, y = sy + Math.min(i, n);
      for (const s of [0, 1]) {
        const cx = x + px * s, cz = z + pz * s;
        for (let yy = y; yy <= y + 2; yy++) { const b = this.get(cx, yy, cz); if (b !== B.AIR && b !== B.CRYSTAL) this.set(cx, yy, cz, B.AIR); }
        const fl = this.get(cx, y - 1, cz); if (fl === B.AIR || fl === B.LEAVES) this.set(cx, y - 1, cz, y - 1 <= SEA ? B.ICE : B.COBBLE);
        cols.add(cx + ',' + cz);
      }
      if (i % 4 === 2 && i < n) { const lx = x - px, lz = z - pz; if (this.get(lx, y + 1, lz) !== B.AIR) this.set(lx, y + 1, lz, B.LANTERN); }
    }
    // a lantern post marks the way in from the surface
    const ex = sx + dx * (n + 1) - px, ez = sz + dz * (n + 1) - pz, ey = this.groundTop(ex, ez) + 1;
    if (this.get(ex, ey, ez) === B.AIR) { this.set(ex, ey, ez, B.LOG); this.set(ex, ey + 1, ez, B.LANTERN); cols.add(ex + ',' + ez); }
    cols.forEach(k => { const [cx, cz] = k.split(',').map(Number); if (cx >= 0 && cz >= 0 && cx < W && cz < W) this.recomputeTop(cx, cz); });
  }

  // giant glowing letters set into the frozen sea, readable from the island
  seaText(text, zEdge, sc, dir) {
    const F = {
      A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
      K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'], U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
      M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'], O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
      N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'], P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
      L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'], Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
      E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
      '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
    };
    const adv = 6 * sc, width = text.length * adv - sc, x0 = Math.floor(W / 2 + width / 2) - 1;
    // dir +1: text lies along the far (+z) edge, read from the island looking +z; dir -1: near (-z) edge, read looking -z
    [...text].forEach((ch, i) => {
      const g = F[ch]; if (!g) return;
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
        if (g[r][c] !== '1') continue;
        for (let a = 0; a < sc; a++) for (let b = 0; b < sc; b++) {
          const x = dir > 0 ? x0 - i * adv - c * sc - a : W - 1 - x0 + i * adv + c * sc + a;
          const z = dir > 0 ? zEdge + (6 - r) * sc + b - 7 * sc + sc : zEdge + r * sc + b;
          if (x < 1 || z < 1 || x > W - 2 || z > W - 2) continue;
          if (this.top[z * W + x] !== SEA || this.get(x, SEA, z) !== B.ICE) continue;
          if (this.stars.some(s => Math.abs(s.x - x) < 4 && Math.abs(s.z - z) < 4)) continue;
          this.set(x, SEA, z, B.CRYSTAL);
        }
      }
    });
  }

  // ---------------- landmarks: barns, ruins and tall rock formations (great for the grapple) ----------------
  buildStructures(R, vil, peak, island) {
    this.landmarks = [];
    const nt = (x0, z0, r) => { for (let z = z0 - r; z <= z0 + r; z++) for (let x = x0 - r; x <= x0 + r; x++) if (x >= 0 && z >= 0 && x < W && z < W) this.noTree[z * W + x] = 1; };
    const site = (half, minGap, maxSlope = 3) => {
      for (let t = 0; t < 900; t++) {
        const x = 8 + Math.floor(R() * (W - 16)), z = 8 + Math.floor(R() * (W - 16));
        if (island[z * W + x] < .55 || Math.hypot(x - vil.x, z - vil.z) < 30 || Math.hypot(x - peak.x, z - peak.z) < 20) continue;
        if (this.landmarks.some(l => Math.hypot(l.x - x, l.z - z) < minGap)) continue;
        let lo = 99, hi = 0;
        for (let dz = -half; dz <= half; dz++) for (let dx = -half; dx <= half; dx++) { const h = this.top[(z + dz) * W + x + dx]; lo = Math.min(lo, h); hi = Math.max(hi, h); }
        if (lo <= SEA + 1 || hi - lo > maxSlope || hi > SEA + 16) continue;
        return { x, z, h: Math.round((lo + hi) / 2) };
      }
      return null;
    };
    const flatten = (x0, z0, hx, hz, h) => {
      for (let z = z0 - hz; z <= z0 + hz; z++) for (let x = x0 - hx; x <= x0 + hx; x++) {
        for (let y = 4; y <= h; y++) if (this.get(x, y, z) === B.AIR) this.set(x, y, z, y === h ? B.GRASS : B.DIRT);
        if (this.get(x, h, z) === B.STONE || this.get(x, h, z) === B.DIRT) this.set(x, h, z, B.GRASS);
        for (let y = h + 1; y < H - 2; y++) this.set(x, y, z, B.AIR);
      }
    };
    // Skyreach Ruins: a connected complex of towers and bridges at two heights, made for grappling and swinging
    const findBig = () => {
      for (let t = 0; t < 3000; t++) {
        const x = 22 + Math.floor(R() * (W - 44)), z = 22 + Math.floor(R() * (W - 44));
        if (Math.hypot(x - vil.x, z - vil.z) < 36 || Math.hypot(x - peak.x, z - peak.z) < 24) continue;
        if (this.landmarks.some(l => Math.hypot(l.x - x, l.z - z) < 28)) continue;
        let ok = true, lo = 99, hi = 0;
        for (let k = 0; k < 16 && ok; k++) { const a = k / 16 * Math.PI * 2, px = Math.round(x + Math.cos(a) * 14), pz = Math.round(z + Math.sin(a) * 14), hh = this.top[pz * W + px]; if (island[pz * W + px] < .5 || hh <= SEA + 1) ok = false; lo = Math.min(lo, hh); hi = Math.max(hi, hh); }
        const hc = this.top[z * W + x];
        if (!ok || hi - lo > 12 || hc <= SEA + 1 || hc > SEA + 18) continue;
        return { x, z, h: hc };
      }
      return null;
    };
    const big = findBig();
    if (big) {
      const { x: cx, z: cz, h: hb } = big, top = Math.min(H - 6, hb + 30), L1 = Math.min(H - 12, hb + 12), L2 = Math.min(H - 8, hb + 21);
      const ground = (x, z) => { let y = H - 2; while (y > 1 && (this.get(x, y, z) === B.AIR || this.get(x, y, z) === B.LEAVES)) y--; return y; };
      const tower = (tx, tz, r, ytop, mat) => {
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dz * dz > r * r + r) continue;
          const x = tx + dx, z = tz + dz, edge = dx * dx + dz * dz > (r - 1) * (r - 1) + (r - 1);
          for (let y = ground(x, z) + 1; y <= ytop; y++) this.set(x, y, z, edge && (y % 4 === 0) ? B.BRICK : mat);
        }
        for (const ly of [L1, L2]) if (ly < ytop) for (let dz = -r - 1; dz <= r + 1; dz++) for (let dx = -r - 1; dx <= r + 1; dx++) { // ledges ring every bridge level
          const d2 = dx * dx + dz * dz; if (d2 > (r + 1) * (r + 1) + r || d2 <= r * r + r) continue; this.set(tx + dx, ly, tz + dz, B.PLANKS);
        }
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= r * r + r) this.set(tx + dx, ytop + 1, tz + dz, B.SNOW);
        this.set(tx, ytop + 2, tz, B.LANTERN);
      };
      const bridge = (a, b, y) => { // plank deck 3 wide with log rails, a sag in the middle, a lantern hanging underneath
        const len = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / len, uz = (b.z - a.z) / len, px = -uz, pz = ux;
        for (let s = 0; s <= len; s += .4) {
          const k = s / len, sag = Math.round(Math.sin(k * Math.PI) * 1.4), x0 = a.x + ux * s, z0 = a.z + uz * s, yy = y - sag;
          for (let o = -1; o <= 1; o++) { const x = Math.round(x0 + px * o), z = Math.round(z0 + pz * o); if (this.get(x, yy, z) === B.AIR) this.set(x, yy, z, B.PLANKS); }
          if (Math.round(s) % 2 === 0) for (const o of [-2, 2]) { const x = Math.round(x0 + px * o), z = Math.round(z0 + pz * o); if (this.get(x, yy + 1, z) === B.AIR) this.set(x, yy + 1, z, B.LOG); }
        }
        const mx = Math.round((a.x + b.x) / 2), mz = Math.round((a.z + b.z) / 2); this.set(mx, y - 3, mz, B.LANTERN);
      };
      const a0 = R() * Math.PI * 2, outer = [0, 1, 2, 3].map(k => { const a = a0 + k * Math.PI / 2; return { x: Math.round(cx + Math.cos(a) * 12), z: Math.round(cz + Math.sin(a) * 12) }; });
      tower(cx, cz, 3, top, B.STONE);
      outer.forEach((p, k) => tower(p.x, p.z, 2, (k % 2 ? L2 : L1) + 3 + Math.floor(R() * 3), k % 2 ? B.COBBLE : B.STONE));
      outer.forEach((p, k) => bridge(p, { x: cx, z: cz }, k % 2 ? L2 : L1));          // spokes to the centre tower
      outer.forEach((p, k) => bridge(p, outer[(k + 1) % 4], L1 + (k % 2 ? 0 : 0)));     // outer ring, low level
      // an overhanging beam off the top of the centre tower, and a crystal on its tip
      const ba = a0 + Math.PI / 4; for (let s = 3; s <= 10; s++) { const x = Math.round(cx + Math.cos(ba) * s), z = Math.round(cz + Math.sin(ba) * s); this.set(x, top - 1, z, B.LOG); if (s === 10) this.set(x, top - 2, z, B.CRYSTAL); }
      nt(cx, cz, 18); this.landmarks.push({ x: cx, z: cz, kind: 'skyreach', top: top + 2 });
      outer.forEach((p, k) => this.landmarks.push({ x: p.x, z: p.z, kind: 'skyreach-tower', top: (k % 2 ? L2 : L1) + 5, sub: true }));
    }
    // The Monolith: one very tall stone slab standing alone in the fields, the tallest thing on the island
    {
      const s = site(4, 34, 6);
      if (s) {
        const top = H - 4, rot = R() < .5, hx = rot ? 1 : 2, hz = rot ? 2 : 1;
        for (let dz = -hz; dz <= hz; dz++) for (let dx = -hx; dx <= hx; dx++) {
          let y = s.h + 1; while (y > 2 && this.get(s.x + dx, y - 1, s.z + dz) === B.AIR) y--;
          for (let yy = y - 3; yy <= top; yy++) {
            const band = yy % 9 === 0, edge = Math.abs(dx) === hx || Math.abs(dz) === hz;
            this.set(s.x + dx, yy, s.z + dz, band && edge ? B.OBSIDIAN : (yy > top - 2 ? B.SNOW : B.STONE));
          }
        }
        for (const [dx, dz] of [[hx + 1, 0], [-hx - 1, 0], [0, hz + 1], [0, -hz - 1]]) for (let k = 0; k < 4; k++) { // a few small ledges going up the faces
          const yy = s.h + 10 + k * 12 + (dx ? 0 : 6); if (yy < top - 2) this.set(s.x + dx, yy, s.z + dz, B.STONE);
        }
        this.set(s.x, top + 1, s.z, B.CRYSTAL);
        for (const [dx, dz] of [[3, 3], [-3, -3], [3, -3], [-3, 3]]) { const y = this.topAt(s.x + dx, s.z + dz); if (y > SEA) this.set(s.x + dx, y + 1, s.z + dz, B.LANTERN); }
        nt(s.x, s.z, 6); this.landmarks.push({ x: s.x, z: s.z, kind: 'monolith', top: top + 2 });
      }
    }
    // two barns
    for (let n = 0; n < 2; n++) {
      const s = site(6, 30, 3); if (!s) break;
      const { x: cx, z: cz, h } = s, hx = 5, hz = 4, wall = 4, alongX = R() < .5;
      const ax = alongX ? hx : hz, az = alongX ? hz : hx; flatten(cx, cz, ax + 1, az + 1, h);
      for (let dz = -az; dz <= az; dz++) for (let dx = -ax; dx <= ax; dx++) {
        const edge = Math.abs(dx) === ax || Math.abs(dz) === az, corner = Math.abs(dx) === ax && Math.abs(dz) === az;
        this.set(cx + dx, h, cz + dz, B.PLANKS);
        if (!edge) continue;
        for (let y = 1; y <= wall; y++) {
          const door = (alongX ? dz === az : dx === ax) && Math.abs(alongX ? dx : dz) <= 1 && y <= 3;
          if (!door) this.set(cx + dx, h + y, cz + dz, corner ? B.LOG : (y === 2 && (alongX ? Math.abs(dx) === 3 : Math.abs(dz) === 3) ? B.ICE : B.PLANKS));
        }
      }
      // gable roof stepping up across the short side
      for (let k = 0; k <= az + 1; k++) for (let a = -ax - 1; a <= ax + 1; a++) for (const sd of [-1, 1]) {
        const d = sd * (az + 1 - k), x = alongX ? cx + a : cx + d, z = alongX ? cz + d : cz + a;
        this.set(x, h + wall + 1 + k, z, B.ROOF);
        if (k > 0 && Math.abs(a) === ax) for (let y = h + wall + 1; y < h + wall + 1 + k; y++) this.set(x, y, z, B.PLANKS); // gable ends
      }
      this.set(cx, h + wall, cz, B.LANTERN); this.set(cx + (alongX ? -3 : 0), h + 1, cz + (alongX ? 0 : -3), B.PLANKS); this.set(cx + (alongX ? -3 : 0), h + 2, cz + (alongX ? 0 : -3), B.PLANKS);
      nt(cx, cz, Math.max(ax, az) + 3); this.landmarks.push({ x: cx, z: cz, kind: 'barn' });
    }
    // three ruins
    for (let n = 0; n < 3; n++) {
      const s = site(5, 26, 4); if (!s) break;
      const { x: cx, z: cz, h } = s, r = 4; flatten(cx, cz, r + 1, r + 1, h);
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) { if (R() < .3) this.set(cx + dx, h, cz + dz, B.COBBLE); continue; }
        const corner = Math.abs(dx) === r && Math.abs(dz) === r;
        if (!corner && R() < .22) continue; // gaps in the walls
        const top = corner ? 5 + Math.floor(R() * 4) : 1 + Math.floor(R() * 4);
        for (let y = 1; y <= top; y++) this.set(cx + dx, h + y, cz + dz, corner || R() < .45 ? B.BRICK : B.COBBLE);
      }
      for (let k = 0; k < 7; k++) { const x = cx + Math.floor((R() - .5) * 16), z = cz + Math.floor((R() - .5) * 16); const y = this.topAt(x, z); if (y > SEA) this.set(x, y + 1, z, R() < .5 ? B.COBBLE : B.BRICK); }
      this.set(cx, h + 1, cz, B.CRYSTAL);
      nt(cx, cz, r + 2); this.landmarks.push({ x: cx, z: cz, kind: 'ruin' });
    }
    // tall rock formations: four spires and one natural arch
    const spire = (cx, cz, base, height, r0) => {
      for (let y = 0; y <= height; y++) {
        const k = y / height, r = r0 * Math.pow(1 - k, .55) + .6 + (y % 5 === 2 ? .8 : 0);
        for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
          const n = Math.sin((cx + dx) * 1.7 + y * .5) * .35 + Math.cos((cz + dz) * 1.3 - y * .4) * .35;
          if (dx * dx + dz * dz <= (r + n) * (r + n)) this.set(cx + dx, base + y, cz + dz, B.STONE);
        }
      }
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { // snow caps on every ledge
        for (let y = base + height + 1; y > base; y--) { if (this.get(cx + dx, y, cz + dz) === B.STONE && this.get(cx + dx, y + 1, cz + dz) === B.AIR) { this.set(cx + dx, y, cz + dz, B.SNOW); break; } }
      }
    };
    for (let n = 0; n < 4; n++) {
      const s = site(3, 24, 5); if (!s) break;
      const hgt = 14 + Math.floor(R() * 12), r0 = 2.6 + R() * 1.6;
      spire(s.x, s.z, s.h - 1, hgt, r0); nt(s.x, s.z, 5); this.landmarks.push({ x: s.x, z: s.z, kind: 'spire', top: s.h + hgt });
    }
    const s = site(6, 26, 5);
    if (s) {
      const dirX = R() < .5, a = { x: s.x - (dirX ? 5 : 0), z: s.z - (dirX ? 0 : 5) }, b = { x: s.x + (dirX ? 5 : 0), z: s.z + (dirX ? 0 : 5) }, top = 11 + Math.floor(R() * 4);
      spire(a.x, a.z, s.h - 1, top + 2, 2.2); spire(b.x, b.z, s.h - 1, top + 2, 2.2);
      for (let t = -6; t <= 6; t++) { const sag = Math.round((t * t) / 18); for (let w2 = -1; w2 <= 1; w2++) for (let y = 0; y < 2; y++) { const x = s.x + (dirX ? t : w2), z = s.z + (dirX ? w2 : t); this.set(x, s.h + top - sag + y, z, y === 1 ? B.SNOW : B.STONE); } }
      nt(s.x, s.z, 9); this.landmarks.push({ x: s.x, z: s.z, kind: 'arch', top: s.h + top });
    }
    for (const l of this.landmarks) for (let z = l.z - (l.kind === 'skyreach' ? 20 : 10); z <= l.z + (l.kind === 'skyreach' ? 20 : 10); z++) for (let x = l.x - (l.kind === 'skyreach' ? 20 : 10); x <= l.x + (l.kind === 'skyreach' ? 20 : 10); x++) if (x >= 0 && z >= 0 && x < W && z < W) this.recomputeTop(x, z);
  }
  // ---------------- flavour: Bakumon team camps, apricorn trees, a battle field, snowmen, wells, market stalls ----------------
  // Everything placed here is also listed in this.decor so main.js / extras.js can add the meshes (flags, fires, fruit, faces).
  buildDecor(R, vil, peak, island) {
    this.decor = []; this.haven = null;
    const D = CONFIG.decor, taken = [];
    const nt = (x0, z0, r) => { for (let z = z0 - r; z <= z0 + r; z++) for (let x = x0 - r; x <= x0 + r; x++) if (x >= 0 && z >= 0 && x < W && z < W) this.noTree[z * W + x] = 1; };
    const site = (half, gap, maxSlope = 2, nearVil = null) => {
      for (let t = 0; t < 1500; t++) {
        let x, z;
        if (nearVil) { const a = R() * Math.PI * 2, r = nearVil[0] + R() * (nearVil[1] - nearVil[0]); x = Math.round(vil.x + Math.cos(a) * r); z = Math.round(vil.z + Math.sin(a) * r); }
        else { x = 8 + Math.floor(R() * (W - 16)); z = 8 + Math.floor(R() * (W - 16)); }
        if (x < 6 || z < 6 || x > W - 7 || z > W - 7) continue;
        if (island[z * W + x] < .55 || Math.hypot(x - vil.x, z - vil.z) < (nearVil ? 19 : 26) || Math.hypot(x - peak.x, z - peak.z) < 18) continue;
        if ([...this.landmarks, ...taken].some(l => Math.hypot(l.x - x, l.z - z) < gap)) continue;
        if (this.noTree[z * W + x]) continue;
        let lo = 99, hi = 0;
        for (let dz = -half; dz <= half; dz++) for (let dx = -half; dx <= half; dx++) { const h = this.top[(z + dz) * W + x + dx]; lo = Math.min(lo, h); hi = Math.max(hi, h); }
        if (lo <= SEA + 1 || hi - lo > maxSlope || hi > SEA + 15) continue;
        const h = Math.round((lo + hi) / 2);
        for (let dz = -half; dz <= half; dz++) for (let dx = -half; dx <= half; dx++) { // level the pad
          for (let y = 4; y <= h; y++) if (this.get(x + dx, y, z + dz) === B.AIR) this.set(x + dx, y, z + dz, y === h ? B.SNOW : B.DIRT);
          for (let y = h + 1; y < h + 9; y++) this.set(x + dx, y, z + dz, B.AIR);
        }
        taken.push({ x, z }); nt(x, z, half + 2);
        return { x, z, h };
      }
      return null;
    };
    // the Safe Haven: one campfire ring with log stools; hunters can't come in or hurt you inside (radius 6)
    {
      const s = site(5, 20, 2, [32, 58]) || site(5, 16, 3, [26, 70]) || site(4, 14, 4);
      if (s) {
        const { x, z, h } = s;
        for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) if (dx * dx + dz * dz <= 26 && (dx * dx + dz * dz) % 3 === 0) this.set(x + dx, h, z + dz, B.GRAVEL); // a worn path ring
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) this.set(x + dx, h + 1, z + dz, B.COBBLE);
        this.set(x, h + 1, z, B.LOG);
        for (let k = 0; k < 4; k++) { const a2 = k * Math.PI / 2 + Math.PI / 4; this.set(Math.round(x + Math.cos(a2) * 2.9), h + 1, Math.round(z + Math.sin(a2) * 2.9), B.LOG); } // stools
        for (const [dx, dz] of [[4, 0], [-4, 0]]) { for (let y = 1; y <= 2; y++) this.set(x + dx, h + y, z + dz, B.LOG); this.set(x + dx, h + 3, z + dz, B.LANTERN); }
        this.haven = { x: x + .5, y: h + 1, z: z + .5, r: 6 };
        this.decor.push({ kind: 'haven', x: x + .5, y: h + 2, z: z + .5, r: 6 });
      }
    }
    // a trainer battle field: stone pad with snow markings
    for (let n = 0; n < D.battleFields; n++) {
      const s = site(7, 20, 8) || site(6, 16, 9); if (!s) break;
      const { x, z, h } = s, ax = R() < .5;
      for (let dz = -7; dz <= 7; dz++) for (let dx = -7; dx <= 7; dx++) {
        const u = ax ? dx : dz, v = ax ? dz : dx; if (Math.abs(v) > 5) continue;
        const line = Math.abs(u) === 7 || Math.abs(v) === 5 || u === 0 || Math.abs(Math.hypot(u, v) - 2.6) < .5;
        this.set(x + dx, h, z + dz, line ? B.SNOW : B.COBBLE);
      }
      for (const u of [-8, 8]) for (const v of [-6, 6]) { const px = x + (ax ? u : v), pz = z + (ax ? v : u); for (let y = 1; y <= 3; y++) this.set(px, h + y, pz, B.LOG); this.set(px, h + 4, pz, B.LANTERN); }
      this.decor.push({ kind: 'arena', x: x + .5, y: h + 1, z: z + .5, ax });
    }
    // frozen wells
    for (let n = 0; n < D.wells; n++) {
      const s = site(2, 16, 2); if (!s) break;
      const { x, z, h } = s;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { if (dx || dz) this.set(x + dx, h + 1, z + dz, B.COBBLE); else this.set(x, h, z, B.ICE); }
      this.set(x, h + 1, z, B.AIR);
      for (const [dx, dz] of [[-1, -1], [1, 1]]) for (let y = 2; y <= 3; y++) this.set(x + dx, h + y, z + dz, B.LOG);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) this.set(x + dx, h + 4, z + dz, B.ROOF);
      this.decor.push({ kind: 'well', x: x + .5, y: h + 1, z: z + .5 });
    }
    // team camps: tent, campfire and a team flag (the flag and flames are meshes in extras.js)
    const TEAMS = ['Team Kow-Pal', 'Wang Familia', 'Yamazaki Syndicate', 'Moon Dwellers', 'Roscenthal', 'The Commandmentz'];
    const teams = ['Team Haze', ...TEAMS.slice().sort(() => R() - .5)]; // Team Haze always gets a camp
    for (let n = 0; n < D.teamCamps; n++) {
      const s = site(3, 14, 4) || site(2, 12, 5); if (!s) break;
      const { x, z, h } = s, rot = R() < .5;
      for (let a = -2; a <= 2; a++) for (let k = 0; k < 3; k++) { // A-frame tent, open at both ends
        for (const sd of [-1, 1]) { const off = sd * (2 - k), tx = rot ? x + off : x + a, tz = rot ? z + a : z + off; this.set(tx, h + 1 + k, tz, B.ROOF); }
      }
      for (let a = -2; a <= 2; a++) { const tx = rot ? x : x + a, tz = rot ? z + a : z; this.set(tx, h + 3, tz, B.ROOF); }
      const fx = rot ? x + 3 : x, fz = rot ? z : z + 3; // campfire in front
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) this.set(fx + dx, h + 1, fz + dz, B.COBBLE);
      this.set(fx, h + 1, fz, B.LOG);
      this.decor.push({ kind: 'camp', x: fx + .5, y: h + 2, z: fz + .5, team: teams[n % teams.length], flag: { x: (rot ? x - 3 : x + 3) + .5, y: h + 1, z: (rot ? z + 3 : z - 3) + .5 } });
    }
    // market stalls near the village
    for (let n = 0; n < D.stalls; n++) {
      const s = site(2, 9, 2, [21, 30]); if (!s) break;
      const { x, z, h } = s, rot = R() < .5;
      for (let a = -1; a <= 1; a++) { const cx = rot ? x : x + a, cz = rot ? z + a : z; this.set(cx, h + 1, cz, B.PLANKS); this.set(cx, h + 2, cz, a === 0 ? B.LANTERN : B.GIFT); }
      for (const [dx, dz] of [[-2, -1], [2, 1], [-2, 1], [2, -1]]) { const cx = rot ? x + dz : x + dx, cz = rot ? z + dx : z + dz; for (let y = 1; y <= 3; y++) this.set(cx, h + y, cz, B.LOG); }
      for (let a = -2; a <= 2; a++) for (let b = -1; b <= 1; b++) { const cx = rot ? x + b : x + a, cz = rot ? z + a : z + b; this.set(cx, h + 4, cz, B.ROOF); }
      this.decor.push({ kind: 'stall', x: x + .5, y: h + 1, z: z + .5 });
    }
    // apricorn trees (Cobblemon's berry-like fruit trees): short round trees, the fruit is drawn in extras.js
    for (let n = 0; n < D.apricornTrees; n++) {
      const s = site(2, 12, 2); if (!s) break;
      const { x, z, h } = s, th = 3;
      for (let i = 1; i <= th; i++) this.set(x, h + i, z, B.LOG);
      const cy = h + th + 1.5, fruit = [];
      for (let dz = -2; dz <= 2; dz++) for (let dy = -1; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const d2 = dx * dx + dz * dz + (dy - .3) * (dy - .3) * 1.4; if (d2 > 5.2) continue;
        if (this.get(x + dx, Math.floor(cy + dy), z + dz) === B.AIR) this.set(x + dx, Math.floor(cy + dy), z + dz, B.LEAVES);
      }
      for (let k = 0; k < 14; k++) { const a = R() * Math.PI * 2, b = R() * .9 - .35; fruit.push([x + .5 + Math.cos(a) * 2.6 * Math.cos(b), cy + Math.sin(b) * 2.1, z + .5 + Math.sin(a) * 2.6 * Math.cos(b)]); }
      this.decor.push({ kind: 'apricorn', x: x + .5, y: h + 1, z: z + .5, fruit, color: Math.floor(R() * 6) });
    }
    // snowmen
    for (let n = 0; n < D.snowmen; n++) {
      const s = site(1, 10, 1); if (!s) break;
      this.set(s.x, s.h + 1, s.z, B.SNOW); this.set(s.x, s.h + 2, s.z, B.SNOW);
      this.decor.push({ kind: 'snowman', x: s.x + .5, y: s.h + 3, z: s.z + .5, yaw: R() * Math.PI * 2 });
    }
  }

  // lamp posts with Christmas lights: a ring round the village and lines out along the roads to the landmarks
  buildLamps(R, vil) {
    this.lamps = []; // { x, y (lantern), z, line }
    const post = (x, z, line) => {
      x = Math.round(x); z = Math.round(z);
      if (x < 3 || z < 3 || x > W - 4 || z > W - 4) return false;
      let y = this.topAt(x, z); while (y > 0 && (this.get(x, y, z) === B.LEAVES || this.get(x, y, z) === B.LOG)) y--;
      if (y <= SEA + 1 || this.get(x, y, z) === B.ICE || this.get(x, y, z) === B.ROOF || this.get(x, y, z) === B.PLANKS) return false;
      for (let k = 1; k <= 5; k++) { const b = this.get(x, y + k, z); if (b !== B.AIR && b !== B.LEAVES) return false; }
      for (let k = 1; k <= 4; k++) this.set(x, y + k, z, B.LOG);
      this.set(x, y + 5, z, B.LANTERN);
      for (let k = 6; k <= 8; k++) if (this.get(x, y + k, z) === B.LEAVES) this.set(x, y + k, z, B.AIR);
      this.lamps.push({ x: x + .5, y: y + 5, z: z + .5, line }); return true;
    };
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2 + .15; post(vil.x + Math.cos(a) * 11.5, vil.z + Math.sin(a) * 11.5, 0); }
    const goals = (this.landmarks || []).filter(l => !l.sub).slice(0, 7);
    goals.forEach((g, i) => {
      const dx = g.x - vil.x, dz = g.z - vil.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, sp = CONFIG.decor.lampSpacing;
      for (let d = 16; d < Math.min(L - 8, CONFIG.decor.lampPathLength); d += sp) {
        const side = (Math.floor(d / sp) % 2 ? 1 : -1) * 1.8;
        post(vil.x + ux * d - uz * side, vil.z + uz * d + ux * side, i + 1);
      }
    });
  }
  pine(x, y, z, h, R) {
    for (let i = 0; i < h; i++) this.set(x, y + i, z, B.LOG);
    const topY = y + h;
    for (let yy = y + 2; yy <= topY; yy++) {
      const t = (topY - yy), r = Math.min(2, Math.floor(t / 2.6) + (t % 2 === 0 ? 1 : 0)); // slimmer pines
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r * r + .5) continue;
        if (r > 1 && Math.abs(dx) === r && Math.abs(dz) === r) continue;
        if ((dx || dz) && dx * dx + dz * dz >= r * r - .5 && R() < .35) continue; // gaps in the outer needles
        // keep 2 blocks of headroom over the ground so needles never wall off a path or a slope
        const cx = x + dx, cz = z + dz; if (cx >= 0 && cz >= 0 && cx < W && cz < W && yy < this.top[cz * W + cx] + 4) continue;
        if (this.get(cx, yy, cz) === B.AIR) this.set(cx, yy, cz, B.LEAVES);
      }
    }
    this.set(x, topY + 1, z, B.LEAVES);
  }

  buildVillage(v, R) {
    const g = (x, z) => this.topAt(x, z), base = SEA + 5;
    // plaza
    for (let dz = -8; dz <= 8; dz++) for (let dx = -8; dx <= 8; dx++) {
      const d = Math.hypot(dx, dz); if (d > 8.4) continue;
      for (let y = base + 1; y < base + 12; y++) this.set(v.x + dx, y, v.z + dz, B.AIR);
      this.set(v.x + dx, base, v.z + dz, d > 5.6 && d < 7.4 ? B.COBBLE : B.SNOW);
    }
    // great Christmas tree
    const tx = v.x, tz = v.z, ty = base + 1;
    for (let i = 0; i < 13; i++) this.set(tx, ty + i, tz, B.LOG);
    for (let yy = ty + 2; yy <= ty + 13; yy++) {
      const t = ty + 13 - yy, r = Math.min(4, Math.floor(t / 2.4) + 1);
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r * r + .6 || (dx === 0 && dz === 0)) continue;
        const edge = dx * dx + dz * dz > (r - 1) * (r - 1) + .6;
        this.set(tx + dx, yy, tz + dz, edge && (yy + dx * 3 + dz) % 5 === 0 ? (((yy + dx) & 1) ? B.LANTERN : B.CRYSTAL) : B.LEAVES);
      }
    }
    this.set(tx, ty + 14, tz, B.CRYSTAL);
    [[2, 2], [-2, 2], [2, -2], [-3, 0], [0, 3], [3, 0], [-2, -2]].forEach(([dx, dz]) => { if (this.get(tx + dx, ty, tz + dz) === B.AIR) this.set(tx + dx, ty, tz + dz, B.GIFT); });
    // lantern posts on the ring
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + .39, x = Math.round(tx + Math.cos(a) * 8.6), z = Math.round(tz + Math.sin(a) * 8.6); const y = g(x, z) + 1; this.set(x, y, z, B.LOG); this.set(x, y + 1, z, B.LOG); this.set(x, y + 2, z, B.LANTERN); }
    // cabins
    this.cabinPeaks = [];
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + Math.PI / 4, cx = Math.round(tx + Math.cos(a) * 15), cz = Math.round(tz + Math.sin(a) * 15);
      this.cabin(cx, cz, Math.round(Math.cos(a)) , Math.round(Math.sin(a)), R);
    }
  }

  cabin(cx, cz, fx, fz, R) {
    const w = 3, d = 3, wallH = 4; // half extents => 7x7 footprint
    let base = 0; for (let dz = -d; dz <= d; dz++) for (let dx = -w; dx <= w; dx++) base = Math.max(base, this.topAt(cx + dx, cz + dz));
    base = Math.min(base, SEA + 9);
    for (let dz = -d - 1; dz <= d + 1; dz++) for (let dx = -w - 1; dx <= w + 1; dx++) {
      for (let y = base - 3; y <= base; y++) if (this.get(cx + dx, y, cz + dz) === B.AIR) this.set(cx + dx, y, cz + dz, y === base ? B.SNOW : B.DIRT);
      for (let y = base + 1; y < base + 12; y++) this.set(cx + dx, y, cz + dz, B.AIR);
    }
    const doorSide = Math.abs(fx) > 0 ? { x: -Math.sign(fx) * w, z: 0 } : { x: 0, z: -Math.sign(fz) * d };
    for (let dz = -d; dz <= d; dz++) for (let dx = -w; dx <= w; dx++) {
      const edge = Math.abs(dx) === w || Math.abs(dz) === d, corner = Math.abs(dx) === w && Math.abs(dz) === d;
      this.set(cx + dx, base, cz + dz, B.PLANKS);
      for (let y = 1; y <= wallH; y++) {
        if (!edge) continue;
        let b = corner ? B.LOG : B.PLANKS;
        const isDoor = (doorSide.x !== 0 ? dx === doorSide.x && dz === 0 : dz === doorSide.z && dx === 0) && y <= 2;
        const isWin = !corner && y === 2 && ((Math.abs(dx) === w && Math.abs(dz) === 1) || (Math.abs(dz) === d && Math.abs(dx) === 1));
        if (isDoor) b = B.AIR; else if (isWin) b = B.ICE;
        this.set(cx + dx, base + y, cz + dz, b);
      }
    }
    this.set(cx, base + 1, cz, B.LANTERN);
    (this.cabins = this.cabins || []).push({ x: cx, z: cz, floor: base + 1, door: { ...doorSide } });
    // stepped roof
    for (let s = 0; s <= 4; s++) {
      const rw = w + 1 - s, rd = d + 1 - s; if (rw < 0 || rd < 0) break;
      for (let dz = -rd; dz <= rd; dz++) for (let dx = -rw; dx <= rw; dx++) this.set(cx + dx, base + wallH + 1 + s, cz + dz, B.ROOF);
    }
    // porch lantern outside the door
    const px = doorSide.x !== 0 ? cx + doorSide.x + Math.sign(doorSide.x) : cx + 2;
    const pz = doorSide.x !== 0 ? cz + 2 : cz + doorSide.z + Math.sign(doorSide.z);
    this.set(px, base + 1, pz, B.LOG); this.set(px, base + 2, pz, B.LANTERN);
    const bx = doorSide.x !== 0 ? cx + doorSide.x + Math.sign(doorSide.x) * 2 : cx - 2;
    const bz = doorSide.x !== 0 ? cz - 2 : cz + doorSide.z + Math.sign(doorSide.z) * 2;
    (this.boards = this.boards || []).push({ x: bx, z: bz });
    let py = base + wallH + 1; while (this.get(cx, py + 1, cz) !== B.AIR) py++;
    this.cabinPeaks.push({ x: cx, y: py + 1, z: cz });
  }

  // ---------------- lighting ----------------
  relight(x0, x1, z0, z1) {
    x0 = Math.max(0, x0); z0 = Math.max(0, z0); x1 = Math.min(W - 1, x1); z1 = Math.min(W - 1, z1);
    const { v, sky, warm, purp, q } = this;
    const inBox = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
    for (let y = 0; y < H; y++) for (let z = z0; z <= z1; z++) { const row = (y * W + z) * W; sky.fill(0, row + x0, row + x1 + 1); warm.fill(0, row + x0, row + x1 + 1); purp.fill(0, row + x0, row + x1 + 1); }
    // sky: straight down
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      let l = 15;
      for (let y = H - 1; y >= 0; y--) {
        const i = (y * W + z) * W + x, b = v[i];
        if (b !== B.AIR) { const p = PASS[b]; if (!p) break; l -= p; if (l <= 0) break; }
        sky[i] = l;
      }
    }
    const border = (L, push) => { // light entering from outside the box
      for (let y = 0; y < H; y++) {
        for (let z = z0; z <= z1; z++) { if (x0 > 0) { const i = (y * W + z) * W + x0 - 1; if (L[i] > 1) push(i); } if (x1 < W - 1) { const i = (y * W + z) * W + x1 + 1; if (L[i] > 1) push(i); } }
        for (let x = x0; x <= x1; x++) { if (z0 > 0) { const i = (y * W + z0 - 1) * W + x; if (L[i] > 1) push(i); } if (z1 < W - 1) { const i = (y * W + z1 + 1) * W + x; if (L[i] > 1) push(i); } }
      }
    };
    // border seeds must be allowed to spread into the box: temporarily widen inBox check
    const spreadWithBorder = (L, seeds) => {
      let qh = 0, qt = 0; const push = i => { q[qt++] = i; };
      seeds(push); border(L, push);
      while (qh < qt) {
        const i = q[qh++], l = L[i]; if (l <= 1) continue;
        const x = i % W, z = ((i / W) | 0) % W, y = (i / (W * W)) | 0;
        for (let k = 0; k < 6; k++) {
          let nx = x, ny = y, nz = z;
          if (k === 0) nx++; else if (k === 1) nx--; else if (k === 2) nz++; else if (k === 3) nz--; else if (k === 4) ny++; else ny--;
          if (ny < 0 || ny >= H || !inBox(nx, nz)) continue;
          const n = (ny * W + nz) * W + nx, p = PASS[v[n]];
          if (!p) continue;
          const nl = l - p; if (nl > L[n]) { L[n] = nl; q[qt++] = n; }
        }
      }
    };
    spreadWithBorder(sky, push => {
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const tp = this.top[z * W + x] + 1;
        for (let y = H - 1; y >= 1; y--) {
          const i = (y * W + z) * W + x; if (sky[i] < 2) break;
          // seed only where a neighbour column is shadowed at this height
          if (y <= this.colTop(x + 1, z) || y <= this.colTop(x - 1, z) || y <= this.colTop(x, z + 1) || y <= this.colTop(x, z - 1) || y < tp) push(i);
        }
      }
    });
    const srcs = (ch) => push => {
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) for (let y = 0; y <= Math.min(H - 1, this.top[z * W + x] + 1); y++) {
        const i = (y * W + z) * W + x, b = v[i];
        if (EMIT[b] === ch) { (ch === 1 ? warm : purp)[i] = LVL[b]; push(i); }
      }
      for (const e of this.extraLights) if (e.ch === ch && inBox(e.x, e.z)) { const i = (e.y * W + e.z) * W + e.x; const L = ch === 1 ? warm : purp; if (e.level > L[i]) { L[i] = e.level; push(i); } }
    };
    // emissive blocks don't pass light through themselves, so let the BFS start from them via neighbour step
    const spreadSrc = (L, ch) => {
      let qh = 0, qt = 0; const push = i => { q[qt++] = i; };
      srcs(ch)(push); border(L, push);
      while (qh < qt) {
        const i = q[qh++], l = L[i]; if (l <= 1) continue;
        const x = i % W, z = ((i / W) | 0) % W, y = (i / (W * W)) | 0;
        for (let k = 0; k < 6; k++) {
          let nx = x, ny = y, nz = z;
          if (k === 0) nx++; else if (k === 1) nx--; else if (k === 2) nz++; else if (k === 3) nz--; else if (k === 4) ny++; else ny--;
          if (ny < 0 || ny >= H || !inBox(nx, nz)) continue;
          const n = (ny * W + nz) * W + nx, p = PASS[v[n]];
          if (!p) continue;
          const nl = l - p; if (nl > L[n]) { L[n] = nl; q[qt++] = n; }
        }
      }
    };
    spreadSrc(warm, 1); spreadSrc(purp, 2);
    for (let cz = Math.floor((z0 - 1) / CH); cz <= Math.floor((z1 + 1) / CH); cz++) for (let cx = Math.floor((x0 - 1) / CH); cx <= Math.floor((x1 + 1) / CH); cx++) if (cx >= 0 && cz >= 0 && cx < NCH && cz < NCH) this.dirty.add(cz * NCH + cx);
  }
  colTop(x, z) { if (x < 0 || z < 0 || x >= W || z >= W) return SEA; return this.top[z * W + x]; }

  edit(x, y, z, b) {
    if (x < 0 || z < 0 || x >= W || z >= W || y < 1 || y >= H - 1) return false;
    this.set(x, y, z, b); this.recomputeTop(x, z);
    this.relight(x - 16, x + 16, z - 16, z + 16);
    return true;
  }
  removeLight(starId) {
    const e = this.extraLights.find(l => l.star === starId); if (!e) return;
    this.extraLights.splice(this.extraLights.indexOf(e), 1);
    this.relight(e.x - 15, e.x + 15, e.z - 15, e.z + 15);
  }

  // ---------------- meshing ----------------
  meshChunk(cx, cz) {
    const pos = [], nor = [], uv = [], col = [], bl = [], idxO = [], idxE = [];
    let vc = 0;
    const { v, sky, warm, purp } = this;
    const opaqueAt = (x, y, z) => { const b = this.get(x, y, z); return b !== B.AIR && !PASS[b] ? 1 : 0; };
    const lightAt = (x, y, z) => {
      if (y >= H) return [15, 0, 0]; if (y < 0 || x < 0 || z < 0 || x >= W || z >= W) return [y > SEA ? 15 : 0, 0, 0];
      const i = (y * W + z) * W + x; return [sky[i], warm[i], purp[i]];
    };
    const AOF = [0.42, 0.6, 0.8, 1];
    const FACES = [
      { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], t: 1 }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], t: 1 },
      { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], t: 1 }, { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], t: 1 },
      { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], t: 0 }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], t: 2 },
    ];
    const X0 = cx * CH, Z0 = cz * CH;
    let maxY = 0; for (let z = Z0; z < Z0 + CH; z++) for (let x = X0; x < X0 + CH; x++) maxY = Math.max(maxY, this.top[z * W + x]);
    const cAO = [0, 0, 0, 0], cL = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let y = 0; y <= maxY + 1 && y < H; y++) for (let z = Z0; z < Z0 + CH; z++) for (let x = X0; x < X0 + CH; x++) {
      const b = v[(y * W + z) * W + x]; if (b === B.AIR) continue;
      const def = BLOCKS[b], emit = RENDER_EMIT[b];
      for (const F of FACES) {
        const ox = x + F.n[0], oy = y + F.n[1], oz = z + F.n[2];
        if (this.get(ox, oy, oz) !== B.AIR) continue;
        if (oy < 0) continue;
        // corners
        const base = [x + (F.n[0] > 0 ? 1 : 0) + (F.u[0] < 0 ? 1 : 0) + (F.v[0] < 0 ? 1 : 0), y + (F.n[1] > 0 ? 1 : 0) + (F.u[1] < 0 ? 1 : 0) + (F.v[1] < 0 ? 1 : 0), z + (F.n[2] > 0 ? 1 : 0) + (F.u[2] < 0 ? 1 : 0) + (F.v[2] < 0 ? 1 : 0)];
        const CORN = [[0, 0], [1, 0], [1, 1], [0, 1]];
        for (let k = 0; k < 4; k++) {
          const a = CORN[k][0], bb = CORN[k][1];
          const du = a ? 1 : -1, dv = bb ? 1 : -1;
          const s1x = ox + F.u[0] * du, s1y = oy + F.u[1] * du, s1z = oz + F.u[2] * du;
          const s2x = ox + F.v[0] * dv, s2y = oy + F.v[1] * dv, s2z = oz + F.v[2] * dv;
          const ccx = s1x + F.v[0] * dv, ccy = s1y + F.v[1] * dv, ccz = s1z + F.v[2] * dv;
          const o1 = opaqueAt(s1x, s1y, s1z), o2 = opaqueAt(s2x, s2y, s2z), oc = opaqueAt(ccx, ccy, ccz);
          cAO[k] = o1 && o2 ? 0 : 3 - (o1 + o2 + oc);
          // smooth light: average of non-opaque cells around the vertex
          const L0 = lightAt(ox, oy, oz); let s = L0[0], w = L0[1], p = L0[2], n = 1;
          if (!o1) { const L = lightAt(s1x, s1y, s1z); s += L[0]; w += L[1]; p += L[2]; n++; }
          if (!o2) { const L = lightAt(s2x, s2y, s2z); s += L[0]; w += L[1]; p += L[2]; n++; }
          if (!oc && !(o1 && o2)) { const L = lightAt(ccx, ccy, ccz); s += L[0]; w += L[1]; p += L[2]; n++; }
          cL[k][0] = s / n; cL[k][1] = w / n; cL[k][2] = p / n;
        }
        // pick a version of the tile (and a quarter turn on top faces) from the block's position, so nothing visibly repeats
        const hsh = Math.imul(x * 374761 + y * 668265 + z * 1274126 + F.t * 91, 1103515245) >>> 8, alt = VARIANTS[def.tiles[F.t]];
        const tile = alt ? alt[hsh % alt.length] : def.tiles[F.t], [u0, v0, u1, v1] = UVT[tile];
        const UVS = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], turn = F.t !== 1 && SPIN.has(def.tiles[F.t]) ? (hsh >> 5) & 3 : 0;
        // broad, gentle colour drift across the island, plus a fixed shade per side so walls read in the dark
        const drift = (Math.sin(x * .11 + z * .07) + Math.sin(z * .13 - x * .05 + y * .21)) * .035 + ((hsh >> 9) % 7 - 3) * .006, side = F.n[0] ? .9 : F.n[2] ? .97 : 1;
        for (let k = 0; k < 4; k++) {
          const a = CORN[k][0], bb = CORN[k][1];
          pos.push(base[0] + F.u[0] * a + F.v[0] * bb, base[1] + F.u[1] * a + F.v[1] * bb, base[2] + F.u[2] * a + F.v[2] * bb);
          nor.push(F.n[0], F.n[1], F.n[2]); uv.push(UVS[(k + turn) & 3][0], UVS[(k + turn) & 3][1]);
          if (emit) { col.push(1, 1, 1); bl.push(0, 0, 0); continue; }
          const skyF = Math.pow(cL[k][0] / 15, 1.4), ao = AOF[cAO[k]];
          const g = ao * (0.06 + 0.94 * skyF) * side * (1 + drift), cool = 1 - ao; // corners go a little blue instead of grey
          col.push(g * (1 - cool * .16), g * (1 - cool * .06), g * (1 + cool * .12));
          const wl = Math.pow(cL[k][1] / 15, 2.2) * ao, pl = Math.pow(cL[k][2] / 15, 2.2) * ao;
          bl.push(wl * 1.25 + pl * 0.6, wl * .78 + pl * 0.32, wl * 0.3 + pl * 1.25);
        }
        const flip = cAO[0] + cAO[2] < cAO[1] + cAO[3];
        const I = emit ? idxE : idxO;
        if (flip) I.push(vc + 1, vc + 2, vc + 3, vc + 1, vc + 3, vc);
        else I.push(vc, vc + 1, vc + 2, vc, vc + 2, vc + 3);
        vc += 4;
      }
    }
    return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), col: new Float32Array(col), bl: new Float32Array(bl), idxO, idxE, faces: vc / 4 };
  }

  // ---------------- raycast (Amanatides & Woo DDA) ----------------
  raycast(o, d, maxD) {
    let x = Math.floor(o.x), y = Math.floor(o.y), z = Math.floor(o.z);
    const sx = Math.sign(d.x), sy = Math.sign(d.y), sz = Math.sign(d.z);
    const tdx = Math.abs(1 / d.x), tdy = Math.abs(1 / d.y), tdz = Math.abs(1 / d.z);
    let tx = (sx > 0 ? x + 1 - o.x : o.x - x) * tdx, ty = (sy > 0 ? y + 1 - o.y : o.y - y) * tdy, tz = (sz > 0 ? z + 1 - o.z : o.z - z) * tdz;
    let nx = 0, ny = 0, nz = 0, t = 0;
    for (let i = 0; i < 256 && t <= maxD; i++) {
      const b = this.get(x, y, z);
      if (b !== B.AIR && i > 0) return { x, y, z, nx, ny, nz, b, t };
      if (tx < ty && tx < tz) { x += sx; t = tx; tx += tdx; nx = -sx; ny = 0; nz = 0; }
      else if (ty < tz) { y += sy; t = ty; ty += tdy; nx = 0; ny = -sy; nz = 0; }
      else { z += sz; t = tz; tz += tdz; nx = 0; ny = 0; nz = -sz; }
    }
    return null;
  }
}
