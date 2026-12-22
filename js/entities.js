// Characters built from code: the trainer (with verlet scarf), three original creature
// species with procedural animation and behaviour, and the Bakumon obsidian dragon.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { W } from './world.js';

const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
// part: a box whose pivot is at `at` (in parent space), box centre offset by `off` from the pivot
export function part(parent, size, at, off, mat) {
  const g = new THREE.BoxGeometry(size[0], size[1], size[2]); g.translate(off[0], off[1], off[2]);
  const m = new THREE.Mesh(g, mat); m.position.set(at[0], at[1], at[2]); m.castShadow = true; parent.add(m); return m;
}
function pix(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g);
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.userData.canvas = c; return t;
}
const P = (g, c, x, y, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x, y, w, h); };

// ======================= TRAINER =======================
export class Trainer {
  constructor(scene) {
    this.root = new THREE.Group(); scene.add(this.root);
    const skin = '#f2c6a2', hair = '#3b2a22';
    const face = pix(8, 8, g => {
      P(g, skin, 0, 0, 8, 8); P(g, hair, 0, 0, 8, 2); P(g, hair, 0, 2, 1, 2); P(g, hair, 7, 2, 1, 2);
      P(g, '#ffffff', 1, 3, 2, 2); P(g, '#ffffff', 5, 3, 2, 2); P(g, '#2b2350', 2, 3, 1, 2); P(g, '#2b2350', 5, 3, 1, 2);
      P(g, '#e89a8a', 1, 5, 1, 1); P(g, '#e89a8a', 6, 5, 1, 1); P(g, '#a8584f', 3, 6, 2, 1);
    });
    const side = pix(8, 8, g => { P(g, skin, 0, 0, 8, 8); P(g, hair, 0, 0, 8, 3); P(g, hair, 5, 3, 3, 3); });
    const back = pix(8, 8, g => { P(g, hair, 0, 0, 8, 7); P(g, skin, 0, 7, 8, 1); });
    const top = pix(8, 8, g => P(g, hair, 0, 0, 8, 8));
    const ML = t => new THREE.MeshLambertMaterial({ map: t });
    const coat = pix(8, 8, g => { P(g, '#c0303f', 0, 0, 8, 8); P(g, '#a42533', 0, 0, 1, 8); P(g, '#f4efe6', 3, 0, 2, 8); P(g, '#2a2233', 0, 5, 8, 1); P(g, '#ffd36a', 3, 5, 2, 1); });
    const red = lam(0xc0303f), pants = lam(0x2b2f4a), boot = lam(0x3a2418), white = lam(0xf4efe6), mitt = lam(0x2f8f78);
    const R = this.root;
    this.body = new THREE.Group(); R.add(this.body);
    this.legL = part(this.body, [.23, .62, .25], [-.125, .64, 0], [0, -.31, 0], pants);
    this.legR = part(this.body, [.23, .62, .25], [.125, .64, 0], [0, -.31, 0], pants);
    part(this.legL, [.25, .16, .3], [0, -.55, .02], [0, 0, 0], boot); part(this.legR, [.25, .16, .3], [0, -.55, .02], [0, 0, 0], boot);
    this.torso = part(this.body, [.52, .62, .3], [0, .62, 0], [0, .31, 0], [red, red, red, red, ML(coat), red]);
    part(this.torso, [.56, .1, .34], [0, .02, 0], [0, 0, 0], white);
    this.armL = part(this.torso, [.18, .56, .2], [-.36, .56, 0], [0, -.25, 0], red);
    this.armR = part(this.torso, [.18, .56, .2], [.36, .56, 0], [0, -.25, 0], red);
    part(this.armL, [.2, .1, .22], [0, -.46, 0], [0, 0, 0], white); part(this.armR, [.2, .1, .22], [0, -.46, 0], [0, 0, 0], white);
    part(this.armL, [.17, .14, .18], [0, -.57, 0], [0, 0, 0], mitt); part(this.armR, [.17, .14, .18], [0, -.57, 0], [0, 0, 0], mitt);
    this.head = part(this.torso, [.5, .5, .5], [0, .62, 0], [0, .25, 0], [ML(side), ML(side), ML(top), ML(side), ML(face), ML(back)]);
    // santa-style hat with a springy tip
    part(this.head, [.56, .12, .56], [0, .5, 0], [0, .04, 0], white);
    this.hat1 = part(this.head, [.46, .2, .46], [0, .58, 0], [0, .1, 0], red);
    this.hat2 = part(this.hat1, [.32, .2, .32], [0, .2, -.02], [0, .1, 0], red);
    this.hat3 = part(this.hat2, [.2, .2, .2], [0, .2, -.02], [0, .1, 0], red);
    part(this.hat3, [.16, .16, .16], [0, .22, -.04], [0, 0, 0], white);
    // scarf: neck wrap + verlet tail (world space)
    part(this.torso, [.56, .14, .36], [0, .6, 0], [0, 0, 0], lam(0x7b4cff));
    this.scarfMat = [lam(0x7b4cff), lam(0x40d6c0)];
    this.scarfPts = Array.from({ length: 7 }, () => ({ p: V(0, 0, 0), o: V(0, 0, 0) }));
    this.scarf = new THREE.Group(); scene.add(this.scarf);
    this.scarfSeg = this.scarfPts.slice(1).map((_, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(.2, .07, 1), this.scarfMat[i % 2]); m.castShadow = true; this.scarf.add(m); return m; });
    this.phase = 0; this.land = 0; this.hatSpring = { a: 0, v: 0 }; this.inited = false;
  }
  get R() { return this.root; }
  update(dt, st) { // st: {pos, yaw, speed, ground, vy, glide, lookYaw, t}
    const R = this.root; R.position.copy(st.pos); R.rotation.y = st.yaw;
    const sp = Math.min(1, st.speed / 6.5);
    this.phase += dt * (4 + st.speed * 1.55) * (st.ground ? 1 : .2);
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    let lL = s * .9 * sp, lR = -s * .9 * sp, aL = -s * .8 * sp, aR = s * .8 * sp, aZL = 0, aZR = 0, pitch = sp * .12, bob = Math.abs(c) * .07 * sp;
    if (!st.ground) {
      if (st.glide) { lL = .3; lR = .45; aL = 0; aR = 0; aZL = -1.35 + Math.sin(st.t * 9) * .08; aZR = 1.35 - Math.sin(st.t * 9) * .08; pitch = .35; }
      else { const up = st.vy > 0 ? 1 : .5; lL = -.5 * up; lR = .35; aL = -2.4 * up; aR = -2.2 * up; aZL = -.25; aZR = .25; pitch = -.05; }
      bob = 0;
    } else if (sp < .05) { const b = Math.sin(st.t * 2.2); aZL = -.06 - b * .02; aZR = .06 + b * .02; this.torso.scale.y = 1 + b * .012; }
    const k = 1 - Math.pow(.0001, dt);
    const lerp = (o, key, v) => { o.rotation[key] += (v - o.rotation[key]) * k; };
    lerp(this.legL, 'x', lL); lerp(this.legR, 'x', lR); lerp(this.armL, 'x', aL); lerp(this.armR, 'x', aR); lerp(this.armL, 'z', aZL); lerp(this.armR, 'z', aZR);
    lerp(this.body, 'x', pitch);
    // landing squash
    this.land = Math.max(0, this.land - dt * 5);
    this.body.scale.set(1 + this.land * .12, 1 - this.land * .18, 1 + this.land * .12);
    this.body.position.y = bob - this.land * .05;
    // head looks where the camera looks (clamped)
    let dy = st.lookYaw - st.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    lerp(this.head, 'y', Math.max(-.9, Math.min(.9, dy)) * .7);
    // hat tip spring (secondary motion)
    const hs = this.hatSpring, target = -(st.speed * .05) - (st.ground ? 0 : st.vy * .03);
    hs.v += ((target - hs.a) * 90 - hs.v * 9) * dt; hs.a += hs.v * dt;
    this.hat1.rotation.x = hs.a * .4; this.hat2.rotation.x = hs.a * .8; this.hat3.rotation.x = hs.a * 1.2 - .25;
    this.updateScarf(dt, st);
  }
  updateScarf(dt, st) {
    this.root.updateMatrixWorld(true);
    const anchor = V(0, .58, -.18).applyMatrix4(this.torso.matrixWorld);
    const P0 = this.scarfPts;
    if (!this.inited || P0[1].p.distanceTo(anchor) > 2) { P0.forEach((q, i) => { q.p.copy(anchor).add(V(0, -i * .17, -i * .02)); q.o.copy(q.p); }); this.inited = true; }
    P0[0].p.copy(anchor); P0[0].o.copy(anchor);
    const wind = V(Math.sin(st.t * 1.3) * .6, 0, Math.cos(st.t * .9) * .4);
    const d2 = dt * dt;
    for (let i = 1; i < P0.length; i++) {
      const q = P0[i], vel = q.p.clone().sub(q.o).multiplyScalar(.96);
      q.o.copy(q.p);
      q.p.add(vel).add(V(wind.x * d2, -9 * d2 * (st.glide ? .3 : 1), wind.z * d2));
    }
    const L = .17;
    for (let it = 0; it < 4; it++) for (let i = 1; i < P0.length; i++) {
      const a = P0[i - 1].p, b = P0[i].p, d = b.clone().sub(a), len = d.length() || 1e-4, diff = (len - L) / len;
      if (i === 1) b.sub(d.multiplyScalar(diff)); else { a.add(d.clone().multiplyScalar(diff * .5)); b.sub(d.multiplyScalar(diff * .5)); }
    }
    for (let i = 1; i < P0.length; i++) {
      const a = P0[i - 1].p, b = P0[i].p, m = this.scarfSeg[i - 1];
      m.position.copy(a).add(b).multiplyScalar(.5); m.lookAt(b); m.scale.set(1, 1, a.distanceTo(b) + .02);
    }
  }
  setVisible(v) { this.root.visible = v; this.scarf.visible = v; }
}

