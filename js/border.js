// Little Christmas and Bakumon scenes out on the frozen sea, near the edge of the map, and the thank-you boards.
// Blocks are placed at the end of World.generate() without random numbers, so nothing else on the island moves.
// The parts that aren't blocks are in border-mesh.js. No three.js here, so worlds can still be generated in Node.
// order round the edge; a scene with a board opens the Credits page
export const SCENES = [
  { kind: 'desk', board: ['MADE BY\ncerealACE', 'Team Haze \u00b7 how it was made'] }, { kind: 'tree' }, { kind: 'igloo' },
  { kind: 'podium', board: ['THANK YOU\nDK', 'The Professor of Bakumon'] }, { kind: 'sleigh' }, { kind: 'fishing' },
  { kind: 'racks', board: ['THANK YOU\nKYO & DEVS', 'The ones who keep it running'] }, { kind: 'canes' },
  { kind: 'cocoa', board: ['THANK YOU\nSTAFF', 'Helpers to the Professor'] }, { kind: 'globe' }, { kind: 'penguins' },
  { kind: 'scaffold', board: ['THANK YOU\nBUILDERS', 'You made Bakumon a home'] }, { kind: 'signpost' },
  { kind: 'hazefire', board: ['THANK YOU\nTEAM HAZE', 'The crew all over the island'] },
];

export function addBorder(w, B, W, SEA) {
  w.border = []; const y = SEA + 1, used = [], n = SCENES.length;
  const open = (x, z, r) => { for (let c = -r; c <= r; c++) for (let a = -r; a <= r; a++) if (w.topAt(x + a, z + c) !== SEA || w.get(x + a, SEA, z + c) !== B.ICE) return false; return true; };
  SCENES.forEach((s, i) => {
    let spot = null; const at = (i + .5) / n * 4;
    for (let k = 0; k < 60 && !spot; k++) { // slide along the edge, then a bit inland, until there is a clear patch of ice
      const u = ((at + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * .02) % 4 + 4) % 4, side = Math.floor(u), f = u - side;
      for (const inset of [10, 13, 7, 16]) {
        const a = Math.round(inset + f * (W - 1 - inset * 2)), b = W - 1 - inset, [x, z] = [[a, inset], [b, a], [W - 1 - a, b], [inset, W - 1 - a]][side];
        if (!open(x, z, 4) || used.some(q => Math.hypot(q[0] - x, q[1] - z) < 14) || w.stars.some(t => Math.hypot(t.x - x, t.z - z) < 10)) continue;
        spot = { x, z, face: side }; break;
      }
    }
    if (!spot) return;
    used.push([spot.x, spot.z]);
    // local axes: f = towards the island, r = to the right of someone looking at the scene from the island
    const [fx, fz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][spot.face], off = { cocoa: -3.3, scaffold: -3.9 }[s.kind] || 0, e = { ...s, x: spot.x, z: spot.z, y, fx, fz, yaw: Math.atan2(fx, fz), bx: spot.x + fz * off, bz: spot.z - fx * off };
    const put = (r, up, f, b) => { const x = spot.x + fz * r + fx * f, z = spot.z - fx * r + fz * f; w.set(x, y + up, z, b); w.recomputeTop(x, z); };
    if (s.kind === 'igloo') { for (let a = -2; a <= 2; a++) for (let c = -2; c <= 2; c++) for (let h = 0; h < 3; h++) { const d = a * a + c * c + h * h * 1.3; if (d <= 8.4 && d > 3.2 && !(a === 0 && c > 0 && h < 2)) put(a, h, c, B.SNOW); } put(0, 0, -1, B.LANTERN); }
    if (s.kind === 'tree') { put(0, 0, -1, B.LOG); [[2, 1], [1, 2], [1, 3], [0, 4], [0, 5]].forEach(([r, h]) => { for (let a = -r; a <= r; a++) for (let c = -r; c <= r; c++) if (Math.abs(a) + Math.abs(c) <= r + (r > 1 ? 1 : 0)) put(a, h, c - 1, B.LEAVES); }); put(0, 6, -1, B.LANTERN); put(2, 0, 1, B.GIFT); put(-2, 0, 1, B.GIFT); }
    if (s.kind === 'canes' || s.kind === 'signpost') { put(3, 0, 0, B.GIFT); }
    if (s.kind === 'fishing') { put(0, -1, 0, B.CRYSTAL); put(-2, 0, 0, B.LOG); }
    if (s.kind === 'scaffold') { for (let a = -2; a <= 1; a++) for (let h = 0; h < 3 - Math.max(0, a + 1); h++) put(a, h, -2, (a + h) & 1 ? B.BRICK : B.COBBLE); put(3, 0, -1, B.PLANKS); }
    if (s.kind === 'cocoa') { for (let a = -1; a <= 1; a++) put(a, 0, -1, B.PLANKS); }
    if (s.kind === 'hazefire') { put(-2, 0, 1, B.LOG); put(2, 0, 1, B.LOG); }
    if (s.board) { put(3, 0, -2, B.LOG); put(3, 1, -2, B.LANTERN); }
    w.border.push(e);
  });
}
