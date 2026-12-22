// Procedural pixel-art texture atlas. Every tile is painted in code from small
// hue-shifted palettes (highlights warmer, shadows cooler) with seeded noise.
import { mulberry32 } from './noise.js';

export const TS = 16, COLS = 8, ROWS = 8;
export const T = {
  SNOW: 0, SNOW_SIDE: 1, DIRT: 2, STONE: 3, LOG: 4, LOG_TOP: 5, LEAVES: 6, ICE: 7,
  PLANKS: 8, LANTERN: 9, CRYSTAL: 10, ROOF: 11, GIFT: 12, GIFT_TOP: 13, COBBLE: 14, DEEP: 15,
  GRAVEL: 16, LANTERN_TOP: 17, OBSIDIAN: 18, BRICK: 19,
  // looks only: second and third versions of common tiles, so big areas don't show a repeating pattern
  LEAVES_TOP: 20, LEAVES_UNDER: 21, SNOW2: 32, SNOW3: 33, SNOW_SIDE2: 34, DIRT2: 35, STONE2: 36, STONE3: 37, LOG2: 38, LEAVES2: 39,
  PLANKS2: 40, COBBLE2: 41, BRICK2: 42, ROOF2: 43, ICE2: 44, DEEP2: 45, LEAVES_TOP2: 46,
};
export const VARIANTS = {
  [T.SNOW]: [T.SNOW, T.SNOW2, T.SNOW3], [T.SNOW_SIDE]: [T.SNOW_SIDE, T.SNOW_SIDE2], [T.DIRT]: [T.DIRT, T.DIRT2], [T.STONE]: [T.STONE, T.STONE2, T.STONE, T.STONE3],
  [T.LOG]: [T.LOG, T.LOG, T.LOG2], [T.LEAVES]: [T.LEAVES, T.LEAVES2], [T.LEAVES_TOP]: [T.LEAVES_TOP, T.LEAVES_TOP2], [T.PLANKS]: [T.PLANKS, T.PLANKS2],
  [T.COBBLE]: [T.COBBLE, T.COBBLE2], [T.BRICK]: [T.BRICK, T.BRICK, T.BRICK2], [T.ROOF]: [T.ROOF, T.ROOF, T.ROOF2], [T.ICE]: [T.ICE, T.ICE, T.ICE2], [T.DEEP]: [T.DEEP, T.DEEP2],
};
export const SPIN = new Set([T.SNOW, T.DIRT, T.STONE, T.DEEP, T.GRAVEL, T.LEAVES_TOP, T.LEAVES_UNDER]); // tiles that may be turned on top faces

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
  const pal = a => a.map(hex), N = TS, wrap = v => ((v % N) + N) % N;
  const tile = (idx, fn) => { ox = (idx % COLS) * TS; oy = Math.floor(idx / COLS) * TS; fn(); };
  const each = fn => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) fn(x, y); };
  // smooth noise that wraps at the tile edge (fx, fy = cells across and down)
  const noise = (fx, fy = fx) => {
    const v = Array.from({ length: fx * fy }, () => R()), at = (i, j) => v[((j % fy) + fy) % fy * fx + ((i % fx) + fx) % fx], s = t => t * t * (3 - 2 * t);
    return (x, y) => { const u = x / N * fx, w = y / N * fy, i = Math.floor(u), j = Math.floor(w), a = s(u - i), b = s(w - j); return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; };
  };
  // palettes run dark to light; tone 0..1 picks a colour, with a touch of dither so steps don't band
  const tone = (p, v, dither = .35) => p[Math.max(0, Math.min(p.length - 1, Math.floor(v * p.length + (R() - .5) * dither)))];
  // rounded stones that wrap: every pixel knows its stone, how close it is to the gap, and where it sits on the stone
  const stones = n => {
    const pts = []; for (let t = 0; t < 400 && pts.length < n; t++) { const c = [R() * N, R() * N, R()]; if (pts.every(q => { const a = Math.abs(q[0] - c[0]), b = Math.abs(q[1] - c[1]); return Math.hypot(Math.min(a, N - a), Math.min(b, N - b)) > N / Math.sqrt(n) * .72; })) pts.push(c); }
    return (x, y) => {
      let a = 1e9, b = 1e9, o = null;
      for (const q of pts) { let dx = x - q[0], dy = y - q[1]; dx -= Math.round(dx / N) * N; dy -= Math.round(dy / N) * N; const d = Math.hypot(dx, dy); if (d < a) { b = a; a = d; o = [dx, dy, q[2]]; } else if (d < b) b = d; }
      return { gap: b - a, dx: o[0], dy: o[1], id: o[2] };
    };
  };

  const P = {
    snow: pal(['#b9c6ea', '#cad5f3', '#dae3fa', '#e8eefd', '#f6f9ff']),
    dirt: pal(['#3f2b24', '#50372c', '#624535', '#755441', '#8a6750']),
    stone: pal(['#4c5166', '#5f657b', '#72788f', '#858ba1', '#9ba1b5']),
    deep: pal(['#2a2b3d', '#363850', '#434661', '#525573', '#646888']),
    gravel: pal(['#474b5f', '#5b6076', '#70758c', '#878ca3', '#a0a5b9']),
    bark: pal(['#33231c', '#463127', '#5b4032', '#70513e', '#87664e']),
    ring: pal(['#8a6642', '#a17a50', '#b89062', '#cda878']),
    leaf: pal(['#11332f', '#1a463c', '#255b4a', '#32725a', '#458c6d', '#64a886']),
    ice: pal(['#7fb2de', '#93c3ea', '#a6d2f3', '#bbe0fa', '#d6effe']),
    plank: pal(['#5c3f2b', '#80573a', '#99694a', '#ad7b57', '#c39269']),
    iron: pal(['#1a1924', '#2a2937', '#3d3b4f', '#5a586f']),
    glow: pal(['#f08a2c', '#ffae45', '#ffcb70', '#ffe3a0', '#fff6d8']),
    crys: pal(['#4a22b8', '#6a3df0', '#8a5dff', '#ae88ff', '#d3bcff', '#f3eaff']),
    roof: pal(['#4a1420', '#68202c', '#842c39', '#9e3a47', '#b94f5a']),
    red: pal(['#8f1a28', '#ab2331', '#c4303c', '#da4650']),
    gold: pal(['#c98f2c', '#e9b142', '#ffd36a', '#fff0b0']),
    obs: pal(['#0e0a16', '#181022', '#241833', '#352349', '#54377a']),
    brick: pal(['#535a72', '#6b728b', '#7f869e', '#949bb1', '#aeb5c9']),
  };

  // wind-packed snow: broad soft drifts, a few bright grains
  const snowTone = () => { const a = noise(2, 3), b = noise(5, 7); return (x, y) => .34 + a(x, y) * .42 + b(x, y) * .24; };
  const snow = () => { const v = snowTone(); each((x, y) => put(x, y, tone(P.snow, v(x, y), .25))); for (let k = 0; k < 4; k++) put((R() * N) | 0, (R() * N) | 0, P.snow[4]); };
  [T.SNOW, T.SNOW2, T.SNOW3].forEach(t => tile(t, snow));

  // soil: clumps with small stones that catch light on top and drop a shadow below
  const dirt = () => {
    const a = noise(4), b = noise(8); each((x, y) => put(x, y, tone(P.dirt, .12 + a(x, y) * .45 + b(x, y) * .36, .5)));
    for (let k = 0; k < 4; k++) { const x = (R() * N) | 0, y = 5 + ((R() * 10) | 0), w = 1 + (R() < .5 ? 1 : 0); for (let i = 0; i < w; i++) { put(wrap(x + i), y, P.stone[3]); put(wrap(x + i), y + 1, P.dirt[0]); } }
  };
  [T.DIRT, T.DIRT2].forEach(t => tile(t, dirt));
  [T.SNOW_SIDE, T.SNOW_SIDE2].forEach(t => tile(t, () => {
    dirt(); const a = noise(4, 1), v = snowTone();
    for (let x = 0; x < N; x++) { const d = Math.round(3 + a(x, 0) * 3.6 + (R() < .2 ? 1 : 0)); for (let y = 0; y < d; y++) put(x, y, tone(P.snow, v(x, y) + (y < 2 ? .16 : 0), .2)); put(x, d, P.snow[0]); put(x, d + 1, P.dirt[0]); }
  }));

  // rock: flattened layers, then cracks with a lit lower lip
  const rock = p => () => {
    const a = noise(2, 5), b = noise(6, 9); each((x, y) => put(x, y, tone(p, .16 + a(x, y) * .46 + b(x, y) * .3, .3)));
    for (let k = 0; k < 2; k++) { let x = (R() * N) | 0, y = 2 + ((R() * 11) | 0); for (let i = 0, n = 5 + R() * 5; i < n; i++) { put(wrap(x), y, p[0]); put(wrap(x), Math.min(15, y + 1), p[3]); x++; if (R() < .4) y = Math.max(1, Math.min(14, y + (R() < .5 ? 1 : -1))); } }
  };
  [T.STONE, T.STONE2, T.STONE3].forEach(t => tile(t, rock(P.stone))); [T.DEEP, T.DEEP2].forEach(t => tile(t, rock(P.deep)));
  const cobble = (p, n) => () => { const s = stones(n), b = noise(8); each((x, y) => { const c = s(x, y); put(x, y, c.gap < 1.1 ? p[0] : tone(p.slice(1), .36 + c.id * .22 + (b(x, y) - .5) * .25 - (c.dx + c.dy * 1.4) * .055, .15)); }); };
  tile(T.GRAVEL, cobble(P.gravel, 20)); [T.COBBLE, T.COBBLE2].forEach(t => tile(t, cobble(P.stone, 8)));

  // bark: long ridges with a lit left side and a dark groove, broken up here and there
  const bark = knot => () => {
    const edge = [0, 3, 6, 8, 11, 14, 16], wob = noise(3, 4), g2 = noise(8, 5);
    each((x, y) => { const xx = wrap(x + Math.round(wob(x, y) * 1.6)); let i = 0; while (edge[i + 1] <= xx) i++; const k = xx - edge[i], w = edge[i + 1] - edge[i]; put(x, y, k === 0 ? P.bark[0] : k === 1 ? P.bark[4 - (g2(x, y) < .45 ? 1 : 0)] : tone(P.bark, .3 + g2(x, y) * .45 - k / w * .12, .3)); });
    for (let k = 0; k < 4; k++) { const x = (R() * N) | 0, y = (R() * N) | 0; put(x, y, P.bark[0]); put(wrap(x + 1), y, P.bark[0]); }
    if (knot) { each((x, y) => { const d = Math.hypot((x - 8) * 1.1, (y - 7) * .8); if (d < 3.4) put(x, y, d < 1.1 ? P.bark[0] : d < 2 ? P.bark[3] : d < 2.7 ? P.bark[1] : P.bark[4]); }); }
  };
  tile(T.LOG, bark(false)); tile(T.LOG2, bark(true));
  tile(T.LOG_TOP, () => { const n = noise(4); each((x, y) => { const sq = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)), d = Math.hypot(x - 7.2, y - 7.8) + n(x, y) * 1.3; put(x, y, sq > 6.6 ? P.bark[1 + ((x + y) % 3)] : sq > 5.6 ? P.bark[0] : P.ring[Math.floor(d * 1.05) % 2 ? 1 : 2 + (n(y, x) > .6 ? 1 : 0)]); }); put(7, 8, P.ring[0]); put(8, 8, P.ring[0]); });

  // pine needles: a dark base with layers of short slanted strokes, lighter towards the top layer
  const tufts = (lift, frost) => {
    const b = noise(4); each((x, y) => put(x, y, P.leaf[b(x, y) > .55 ? 1 : 0]));
    for (let k = 0; k < 74; k++) {
      const x = (R() * N) | 0, y = (R() * N) | 0, d = R() < .5 ? 1 : -1, lvl = Math.max(1, Math.min(5, Math.round(1 + k / 74 * 2.6 + lift * 8 + (b(x, y) - .5) * 2.4)));
      for (let i = 0; i < 3; i++) put(wrap(x + i * d), wrap(y + i), P.leaf[Math.max(0, lvl - (i === 2 ? 1 : 0))]);
      if (frost && k > 40 && R() < frost * (y < 5 ? .55 : .16)) { put(x, y, P.snow[2]); put(wrap(x + d), y, P.snow[1]); }
    }
  };
  tile(T.LEAVES, () => tufts(0, .6)); tile(T.LEAVES2, () => tufts(.04, .35)); tile(T.LEAVES_UNDER, () => tufts(-.12, 0));
  [T.LEAVES_TOP, T.LEAVES_TOP2].forEach(t => tile(t, () => { tufts(.05, 0); const a = noise(4), v = snowTone(); each((x, y) => { const k = a(x, y); if (k > .36) put(x, y, k < .43 ? P.snow[0] : tone(P.snow, v(x, y), .25)); }); }));

  // clear ice: soft bands, white scratches, hairline cracks
  [T.ICE, T.ICE2].forEach((t, i) => tile(t, () => {
    const a = noise(2), b = noise(4); each((x, y) => put(x, y, tone(P.ice, .14 + a(x, y) * .4 + b(x, y) * .22 + (wrap(x + y) < 4 ? .12 : 0), .15)));
    for (let k = 0; k < 2; k++) { const x = (R() * N) | 0, y = (R() * N) | 0, n = 3 + R() * 4; for (let j = 0; j < n; j++) put(wrap(x + j), wrap(y - j), P.ice[4]); }
    if (i) { let x = 1, y = (R() * N) | 0; for (let j = 0; j < 13; j++) { put(x++, wrap(y), P.ice[4]); if (R() < .55) y += R() < .6 ? 1 : -1; } }
  }));

  // four boards, each its own shade, with grain, a lit top edge, a dark seam and nails
  [T.PLANKS, T.PLANKS2].forEach((t, i) => tile(t, () => {
    const g2 = noise(3, 16), sh = [0, 1, 2, 3].map(() => (R() - .5) * .22), cut = i ? [11, 3, 7, 14] : [4, 12, 1, 9];
    each((x, y) => { const row = y >> 2, k = y & 3; put(x, y, k === 3 || x === cut[row] ? P.plank[0] : tone(P.plank.slice(1), .3 + sh[row] + g2(x, y) * .42 + (k === 0 ? .24 : 0), .2)); });
    cut.forEach((c, r) => { put(wrap(c + 1), r * 4 + 1, P.iron[2]); put(wrap(c - 1), r * 4 + 1, P.iron[2]); });
  }));

  const lantern = top => () => each((x, y) => {
    const m = Math.min(x, y, 15 - x, 15 - y), d = Math.hypot(x - 7.5, y - 7.5), bar = !top && (x === 7 || x === 8 || y === 7 || y === 8);
    if (m === 0) put(x, y, P.iron[0]); else if (m === 1) put(x, y, x === 1 || y === 1 ? P.iron[3] : P.iron[1]); else if (m === 2) put(x, y, P.iron[0]);
    else if (bar) put(x, y, x === 7 || y === 7 ? P.iron[2] : P.iron[1]); else put(x, y, P.glow[Math.max(0, Math.min(4, Math.round(4.6 - d * .55 + (R() - .5) * .5)))]);
  });
  tile(T.LANTERN, lantern(false)); tile(T.LANTERN_TOP, lantern(true));
  tile(T.CRYSTAL, () => { const s = stones(7); each((x, y) => { const c = s(x, y); put(x, y, c.gap < .8 ? P.crys[5] : P.crys[Math.max(0, Math.min(4, Math.floor(1.6 + c.id * 2 - (c.dx - c.dy * .5) * .35)))]); }); });

  // rounded shingles in rows; one version keeps snow in the joints
  [T.ROOF, T.ROOF2].forEach((t, i) => tile(t, () => {
    const b = noise(8), id = Array.from({ length: 12 }, () => R());
    each((x, y) => { const row = y >> 2, k = y & 3, xx = wrap(x + (row % 2 ? 2 : 0)), c = xx & 3, w = id[(row * 4 + (xx >> 2)) % 12]; const gap = c === 3 || (k === 3 && c !== 1); put(x, y, gap ? P.roof[0] : tone(P.roof.slice(1), .22 + w * .34 + (k === 0 ? -.12 : k === 2 ? .22 : .08) + (b(x, y) - .5) * .2, .15)); });
    if (i) { const a = noise(4, 1); for (let x = 0; x < N; x++) { const d = Math.round(a(x, 0) * 3); for (let y = 0; y < d; y++) put(x, y, P.snow[3 - (y === d - 1 ? 2 : 0)]); } }
  }));

  tile(T.GIFT, () => each((x, y) => { const e = x === 0 || y === 15 ? -1 : y === 0 ? 1 : 0, dot = (x % 6 === 2 && y % 6 === 3) || (x % 6 === 5 && y % 6 === 0); put(x, y, x >= 6 && x <= 9 ? P.gold[x === 6 ? 3 : x === 9 ? 0 : 2 - (y % 4 === 3 ? 1 : 0)] : dot ? P.gold[2] : P.red[Math.max(0, Math.min(3, 2 + e - (y > 11 ? 1 : 0)))]); }));
  tile(T.GIFT_TOP, () => {
    each((x, y) => { const v = x >= 6 && x <= 9, h = y >= 6 && y <= 9; put(x, y, v || h ? P.gold[(v ? x : y) === 6 ? 3 : (v ? x : y) === 9 ? 0 : 2] : P.red[x === 15 || y === 15 ? 1 : 2 + (x === 0 || y === 0 ? 1 : 0)]); });
    [[4, 4], [5, 4], [4, 5], [6, 5], [5, 6], [11, 4], [10, 4], [11, 5], [9, 5], [10, 6], [4, 11], [5, 11], [4, 10], [6, 10], [5, 9], [11, 11], [10, 11], [11, 10], [9, 10], [10, 9]].forEach(([x, y]) => put(x, y, P.gold[y < 8 ? 3 : 1]));
  });
  tile(T.OBSIDIAN, () => { const a = noise(3, 4), b = noise(7); each((x, y) => put(x, y, tone(P.obs, a(x, y) * .5 + b(x, y) * .28, .2))); for (let k = 0; k < 3; k++) { const x = (R() * N) | 0, y = (R() * N) | 0; for (let i = 0; i < 4; i++) put(wrap(x + i), wrap(y - i), P.obs[4]); } });
  // cut bricks with a lit top-left edge and a shaded bottom-right; frost gathers on one version
  [T.BRICK, T.BRICK2].forEach((t, i) => tile(t, () => {
    const b = noise(8), id = Array.from({ length: 8 }, () => R());
    each((x, y) => { const row = y >> 2, k = y & 3, xx = wrap(x + (row % 2 ? 4 : 0)), c = xx & 7, w = id[row * 2 + (xx >> 3)]; put(x, y, k === 3 || c === 7 ? P.brick[0] : tone(P.brick.slice(1), .24 + w * .26 + (b(x, y) - .5) * .25 + (k === 0 || c === 0 ? .22 : 0) - (k === 2 || c === 6 ? .1 : 0), .12)); if (i && k === 0 && b(x, y) > .5) put(x, y, P.snow[2]); });
  }));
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

// Smaller copies of the atlas for far-away blocks (16, 8, 4, 2, 1 pixels per tile). Averaged inside each tile, so
// neighbouring tiles never bleed into each other. This is what stops distant snow and trees from flickering.
export function atlasMips(atlas) {
  const out = [atlas];
  for (let s = TS / 2; s >= 1; s /= 2) {
    const prev = out[out.length - 1], src = prev.getContext('2d').getImageData(0, 0, prev.width, prev.height).data;
    const c = document.createElement('canvas'); c.width = COLS * s; c.height = ROWS * s; const g = c.getContext('2d'), im = g.createImageData(c.width, c.height);
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) for (let k = 0; k < 4; k++) {
      let v = 0; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) v += (src[((y * 2 + b) * prev.width + x * 2 + a) * 4 + k] / 255) ** 2.2;
      im.data[(y * c.width + x) * 4 + k] = Math.round((v / 4) ** (1 / 2.2) * 255);
    }
    g.putImageData(im, 0, 0); out.push(c);
  }
  return out;
}