// ======================= CREATURES =======================
const SPECIES = {
  puffling: { name: 'Puffling', palettes: [['#f4f1ff', '#ffb6d5'], ['#e8f4ff', '#9fd3ff'], ['#fff3e2', '#ffc98a'], ['#efe6ff', '#c29dff']], perk: 'Each Puffling makes you jump higher' },
  frostfox: { name: 'Frostfox', palettes: [['#e9eefc', '#8fa3d8'], ['#f6efe4', '#d9a066'], ['#dfe6ff', '#7b4cff']], perk: 'Frostfoxes sniff out the nearest wish star' },
  sparkit: { name: 'Sparkit', palettes: [['#fff4c2', '#ffb347'], ['#f2e8ff', '#b88cff'], ['#e6fbff', '#5fd8ff']], perk: 'Each Sparkit recharges your wish light and grapple faster' },
  glowmoth: { name: 'Glowmoth', palettes: [['#2a2340', '#4fe3ff'], ['#2a2340', '#ff7ad9'], ['#2a2340', '#ffd36a']], perk: 'Glowmoths light your way and reveal stars on the map' },
};
export { SPECIES };

function creatureFace(body, accent, closed, style) {
  return pix(16, 16, g => {
    P(g, body, 0, 0, 16, 16);
    if (style === 'fox') { P(g, '#ffffff', 0, 9, 16, 7); }
    if (closed) { P(g, '#2b2350', 3, 7, 3, 1); P(g, '#2b2350', 10, 7, 3, 1); }
    else {
      P(g, '#2b2350', 3, 5, 3, 4); P(g, '#2b2350', 10, 5, 3, 4); P(g, '#ffffff', 3, 5, 1, 1); P(g, '#ffffff', 10, 5, 1, 1);
      P(g, '#5a4fa8', 4, 8, 2, 1); P(g, '#5a4fa8', 11, 8, 2, 1);
    }
    P(g, accent, 1, 10, 2, 1); P(g, accent, 13, 10, 2, 1);
    if (style === 'fox') { P(g, '#2b2350', 7, 10, 2, 2); } else { P(g, '#2b2350', 7, 11, 2, 1); }
  });
}

