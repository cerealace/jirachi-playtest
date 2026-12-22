// Ways up without the grapple or placing blocks: small ledges winding round every tall structure.
// Runs last in World.generate() and uses no random numbers, so it never moves a wish or anything else on the island.
//   1. flood from the spawn with what a player can really do (step or jump up 1, hop a 1-block gap, drop down)
//   2. for each top that the flood didn't reach, find the route that needs the fewest new blocks and build it
// world.climbs lists what was built: { kind, x, z, path: [[x, y, z], ...] } (cells to stand in, bottom to top).
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];

const cache = new Map(); // seed -> what was built, so restarting on the same island is instant

export function addClimbs(w, B, W, H) {
  const seen = cache.get(w.seed);
  if (seen) { seen.put.forEach(([x, y, z, b]) => w.set(x, y, z, b)); seen.put.forEach(([x, , z]) => w.recomputeTop(x, z)); w.climbs = seen.climbs; w.climbMisses = seen.misses; w.onFoot = seen.onFoot; return; }
  const put = [];
  const id = (x, y, z) => (y * W + z) * W + x, inside = (x, y, z) => x > 1 && z > 1 && x < W - 2 && z < W - 2 && y > 1 && y < H + 3;
  const air = (x, y, z) => y >= H || w.v[(y * W + z) * W + x] === B.AIR; // callers stay inside the map (see inside())
  const free = (x, y, z) => air(x, y, z) && air(x, y + 1, z);
  // can you get across from (x,y,z) towards d, ending dy higher? (only checks the space in between)
  const clear = (x, y, z, dx, dz, dy) => {
    if (dy > 0 && !air(x, y + 2, z)) return false;
    const top = y + Math.max(0, dy), ok = (cx, cz) => air(cx, top, cz) && air(cx, top + 1, cz);
    if (Math.abs(dx) === 2 || Math.abs(dz) === 2) return ok(x + dx / 2, z + dz / 2) && air(x + dx / 2, top + 2, z + dz / 2) && air(x, y + 2, z);
    if (dx && dz) return ok(x + dx, z) && ok(x, z + dz);
    return true;
  };

  // ---- where a player can stand and get to on foot
  const reach = new Uint8Array(W * W * (H + 4));
  const flood = starts => {
    const st = []; for (const s of starts) { const k = id(...s); if (!reach[k]) { reach[k] = 1; st.push(k); } }
    while (st.length) {
      const k = st.pop(), x = k % W, r = (k - x) / W, z = r % W, y = (r - z) / W;
      for (let i = 0; i < 12; i++) {
        const dx = DIRS[i][0], dz = DIRS[i][1], nx = x + dx, nz = z + dz;
        for (let dy = 1; dy >= 0; dy--) {
          const ny = y + dy; if (!inside(nx, ny, nz) || !free(nx, ny, nz)) continue;
          let gy = ny; if (dy === 0) while (gy > 2 && air(nx, gy - 1, nz)) gy--; // walk or fall
          const g = id(nx, gy, nz); if (reach[g] || air(nx, gy - 1, nz) || !clear(x, y, z, dx, dz, dy)) continue;
          reach[g] = 1; st.push(g);
        }
      }
    }
  };
  flood([[Math.floor(w.spawn.x), w.spawn.y, Math.floor(w.spawn.z)]]);

  // ---- one route up, turning one way round the structure (sense = 1 or -1) so it never crosses over itself
  const nearStar = (x, y, z) => w.stars.some(s => Math.abs(Math.floor(s.x) - x) < 2 && Math.abs(Math.floor(s.z) - z) < 2 && Math.abs(Math.floor(s.y) - y) < 4);
  const route = (g, sense) => {
    const R = g.r + 5, best = new Map(), from = new Map(), ledge = new Map(), buckets = [];
    const push = (c, k, s, f, blocks) => { if ((best.get(k) ?? 1e9) <= c) return; best.set(k, c); from.set(k, { s, f, blocks }); (buckets[c] = buckets[c] || []).push([k, s]); };
    for (let z = g.z - R; z <= g.z + R; z++) for (let x = g.x - R; x <= g.x + R; x++) for (let y = 2; y < g.goal; y++) if (inside(x, y, z) && reach[id(x, y, z)] && w.get(x, y - 1, z) !== B.LEAVES) push(0, id(x, y, z), [x, y, z], null, null);
    // what it takes to be able to stand at (x,y,z): nothing, a ledge on the wall, or a short pillar
    const build = (x, y, z, beside) => {
      const f = y - 1; if (!air(x, f, z)) return w.get(x, f, z) === B.LEAVES ? null : { c: 0, b: null };
      const memo = ledge.get(id(x, y, z)); if (memo !== undefined && (memo || !beside)) return memo;
      const o = place(x, f, z); if (o !== null || !beside) { ledge.set(id(x, y, z), o); return o; }
      return blocked(x, f, z) ? null : { c: 9, b: [[x, f, z]] }; // held by the step you came from
    };
    const blocked = (x, f, z) => {
      if (nearStar(x, f, z)) return true;
      for (const a of g.avoid) if (Math.abs(a[0] - x) <= a[2] && Math.abs(a[1] - z) <= a[2]) return true;
      for (let d = 0; d < 3; d++) if (reach[id(x, f - d, z)]) { const b = w.get(x, f - d - 1, z); if (b === B.PLANKS || b === B.LOG || b === B.ICE) return true; } // keep bridges and floors walkable
      return false;
    };
    const place = (x, f, z) => {
      if (blocked(x, f, z)) return null;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if ((dx || dz) && !air(x + dx, f, z + dz) && w.get(x + dx, f, z + dz) !== B.LEAVES) return { c: 6, b: [[x, f, z]] };
      for (const [dx, dz] of DIRS.slice(0, 4)) for (const dy of [1, -1]) if (!air(x + dx, f + dy, z + dz) && w.get(x + dx, f + dy, z + dz) !== B.LEAVES) return { c: 9, b: [[x, f, z]] }; // a bracket under an overhang
      const b = []; let py = f; while (py > 2 && air(x, py, z)) { b.push([x, py, z]); py--; if (b.length > 5) return null; }
      return w.get(x, py, z) === B.LEAVES ? null : { c: 5 + b.length * 2, b };
    };
    for (let c = 0; c < buckets.length; c++) for (const [k, s] of buckets[c] || []) {
      if (best.get(k) !== c) continue;
      const [x, y, z] = s;
      if (y >= g.goal && Math.abs(x - g.x) <= g.r && Math.abs(z - g.z) <= g.r && !from.get(k).blocks) { // reached the top: walk the route back
        const path = [], blocks = []; for (let q = k; q != null; q = from.get(q).f) { const o = from.get(q); path.unshift(o.s); if (o.blocks) blocks.push(...o.blocks); }
        return { c, path, blocks };
      }
      for (const [dx, dz] of DIRS) {
        const nx = x + dx, nz = z + dz, rx = x - g.x, rz = z - g.z, cross = (rx * dz - rz * dx) * sense;
        if (Math.abs(nx - g.x) > R || Math.abs(nz - g.z) > R) continue;
        if (cross < 0 || (cross === 0 && rx * dx + rz * dz > 0)) continue;
        for (const dy of [1, 0]) {
          const ny = y + dy; if (!inside(nx, ny, nz) || (best.get(id(nx, ny, nz)) ?? 1e9) <= c + 1 || !free(nx, ny, nz) || !clear(x, y, z, dx, dz, dy)) continue;
          const o = build(nx, ny, nz, Math.abs(dx) + Math.abs(dz) === 1); if (!o) continue;
          push(c + 1 + o.c, id(nx, ny, nz), [nx, ny, nz], k, o.b);
        }
      }
    }
    return null;
  };

  // ---- everything worth getting on top of
  const goals = [];
  for (const l of w.landmarks || []) {
    const r = { skyreach: 3, 'skyreach-tower': 2, monolith: 2, barn: 6, ruin: 4, spire: 3, arch: 6 }[l.kind];
    let goal = w.topAt(l.x, l.z); if (l.kind === 'ruin') for (const a of [-4, 4]) for (const b of [-4, 4]) goal = Math.max(goal, w.topAt(l.x + a, l.z + b) + 1);
    goals.push({ kind: l.kind, x: l.x, z: l.z, r, goal, mat: l.kind === 'barn' ? B.PLANKS : l.kind === 'monolith' || l.kind === 'spire' || l.kind === 'arch' ? B.COBBLE : B.BRICK });
  }
  for (const c of w.cabins || []) goals.push({ kind: 'cabin', x: c.x, z: c.z, r: 3, goal: w.topAt(c.x, c.z), mat: B.PLANKS, door: [c.x + c.door.x * 1.6, c.z + c.door.z * 1.6, 2.5] });
  w.climbs = []; w.climbMisses = [];
  const reached = g => { for (let z = g.z - g.r; z <= g.z + g.r; z++) for (let x = g.x - g.r; x <= g.x + g.r; x++) for (let y = g.goal; y < g.goal + 4; y++) if (reach[id(x, y, z)]) return true; return false; };
  for (let pass = 0, left = goals; pass < 3 && left.length; pass++) { const again = []; for (const g of left) { // later passes: a neighbour's ledges may have opened a way
    if (reached(g)) continue;
    g.avoid = [...(w.boards || []).map(b => [b.x, b.z, 2]), ...(g.door ? [g.door] : [])];
    const opts = [route(g, 1), route(g, -1)].filter(Boolean).sort((a, b) => a.c - b.c);
    let done = false;
    for (const o of opts) {
      const old = o.blocks.map(([x, y, z]) => w.get(x, y, z)); o.blocks.forEach(([x, y, z]) => w.set(x, y, z, g.mat));
      // still walkable with every ledge in place?
      const ok = o.path.every(([x, y, z], i) => free(x, y, z) && !air(x, y - 1, z) && (!i || clear(...o.path[i - 1], x - o.path[i - 1][0], z - o.path[i - 1][2], y - o.path[i - 1][1])));
      if (!ok) { o.blocks.forEach(([x, y, z], i) => w.set(x, y, z, old[i])); continue; }
      o.blocks.forEach(([x, , z]) => w.recomputeTop(x, z));
      o.blocks.forEach(([x, y, z]) => put.push([x, y, z, g.mat])); flood(o.path); w.climbs.push({ kind: g.kind, x: g.x, z: g.z, path: o.path, blocks: o.blocks.length }); done = true; break;
    }
    if (!done) again.push(g);
  } if (again.length === left.length) pass = 9; left = again; w.climbMisses = again.map(g => g.kind + '@' + g.x + ',' + g.z); }
  // for checks: which wishes can be reached on foot
  w.onFoot = w.stars.map(s => { for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (let dy = -2; dy <= 1; dy++) if (reach[id(Math.floor(s.x) + dx, Math.floor(s.y) + dy, Math.floor(s.z) + dz)]) return true; return false; });
  cache.set(w.seed, { put, climbs: w.climbs, misses: w.climbMisses, onFoot: w.onFoot }); if (cache.size > 4) cache.delete(cache.keys().next().value);
}
