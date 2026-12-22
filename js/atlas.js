// Procedural pixel-art texture atlas. Every tile is painted in code from small
// hue-shifted palettes (highlights warmer, shadows cooler) with seeded noise.
import { mulberry32 } from './noise.js';

export const TS = 16, COLS = 8, ROWS = 4;
export const T = {
  SNOW: 0, SNOW_SIDE: 1, DIRT: 2, STONE: 3, LOG: 4, LOG_TOP: 5, LEAVES: 6, ICE: 7,
  PLANKS: 8, LANTERN: 9, CRYSTAL: 10, ROOF: 11, GIFT: 12, GIFT_TOP: 13, COBBLE: 14, DEEP: 15,
  GRAVEL: 16, LANTERN_TOP: 17, OBSIDIAN: 18, BRICK: 19,
};

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export function buildAtlas(seed = 7) {
  const cv = document.createElement('canvas');
  cv.width = TS * COLS; cv.height = TS * ROWS;
  const g = cv.getContext('2d');
  const img = g.createImageData(cv.width, cv.height);
  const D = img.data;
  const R = mulberry32(seed);
  let ox = 0, oy = 0;
  const put = (x, y, c) => {
    if (x < 0 || y < 0 || x >= TS || y >= TS) return;
    const i = ((oy + y) * cv.width + (ox + x)) * 4;
    D[i] = c[0]; D[i + 1] = c[1]; D[i + 2] = c[2]; D[i + 3] = 255;
  };
  const pal = a => a.map(hex);
  const pick = (p, w) => { // weighted palette pick
    let r = R() * w.reduce((s, v) => s + v, 0);
    for (let i = 0; i < p.length; i++) { r -= w[i]; if (r <= 0) return p[i]; }
    return p[p.length - 1];
  };
  const fill = (p, w) => { for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) put(x, y, pick(p, w)); };

  const P = {
    snow: pal(['#eef3ff', '#dfe6fb', '#cdd5f2', '#bcc4ea', '#ffffff']),
    dirt: pal(['#6b4a3a', '#5b3e31', '#7b5843', '#4a3229']),
    stone: pal(['#80859a', '#70758a', '#9096a9', '#5d6176']),
    bark: pal(['#5b3d2c', '#4a3124', '#6e4b36', '#3b271d']),
    ring: pal(['#b18a62', '#9a7552', '#83613f']),
    leaf: pal(['#1f4b40', '#28604f', '#163a34', '#327258']),
    ice: pal(['#a9d6f2', '#97c8ec', '#c2e6fb', '#80b5de', '#e8f7ff']),
    plank: pal(['#a6754b', '#916342', '#b98a5c', '#6e4a31']),
    iron: pal(['#2b2a38', '#3c3a4d', '#1c1b26']),
    glow: pal(['#ffd27a', '#ffb347', '#fff1c1', '#ff9a3c']),
    crys: pal(['#7b4cff', '#9b6bff', '#c9a8ff', '#5a2fd6', '#efe2ff']),
    roof: pal(['#7c2532', '#922e3c', '#5f1b26', '#a83b47']),
    red: pal(['#c42a36', '#b0222f', '#d8404a']),
    gold: pal(['#ffd36a', '#e9b142', '#fff0b0']),
    obs: pal(['#1b1326', '#251a35', '#120c1a', '#3a2753']),
    brick: pal(['#8d8fa3', '#7a7c91', '#9fa1b4', '#5f6175']),
  };

  const tile = (idx, fn) => { ox = (idx % COLS) * TS; oy = Math.floor(idx / COLS) * TS; fn(); };

  tile(T.SNOW, () => { fill(P.snow, [5, 4, 2, 1, 0.4]); for (let k = 0; k < 6; k++) put((R() * TS) | 0, (R() * TS) | 0, P.snow[3]); });
  tile(T.DIRT, () => { fill(P.dirt, [4, 3, 2, 1]); for (let k = 0; k < 7; k++) put((R() * TS) | 0, (R() * TS) | 0, P.stone[3]); });
  tile(T.SNOW_SIDE, () => {
    fill(P.dirt, [4, 3, 2, 1]);
    for (let x = 0; x < TS; x++) {
      const d = 3 + ((R() * 3) | 0) + (x % 5 === 0 ? 1 : 0);
      for (let y = 0; y < d; y++) put(x, y, pick(P.snow, [4, 4, 2, 1, 0.3]));
      put(x, d, P.snow[3]);
    }
  });
  tile(T.STONE, () => {
    fill(P.stone, [5, 3, 2, 1]);
    for (let k = 0; k < 3; k++) { let x = (R() * TS) | 0, y = (R() * TS) | 0; for (let s = 0; s < 6; s++) { put(x, y, P.stone[3]); x += R() < .5 ? 1 : 0; y += R() < .6 ? 1 : -1; } }
  });
  tile(T.DEEP, () => { fill(pal(['#4d4f63', '#424456', '#585a70', '#35364a']), [4, 3, 2, 1]); });
  tile(T.GRAVEL, () => { fill(pal(['#6d7184', '#5c6074', '#83879a', '#4b4e60']), [3, 3, 2, 2]); });
  tile(T.LOG, () => {
    for (let x = 0; x < TS; x++) { const base = (x * 7 + 3) % 4; for (let y = 0; y < TS; y++) put(x, y, P.bark[(base + (R() < .25 ? 1 : 0)) % 4 === 3 && x % 3 !== 0 ? 0 : (base + (R() < .3 ? 1 : 0)) % 4]); }
    for (let x = 0; x < TS; x += 4) for (let y = 0; y < TS; y++) if (R() < .7) put(x, y, P.bark[3]);
  });
  tile(T.LOG_TOP, () => {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      put(x, y, d > 6.5 ? P.bark[(x + y) % 3] : P.ring[Math.floor(d) % 2 ? 1 : 0]);
    }
    put(7, 7, P.ring[2]); put(8, 8, P.ring[2]);
  });
  tile(T.LEAVES, () => {
    fill(P.leaf, [4, 3, 3, 1]);
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      if ((x + y * 3) % 7 === 0) put(x, y, P.leaf[2]);
      if (y < 5 && R() < (5 - y) / 9) put(x, y, pick(P.snow, [3, 3, 1, 0, .5]));
    }
  });
  tile(T.ICE, () => {
    fill(P.ice, [4, 4, 2, 1, 0]);
    for (let s = 0; s < 3; s++) { const o = (R() * 20) | 0; for (let i = 0; i < 5; i++) put(o - 4 + i, 12 - i - s * 4, P.ice[4]); }
    for (let x = 0; x < TS; x++) { put(x, 15, P.ice[3]); }
  });
  tile(T.PLANKS, () => {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const row = y >> 2, seam = (y & 3) === 3, off = row % 2 ? 8 : 0;
      put(x, y, seam || ((x + off) & 15) === 0 ? P.plank[3] : pick(P.plank, [5, 3, 2, 0]));
    }
    put(2, 1, P.iron[0]); put(13, 5, P.iron[0]); put(5, 9, P.iron[0]); put(10, 13, P.iron[0]);
  });
  const lantern = top => () => {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const edge = x < 2 || x > 13 || y < 2 || y > 13;
      const bar = !top && (x === 7 || x === 8 || y === 7 || y === 8);
      if (edge) put(x, y, P.iron[(x + y) % 2]);
      else if (bar) put(x, y, P.iron[2]);
      else { const d = Math.hypot(x - 7.5, y - 7.5); put(x, y, d < 2.5 ? P.glow[2] : d < 4.5 ? P.glow[0] : P.glow[R() < .5 ? 1 : 3]); }
    }
  };
  tile(T.LANTERN, lantern(false));
  tile(T.LANTERN_TOP, lantern(true));
  tile(T.CRYSTAL, () => {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const f = ((x + y) >> 2) + ((x - y + 16) >> 3);
      put(x, y, P.crys[f % 4]);
    }
    for (let i = 0; i < 6; i++) { put(3 + i, 2 + i, P.crys[4]); put(10 + (i >> 1), 9 + i, P.crys[2]); }
  });
  tile(T.ROOF, () => {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const row = y >> 2, off = row % 2 ? 4 : 0, seam = (y & 3) === 3 || ((x + off) & 7) === 0;
      put(x, y, seam ? P.roof[2] : (y & 3) === 0 ? P.roof[3] : pick(P.roof, [4, 3, 0, 0]));
    }
    for (let x = 0; x < TS; x++) if (R() < .6) put(x, 0, P.snow[0]);
  });
  tile(T.GIFT, () => {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) put(x, y, x === 7 || x === 8 ? P.gold[x === 7 ? 0 : 1] : P.red[(x * 3 + y) % 7 === 0 ? 2 : (y % 4 === 0 ? 1 : 0)]);
  });
  tile(T.GIFT_TOP, () => {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) put(x, y, x === 7 || x === 8 || y === 7 || y === 8 ? P.gold[(x + y) % 2] : P.red[(x + y) % 5 === 0 ? 2 : 0]);
    [[5, 5], [6, 6], [10, 5], [9, 6], [5, 10], [6, 9], [10, 10], [9, 9]].forEach(([x, y]) => put(x, y, P.gold[2]));
  });
  tile(T.COBBLE, () => {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) put(x, y, P.stone[3]);
    for (let k = 0; k < 9; k++) {
      const cx = (R() * TS) | 0, cy = (R() * TS) | 0, r = 2 + R() * 2.5, c = (R() * 3) | 0;
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y < r * r) put(cx + x, cy + y, x + y < -1 ? P.stone[2] : P.stone[c]);
    }
  });
  tile(T.OBSIDIAN, () => { fill(P.obs, [4, 3, 2, 1]); for (let i = 0; i < 4; i++) put((R() * TS) | 0, (R() * TS) | 0, P.crys[1]); });
  tile(T.BRICK, () => {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const row = y >> 2, off = row % 2 ? 4 : 0, seam = (y & 3) === 3 || ((x + off) & 7) === 7;
      put(x, y, seam ? P.brick[3] : pick(P.brick, [4, 3, 1, 0]));
    }
  });
  g.putImageData(img, 0, 0);
  return cv;
}