export class Creature {
  constructor(kind, seed, world, home) {
    this.kind = kind; this.world = world; this.R = mulberry32(seed);
    const S = SPECIES[kind], pal = S.palettes[Math.floor(this.R() * S.palettes.length)];
    this.colors = pal; this.name = S.name;
    this.group = new THREE.Group(); this.pos = home.clone(); this.home = home.clone();
    this.vel = V(0, 0, 0); this.yaw = this.R() * 6.28; this.target = null; this.state = 'idle'; this.timer = this.R() * 3; this.ground = true;
    this.party = false; this.slot = 0; this.anim = 0; this.blink = 2 + this.R() * 3; this.blinkT = 0; this.hearts = 0; this.size = 1;
    this.build();
    this.group.position.copy(this.pos);
  }
  build() {
    const [cb, ca] = this.colors, k = this.kind, G = this.group;
    const body = lam(cb, { emissive: new THREE.Color(cb).multiplyScalar(.08) }), acc = lam(ca, { emissive: new THREE.Color(ca).multiplyScalar(.12) });
    this.faceOpen = new THREE.MeshLambertMaterial({ map: creatureFace(cb, ca, false, k === 'frostfox' ? 'fox' : ''), emissive: new THREE.Color(cb).multiplyScalar(.08) });
    this.faceShut = new THREE.MeshLambertMaterial({ map: creatureFace(cb, ca, true, k === 'frostfox' ? 'fox' : ''), emissive: new THREE.Color(cb).multiplyScalar(.08) });
    this.inner = new THREE.Group(); G.add(this.inner);
    if (k === 'puffling') {
      this.size = .8 + this.R() * .35;
      this.bodyM = part(this.inner, [.78, .7, .74], [0, 0, 0], [0, .35, 0], [body, body, body, body, this.faceOpen, body]);
      this.faceSlot = 4;
      part(this.bodyM, [.5, .3, .05], [0, .12, .37], [0, 0, 0], lam('#ffffff'));
      this.earL = part(this.bodyM, [.16, .42, .08], [-.24, .68, 0], [0, .2, 0], acc); this.earR = part(this.bodyM, [.16, .42, .08], [.24, .68, 0], [0, .2, 0], acc);
      this.earL.rotation.z = .25; this.earR.rotation.z = -.25;
      part(this.bodyM, [.22, .22, .22], [0, .3, -.4], [0, 0, 0], lam('#ffffff'));
      this.footL = part(this.inner, [.2, .1, .26], [-.2, 0, .05], [0, .05, 0], acc); this.footR = part(this.inner, [.2, .1, .26], [.2, 0, .05], [0, .05, 0], acc);
      this.ear = { a: 0, v: 0 };
    } else if (k === 'frostfox') {
      this.size = .9 + this.R() * .25;
      this.bodyM = part(this.inner, [.42, .4, .95], [0, .5, 0], [0, 0, 0], body);
      part(this.bodyM, [.36, .12, .6], [0, -.2, .05], [0, 0, 0], lam('#ffffff'));
      this.headM = part(this.bodyM, [.42, .4, .4], [0, .2, .5], [0, .08, .12], [body, body, body, body, this.faceOpen, body]);
      this.faceSlot = 4;
      part(this.headM, [.2, .16, .2], [0, -.04, .4], [0, 0, 0], lam('#ffffff'));
      part(this.headM, [.08, .06, .06], [0, .02, .5], [0, 0, 0], lam('#2b2350'));
      this.earL = part(this.headM, [.13, .26, .06], [-.13, .28, .1], [0, .12, 0], body); this.earR = part(this.headM, [.13, .26, .06], [.13, .28, .1], [0, .12, 0], body);
      part(this.earL, [.07, .12, .02], [0, .14, .035], [0, 0, 0], acc); part(this.earR, [.07, .12, .02], [0, .14, .035], [0, 0, 0], acc);
      this.legs = [[-.13, .35], [.13, .35], [-.13, -.35], [.13, -.35]].map(([x, z]) => { const l = part(this.bodyM, [.11, .42, .12], [x, -.1, z], [0, -.21, 0], body); part(l, [.12, .08, .14], [0, -.4, .02], [0, 0, 0], acc); return l; });
      this.tail = []; let parent = this.bodyM, at = [0, .08, -.47];
      for (let i = 0; i < 4; i++) { const w = [.2, .26, .28, .22][i]; const seg = part(parent, [w, w, .26], at, [0, 0, -.13], i === 3 ? lam('#ffffff') : i === 2 ? acc : body); this.tail.push(seg); parent = seg; at = [0, 0, -.24]; }
      this.tailState = this.tail.map(() => ({ a: 0, v: 0 }));
      this.ear = { a: 0, v: 0 };
    } else if (k === 'sparkit') { // a tiny hovering star spirit
      this.size = .75 + this.R() * .2;
      const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(ca).multiplyScalar(2) }); this.glowMat = glow;
      this.bodyM = part(this.inner, [.36, .36, .36], [0, 0, 0], [0, 0, 0], [body, body, body, body, this.faceOpen, body]);
      this.faceSlot = 4;
      this.points = [[0, .34, 0], [0, -.34, 0], [.34, 0, 0], [-.34, 0, 0]].map(([x, y, z]) => part(this.bodyM, [.16, .16, .16], [x, y, z], [0, 0, 0], glow));
      this.wings = []; this.flyH = 1.2 + this.R() * .8; this.flyPhase = this.R() * 10;
    } else { // glowmoth
      this.size = .8 + this.R() * .3;
      const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(ca).multiplyScalar(2.2) });
      this.glowMat = glow;
      this.bodyM = part(this.inner, [.22, .22, .3], [0, 0, 0], [0, 0, .05], [body, body, body, body, this.faceOpen, body]);
      this.faceSlot = 4;
      this.abd = part(this.bodyM, [.2, .2, .38], [0, -.02, -.1], [0, 0, -.19], glow);
      part(this.bodyM, [.26, .1, .2], [0, .08, .02], [0, 0, 0], lam('#f4efe6'));
      const wm = new THREE.MeshLambertMaterial({ color: new THREE.Color(ca).lerp(new THREE.Color('#ffffff'), .35), transparent: true, opacity: .82, side: THREE.DoubleSide, emissive: new THREE.Color(ca).multiplyScalar(.35) });
      this.wings = [[-1, .06], [1, .06], [-1, -.12], [1, -.12]].map(([sd, z], i) => { const wg = part(this.bodyM, [.5, .02, i < 2 ? .36 : .28], [sd * .1, .08, z], [sd * .25, 0, 0], wm); wg.userData.side = sd; return wg; });
      this.ant = [-1, 1].map(sd => { const a = part(this.bodyM, [.03, .25, .03], [sd * .06, .1, .17], [0, .12, 0], body); a.rotation.set(-.5, 0, sd * -.35); part(a, [.07, .07, .07], [0, .25, 0], [0, 0, 0], glow); return a; });
      this.flyH = 2 + this.R() * 2; this.flyPhase = this.R() * 10;
    }
    this.group.scale.setScalar(this.size);
    G.traverse(o => { if (o.isMesh) o.castShadow = true; });
  }
  setFace(shut) { const m = this.bodyM === this.headM ? null : null; const target = this.headM || this.bodyM; const mats = target.material; if (Array.isArray(mats)) { mats[this.faceSlot] = shut ? this.faceShut : this.faceOpen; } }

  update(dt, t, G) { // G: game context {player, playerSpeed, stillTime, world}
    const w = this.world, pl = G.player, toP = V(pl.x - this.pos.x, 0, pl.z - this.pos.z), dP = toP.length();
    // blink
    this.blink -= dt; if (this.blink < 0) { this.setFace(true); this.blinkT = .12; this.blink = 2 + this.R() * 4; }
    if (this.blinkT > 0) { this.blinkT -= dt; if (this.blinkT <= 0) this.setFace(false); }
    let desired = null, speed = 0;
    if (this.party) {
      const ang = G.playerYaw + Math.PI + (this.slot - (G.partySize - 1) / 2) * .55, r = 2.2 + (this.slot % 2) * .9;
      const tx = pl.x + Math.sin(ang) * r, tz = pl.z + Math.cos(ang) * r;
      desired = V(tx - this.pos.x, 0, tz - this.pos.z); const dd = desired.length();
      speed = dd > .6 ? Math.min(11, dd * 2.6) : 0;
      if (dP > 28) { this.pos.set(pl.x - Math.sin(G.playerYaw) * 2, pl.y + 2, pl.z - Math.cos(G.playerYaw) * 2); this.vel.set(0, 0, 0); }
    } else {
      this.timer -= dt;
      const shy = this.kind === 'frostfox';
      if (shy && dP < 7 && G.playerSpeed > 3.2) { this.state = 'flee'; this.timer = 2.5; }
      else if (shy && dP < 10 && G.stillTime > .8 && this.state !== 'flee') this.state = 'curious';
      else if (this.kind === 'puffling' && dP < 5 && this.state === 'idle' && this.R() < dt * .5) this.state = 'curious';
      if (this.state === 'flee') { desired = toP.clone().multiplyScalar(-1); speed = 6.5; if (this.timer < 0) this.state = 'idle'; }
      else if (this.state === 'curious') { if (dP > 1.9) { desired = toP.clone(); speed = this.kind === 'frostfox' ? 2.2 : 2.6; } if (dP > 12 || (this.kind === 'frostfox' && G.playerSpeed > 3.2)) this.state = 'idle'; }
      else if (this.state === 'wander') {
        if (this.target) { desired = V(this.target.x - this.pos.x, 0, this.target.z - this.pos.z); speed = this.kind === 'frostfox' ? 2.4 : 1.8; if (desired.length() < .6) { this.target = null; this.state = 'idle'; this.timer = 1 + this.R() * 3; } }
        if (this.timer < -8) this.state = 'idle';
      } else if (this.timer < 0) {
        this.state = 'wander'; const a = this.R() * 6.28, r = this.R() * 7;
        this.target = V(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r); this.timer = 0;
      }
    }
    if (this.kind === 'glowmoth' || this.kind === 'sparkit') return this.updateMoth(dt, t, G, desired, speed);
    // walkers: steering + gravity + step-ups via hops
    const want = desired && speed > 0 ? desired.normalize().multiplyScalar(speed) : V(0, 0, 0);
    const acc = this.ground ? 10 : 3;
    this.vel.x += (want.x - this.vel.x) * Math.min(1, acc * dt); this.vel.z += (want.z - this.vel.z) * Math.min(1, acc * dt);
    const hsp = Math.hypot(this.vel.x, this.vel.z);
    if (hsp > .2) { const ty = Math.atan2(this.vel.x, this.vel.z); let d = ty - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 8); }
    else if (dP < 6) { const ty = Math.atan2(toP.x, toP.z); let d = ty - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 3); }
    const ahead = V(this.pos.x + Math.sin(this.yaw) * .6, 0, this.pos.z + Math.cos(this.yaw) * .6);
    const gHere = w.groundBelow(this.pos.x, this.pos.y + .5, this.pos.z), gAhead = w.groundBelow(ahead.x, this.pos.y + 2.2, ahead.z);
    const puffHop = this.kind === 'puffling' && hsp > .3;
    if (this.ground && ((gAhead - this.pos.y > .4 && gAhead - this.pos.y < 2.6 && hsp > .3) || (puffHop && this.anim <= 0))) {
      this.vel.y = gAhead - this.pos.y > .4 ? 7.2 : 4.2; this.ground = false; this.anim = .45;
    }
    if (gAhead - this.pos.y >= 2.6 && hsp > .3) { this.vel.x *= -.3; this.vel.z *= -.3; if (!this.party) { this.target = null; this.state = 'idle'; this.timer = .5; } }
    this.vel.y -= 22 * dt;
    let nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    if (w.solid(nx, this.pos.y + .3, this.pos.z)) nx = this.pos.x; if (w.solid(this.pos.x, this.pos.y + .3, nz)) nz = this.pos.z;
    nx = Math.max(1, Math.min(W - 2, nx)); nz = Math.max(1, Math.min(W - 2, nz));
    this.pos.x = nx; this.pos.z = nz; this.pos.y += this.vel.y * dt;
    const g = w.groundBelow(this.pos.x, this.pos.y + .3, this.pos.z);
    if (this.pos.y <= g) { if (!this.ground && this.vel.y < -5) this.squash = .9; this.pos.y = g; this.vel.y = 0; this.ground = true; } else if (this.pos.y > g + .05) this.ground = false;
    this.anim -= dt;
    this.animate(dt, t, hsp);
  }
  animate(dt, t, hsp) {
    const G = this.group; G.position.copy(this.pos); G.rotation.y = this.yaw;
    this.squash = Math.max(0, (this.squash || 0) - dt * 4);
    if (this.kind === 'puffling') {
      const air = !this.ground, s = this.squash;
      const sy = air ? 1 + Math.min(.18, Math.abs(this.vel.y) * .03) : 1 - s * .25 + Math.sin(t * 3 + this.yaw) * .02;
      const sxz = 1 / Math.sqrt(sy);
      this.inner.scale.set(sxz, sy, sxz);
      const e = this.ear; e.v += ((-this.vel.y * .08 - e.a) * 60 - e.v * 6) * dt; e.a += e.v * dt;
      this.earL.rotation.z = .25 + e.a; this.earR.rotation.z = -.25 - e.a; this.earL.rotation.x = this.earR.rotation.x = -hsp * .05;
      this.footL.rotation.x = air ? .6 : 0; this.footR.rotation.x = air ? .6 : 0;
    } else {
      this.phase = (this.phase || 0) + dt * hsp * 3.4;
      const amp = Math.min(.7, hsp * .22), s = Math.sin(this.phase);
      if (this.ground) { this.legs[0].rotation.x = s * amp; this.legs[3].rotation.x = s * amp; this.legs[1].rotation.x = -s * amp; this.legs[2].rotation.x = -s * amp; }
      else { this.legs[0].rotation.x = this.legs[1].rotation.x = -.7; this.legs[2].rotation.x = this.legs[3].rotation.x = .7; }
      this.bodyM.position.y = .5 + Math.abs(Math.cos(this.phase)) * amp * .08 - this.squash * .08;
      this.bodyM.rotation.x = this.ground ? 0 : -this.vel.y * .04;
      // tail: damped springs driven by turning + motion, with idle sway
      const turn = (this.lastYaw === undefined ? 0 : this.yaw - this.lastYaw) / Math.max(dt, 1e-3); this.lastYaw = this.yaw;
      this.tailState.forEach((ts, i) => { const target = -turn * .06 * (i + 1) + Math.sin(t * 2.4 - i * .7) * (.12 + (hsp < .3 ? .15 : 0)); ts.v += ((target - ts.a) * 70 - ts.v * 7) * dt; ts.a += ts.v * dt; this.tail[i].rotation.y = ts.a; this.tail[i].rotation.x = .25 - i * .02 + (this.ground ? 0 : this.vel.y * .02); });
      const e = this.ear; e.v += ((hsp * .06 - e.a) * 50 - e.v * 5) * dt; e.a += e.v * dt;
      this.earL.rotation.x = this.earR.rotation.x = -e.a;
      this.headM.rotation.x = Math.sin(t * 1.7 + this.yaw) * .06 + (this.state === 'curious' ? -.15 : 0);
      this.headM.rotation.z = this.state === 'curious' ? Math.sin(t * 2) * .25 : 0;
    }
  }
  updateMoth(dt, t, G, desired, speed) {
    const pl = G.player;
    let tx, ty, tz;
    if (this.party) { const a = t * 1.4 + this.slot * 2.1; tx = pl.x + Math.cos(a) * 1.6; tz = pl.z + Math.sin(a) * 1.6; ty = pl.y + 2.3 + Math.sin(t * 2 + this.slot) * .3; }
    else {
      const a = t * .5 + this.flyPhase; tx = this.home.x + Math.sin(a) * 2.5; tz = this.home.z + Math.sin(a * 2) * 1.5;
      ty = Math.max(this.home.y + this.flyH, this.world.groundBelow(tx, this.home.y + this.flyH + 3, tz) + 1.2) + Math.sin(t * 1.7 + this.flyPhase) * .4;
      if (this.state === 'curious' || this.state === 'flee') { /* moths stay near their light */ }
    }
    const k = Math.min(1, dt * (this.party ? 3 : 1.5));
    const dx = (tx - this.pos.x) * k, dz = (tz - this.pos.z) * k;
    this.pos.x += dx; this.pos.z += dz; this.pos.y += (ty - this.pos.y) * k;
    if (Math.abs(dx) + Math.abs(dz) > .001) this.yaw = Math.atan2(dx, dz);
    const G2 = this.group; G2.position.copy(this.pos); G2.rotation.y = this.yaw;
    const f = Math.sin(t * 26 + this.flyPhase);
    this.wings.forEach((wg, i) => { wg.rotation.z = wg.userData.side * (f * .8 + (i > 1 ? .25 : 0)); });
    this.bodyM.rotation.x = Math.sin(t * 3) * .1;
    if (this.points) { this.bodyM.rotation.z = t * 1.6 + this.flyPhase; this.bodyM.rotation.y = Math.sin(t * 2.2) * .4; }
    const pulse = .7 + .3 * Math.sin(t * 3.3 + this.flyPhase);
    this.glowMat.color.set(this.colors[1]).multiplyScalar(1.4 + pulse * 1.4);
  }
}

// ======================= DRAGON (Bakumon obsidian dragon) =======================
export class Dragon {
  constructor(scene, center) {
    this.center = center; this.t = 0; this.n = 30; this.spacing = .82;
    this.root = new THREE.Group(); scene.add(this.root);
    const obs = lam(0x1d1529, { emissive: 0x0a0612 }), obs2 = lam(0x2b1f3d, { emissive: 0x0c0716 }), belly = lam(0x4a3470, { emissive: 0x1a0e2e });
    const purple = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xb48cff).multiplyScalar(4) });
    const horn = lam(0x3a2c4f, { emissive: 0x0d0818 });
    this.segs = [];
    for (let i = 0; i < this.n; i++) {
      const t = i / (this.n - 1), s = i < 3 ? 1.05 : 1.15 * (1 - t * .78) + .12;
      const g = new THREE.Group(); this.root.add(g);
      if (i === 0) { const hg = new THREE.Group(); hg.scale.setScalar(1.55); g.add(hg); this.buildHead(hg, obs, obs2, purple, horn); }
      else {
        part(g, [s * 1.05, s * .95, this.spacing * 1.25], [0, 0, 0], [0, 0, 0], i % 2 ? obs : obs2);
        part(g, [s * .7, s * .2, this.spacing * 1.1], [0, -s * .5, 0], [0, 0, 0], belly);
        if (i % 2 === 0 && i < this.n - 2) { const sp = part(g, [s * .16, s * .55, s * .3], [0, s * .5, 0], [0, s * .25, 0], horn); sp.rotation.x = -.55; const tip = part(sp, [s * .1, s * .2, s * .14], [0, s * .55, 0], [0, .05, 0], purple); tip.rotation.x = -.2; }
      }
      this.segs.push(g);
    }
    // tail spade
    const last = this.segs[this.n - 1]; const sp = part(last, [.9, .1, .7], [0, 0, -.5], [0, 0, -.2], horn); sp.rotation.y = Math.PI / 4;
    // wings on segment 3
    this.wings = [-1, 1].map(sd => this.buildWing(this.segs[3], sd, obs, belly));
    this.hist = []; this.histD = 0;
    this.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  }
  buildHead(g, obs, obs2, purple, horn) {
    // skull: wide back, short deep snout, heavy brow, upward nose horn, three horns swept back
    part(g, [1.5, 1.25, 1.3], [0, 0, 0], [0, 0, 0], obs);
    part(g, [1.05, .8, 1.1], [0, -.12, .95], [0, 0, 0], obs2);              // snout
    this.jaw = part(g, [.95, .32, 1.15], [0, -.55, .35], [0, 0, .5], obs);  // jaw (opens)
    part(g, [1.62, .32, .5], [0, .5, .55], [0, 0, 0], obs2).rotation.x = .28; // brow ridge
    [-1, 1].forEach(sd => {
      const eye = part(g, [.34, .2, .12], [sd * .52, .2, .66], [0, 0, 0], purple); eye.rotation.z = sd * -.3;
      // three horns per side
      [[.48, .55, -.1, .9, .9], [.62, .3, -.35, .7, .75], [.55, .05, -.55, .55, .6]].forEach(([x, y, z, len, w]) => {
        let parent = g, at = [sd * x, y, z], sc = w * .42;
        for (let k = 0; k < 4; k++) {
          const seg = part(parent, [sc, sc, len * .55], at, [0, 0, -len * .27], horn);
          seg.rotation.x = k === 0 ? -.75 : .32; seg.rotation.y = sd * (k === 0 ? -.35 : -.08);
          parent = seg; at = [0, 0, -len * .52]; sc *= .7;
        }
      });
    });
    const nh = part(g, [.22, .55, .24], [0, .3, 1.35], [0, .25, 0], horn); nh.rotation.x = -.35;   // upward nose horn
    part(nh, [.12, .25, .14], [0, .5, 0], [0, .1, 0], horn).rotation.x = -.3;
    this.mouthGlow = part(g, [.7, .08, .9], [0, -.42, .95], [0, 0, 0], purple);
  }
  buildWing(seg, sd, mat, mem) {
    const shoulder = new THREE.Group(); shoulder.position.set(sd * .55, .35, 0); seg.add(shoulder);
    part(shoulder, [2.6, .22, .3], [0, 0, 0], [sd * 1.3, 0, 0], mat);
    const elbow = new THREE.Group(); elbow.position.set(sd * 2.6, 0, 0); shoulder.add(elbow);
    part(elbow, [3, .18, .24], [0, 0, 0], [sd * 1.5, 0, 0], mat);
    // membrane: a fan of thin panels
    const memMat = new THREE.MeshLambertMaterial({ color: 0x3c2a5c, emissive: 0x140a24, side: THREE.DoubleSide, transparent: true, opacity: .95 });
    const mk = (parent, pts) => { const sh = new THREE.Shape(); pts.forEach(([x, z], i) => i ? sh.lineTo(x, z) : sh.moveTo(x, z)); const geo = new THREE.ShapeGeometry(sh); geo.rotateX(Math.PI / 2); const m = new THREE.Mesh(geo, memMat); m.castShadow = true; parent.add(m); return m; };
    mk(shoulder, [[0, 0], [sd * 2.6, 0], [sd * 2.4, -1.9], [sd * 1, -2.4], [0, -1.6]]);
    mk(elbow, [[0, 0], [sd * 3, 0], [sd * 2.6, -1.2], [sd * 1.6, -2.3], [sd * .5, -2.6], [0, -1.9]]);
    return { shoulder, elbow, sd };
  }
  pathPos(t, out) {
    const c = this.center, a = t * .22;
    out.set(c.x + Math.cos(a) * 30 + Math.sin(a * 2.3) * 6, c.y + Math.sin(a * 1.7) * 5 + Math.sin(a * .5) * 3, c.z + Math.sin(a) * 26 + Math.cos(a * 1.9) * 5);
    return out;
  }
  update(dt, override) {
    this.t += dt;
    const head = override || this.pathPos(this.t, new THREE.Vector3());
    const last = this.hist[0];
    if (!last || last.distanceTo(head) > .05) { this.hist.unshift(head.clone()); if (this.hist.length > 900) this.hist.pop(); }
    // place segments by arc length along history
    let si = 0, acc = 0;
    for (let i = 0; i < this.n; i++) {
      const want = i * this.spacing;
      while (si < this.hist.length - 1 && acc + this.hist[si].distanceTo(this.hist[si + 1]) < want) { acc += this.hist[si].distanceTo(this.hist[si + 1]); si++; }
      const a = this.hist[si], b = this.hist[Math.min(si + 1, this.hist.length - 1)];
      const seg = this.segs[i], dl = a.distanceTo(b) || 1, f = Math.min(1, (want - acc) / dl);
      seg.position.copy(a).lerp(b, f);
      const look = i === 0 ? head.clone().add(head.clone().sub(b).normalize()) : this.segs[i - 1].position;
      seg.lookAt(look);
      if (i > 0) seg.rotateZ(Math.sin(this.t * 2 - i * .3) * .05);
    }
    // wings: shoulder + elbow with phase lag for a rolling flap
    const f = this.t * 3.2;
    this.wings.forEach(({ shoulder, elbow, sd }) => { shoulder.rotation.z = sd * (Math.sin(f) * .7 + .1); elbow.rotation.z = sd * (Math.sin(f - 1.1) * .55 + .15); shoulder.rotation.y = sd * -.25; });
    this.jaw.rotation.x = Math.max(0, Math.sin(this.t * .7)) * .35;
    this.mouthGlow.visible = this.jaw.rotation.x > .12;
  }
  get headPos() { return this.segs[0].position; }
}