export function tileUV(idx) {
  const u0 = (idx % COLS) / COLS, v1 = 1 - Math.floor(idx / COLS) / ROWS;
  const eps = 0.0008; // small inset to avoid bleeding with nearest filtering
  return [u0 + eps, v1 - 1 / ROWS + eps, u0 + 1 / COLS - eps, v1 - eps];
}

// Isometric block icon (generated sprite) from an atlas, for the hotbar.
export function blockIcon(atlas, tiles, size = 48) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const s = size * 0.45 / TS;
  const src = i => [(i % COLS) * TS, Math.floor(i / COLS) * TS];
  const face = (i, m, shade) => {
    g.save(); g.setTransform(...m); const [sx, sy] = src(i); g.drawImage(atlas, sx, sy, TS, TS, 0, 0, TS, TS);
    if (shade) { g.fillStyle = `rgba(10,6,30,${shade})`; g.fillRect(0, 0, TS, TS); } g.restore();
  };
  const cx = size / 2, top = size * 0.05, h = TS * s;
  face(tiles[0], [s, s * 0.5, -s, s * 0.5, cx, top], 0);                // top
  face(tiles[1], [s, s * 0.5, 0, s, cx - h, top + h * 0.5], 0.28);        // left
  face(tiles[1], [s, -s * 0.5, 0, s, cx, top + h], 0.45);                  // right
  return c;
}
