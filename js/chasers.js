// The night hunters: four original chasers built from code, each with its own body,
// animation and way of moving. One leads each run; at 11/12 wishes they all come out.
import * as THREE from 'three';
import { part } from './entities.js';
import { W } from './world.js';
import { CONFIG } from './config.js';

const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
const glow = c => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(3) });
function pix(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g);
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const P = (g, c, x, y, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
function fur(base, dark, light, seed = 1) {
  let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return pix(16, 16, g => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) P(g, r() < .2 ? dark : r() < .15 ? light : base, x, y); });
}

export const CHASERS = {
  yeti: { name: 'the Yeti', title: 'The Yeti', caught: 'The Yeti carried you off into the mountains!', speed: 5.0, climb: 2.2, leap: 13, fly: false, sound: 'roar', hint: 'Fast and strong. It leaps over walls.', ability: 'Snow Stomp', abilityHint: 'Crouches, then leaps and slams the ground. Getting caught in the blast slows you for a moment.' },
  claus: { name: 'Sack Claus', title: 'Sack Claus', caught: 'Sack Claus stuffed you in his sack!', speed: 4.4, climb: 1.2, leap: 10, fly: false, sound: 'hoho', hint: 'Slow, but his sack has a long reach.', reach: 2.1, ability: 'Present Box', abilityHint: 'Slams a ring of presents round you every few seconds, two blocks high. Break a top present and jump out, use jump boost, or grapple away.' },
  krampus: { name: 'Krampus', title: 'Krampus', caught: 'Krampus dragged you away in chains!', speed: 4.7, climb: 3.2, leap: 12, fly: false, sound: 'chains', hint: 'Climbs anything. Keep moving.', ability: 'Chain Rush', abilityHint: 'Rattles its chains, then charges in a straight line for a second.' },
  wraith: { name: 'the Snow Wraith', title: 'The Snow Wraith', caught: 'The Snow Wraith froze you solid!', speed: 3.6, climb: 99, leap: 0, fly: true, sound: 'wail', hint: 'Slow, but it floats through walls.', ability: 'Blink', abilityHint: 'A cold shimmer appears near you, then the Wraith steps out of it.' },
};

export class Chaser {
  constructor(scene, type, pos) {
    this.type = type; this.def = CHASERS[type];
    this.group = new THREE.Group(); scene.add(this.group);
    this.pos = pos.clone(); this.vel = new THREE.Vector3(); this.yaw = 0; this.ground = false; this.t = Math.random() * 10;
    this.stuck = 0; this.above = 0; this.phase = 0; this.lastDist = 1e9; this.rise = 1; this.attack = 0;
    this.paused = 0; this.nextPause = undefined; this.fleeT = 0;
    this.abilCd = 7 + Math.random() * 5; this.abil = null; this.abilT = 0; this.dashT = 0;
    this.build();
    this.group.position.copy(this.pos);
  }
  build() {
    const G = this.group, k = this.type; this.inner = new THREE.Group(); G.add(this.inner); const I = this.inner;
    if (k === 'yeti') {
      const furT = fur('#eef3ff', '#c9d4f2', '#ffffff', 7), furM = new THREE.MeshLambertMaterial({ map: furT });
      const face = pix(16, 16, g => { P(g, '#7d93c9', 0, 0, 16, 16); P(g, '#eef3ff', 0, 0, 16, 3); P(g, '#2a2147', 2, 5, 5, 2); P(g, '#2a2147', 9, 5, 5, 2); P(g, '#ffffff', 3, 6, 3, 2); P(g, '#ffffff', 10, 6, 3, 2); P(g, '#3a2b55', 4, 10, 8, 4); P(g, '#ffffff', 5, 10, 1, 2); P(g, '#ffffff', 10, 10, 1, 2); P(g, '#c05a72', 6, 13, 4, 1); });
      const faceM = new THREE.MeshLambertMaterial({ map: face });
      this.legs = [-1, 1].map(s => part(I, [.45, .8, .5], [s * .33, .8, 0], [0, -.4, 0], furM));
      this.torso = part(I, [1.3, 1.25, .95], [0, .8, 0], [0, .62, 0], furM);
      part(this.torso, [.9, .75, .1], [0, .55, .48], [0, 0, 0], lam(0xc9d4f2));
      this.head = part(this.torso, [.9, .8, .85], [0, 1.25, .05], [0, .38, .05], [furM, furM, furM, furM, faceM, furM]);
      [-1, 1].forEach(s => { const h = part(this.head, [.14, .34, .14], [s * .35, .78, 0], [0, .16, 0], lam(0x8ba0d6)); h.rotation.z = -s * .5; });
      this.eyes = [-1, 1].map(s => part(this.head, [.14, .08, .02], [s * .2, .48, .48], [0, 0, 0], glow(0x7fe7ff)));
      this.arms = [-1, 1].map(s => { const a = part(this.torso, [.38, 1.35, .42], [s * .84, 1.1, 0], [0, -.62, 0], furM); part(a, [.42, .3, .46], [0, -1.35, .02], [0, 0, 0], lam(0x7d93c9)); return a; });
      this.grab = new THREE.Object3D(); this.grab.position.set(0, .9, .9); this.torso.add(this.grab);
    } else if (k === 'claus') {
      const red = lam(0xb3202d), white = lam(0xf4efe6), black = lam(0x1b1326), skin = lam(0xe9b89a), sack = lam(0x7a5434);
      const face = pix(16, 16, g => { P(g, '#e9b89a', 0, 0, 16, 16); P(g, '#f4efe6', 0, 9, 16, 7); P(g, '#f4efe6', 1, 3, 5, 1); P(g, '#f4efe6', 10, 3, 5, 1); P(g, '#1b1326', 3, 5, 3, 2); P(g, '#1b1326', 10, 5, 3, 2); P(g, '#ff3a3a', 4, 5, 1, 1); P(g, '#ff3a3a', 11, 5, 1, 1); P(g, '#d47a6a', 7, 7, 2, 2); P(g, '#3a2020', 5, 11, 6, 1); });
      const faceM = new THREE.MeshLambertMaterial({ map: face });
      this.legs = [-1, 1].map(s => { const l = part(I, [.36, .65, .4], [s * .3, .65, 0], [0, -.33, 0], red); part(l, [.4, .22, .5], [0, -.58, .05], [0, 0, 0], black); return l; });
      this.torso = part(I, [1.45, 1.2, 1.2], [0, .65, 0], [0, .6, 0], red);
      part(this.torso, [1.5, .18, 1.25], [0, .35, 0], [0, 0, 0], black); part(this.torso, [.3, .22, .05], [0, .35, .63], [0, 0, 0], lam(0xffd36a, { emissive: 0x332200 }));
      part(this.torso, [.25, 1.2, .05], [0, .6, .61], [0, 0, 0], white);
      this.head = part(this.torso, [.78, .72, .72], [0, 1.2, .05], [0, .36, 0], [skin, skin, skin, skin, faceM, skin]);
      part(this.head, [.86, .5, .3], [0, .05, .32], [0, 0, 0], white); // beard
      part(this.head, [.86, .16, .82], [0, .74, 0], [0, 0, 0], white);
      const h1 = part(this.head, [.68, .3, .68], [0, .82, -.02], [0, .15, 0], red); const h2 = part(h1, [.42, .3, .42], [0, .3, -.06], [0, .15, 0], red); h2.rotation.x = -.5;
      part(h2, [.22, .22, .22], [0, .34, -.05], [0, 0, 0], white);
      this.eyes = [];
      this.arms = [-1, 1].map(s => { const a = part(this.torso, [.34, .95, .4], [s * .9, 1.05, 0], [0, -.45, 0], red); part(a, [.38, .2, .44], [0, -.92, 0], [0, 0, 0], white); part(a, [.32, .22, .36], [0, -1.08, 0], [0, 0, 0], black); return a; });
      this.sack = new THREE.Group(); this.sack.position.set(-.3, 1.35, -.75); this.torso.add(this.sack);
      part(this.sack, [1.25, 1.35, 1.05], [0, 0, 0], [0, 0, 0], sack); part(this.sack, [.6, .3, .5], [.1, .75, .1], [0, 0, 0], sack); part(this.sack, [.7, .08, .55], [.1, .62, .1], [0, 0, 0], lam(0xffd36a));
      this.sack.rotation.z = .35;
      this.grab = new THREE.Object3D(); this.grab.position.set(0, .2, 0); this.sack.add(this.grab);
    } else if (k === 'krampus') {
      const furT = fur('#3a2418', '#24160e', '#55372a', 3), furM = new THREE.MeshLambertMaterial({ map: furT });
      const face = pix(16, 16, g => { P(g, '#3a2418', 0, 0, 16, 16); P(g, '#1a100b', 2, 4, 5, 3); P(g, '#1a100b', 9, 4, 5, 3); P(g, '#ffd23a', 3, 5, 3, 1); P(g, '#ffd23a', 10, 5, 3, 1); P(g, '#1a100b', 4, 10, 8, 3); P(g, '#f4efe6', 4, 10, 1, 2); P(g, '#f4efe6', 11, 10, 1, 2); });
      const faceM = new THREE.MeshLambertMaterial({ map: face }), horn = lam(0x8b7a66), chain = lam(0xb9a26a, { emissive: 0x2a2008 });
      this.legs = [-1, 1].map(s => { const l = part(I, [.32, .95, .38], [s * .26, .95, 0], [0, -.47, 0], furM); part(l, [.34, .2, .44], [0, -.9, .04], [0, 0, 0], lam(0x15100c)); return l; });
      this.torso = part(I, [.95, 1.15, .7], [0, .95, 0], [0, .58, 0], furM); this.torso.rotation.x = .3;
      this.head = part(this.torso, [.72, .68, .72], [0, 1.15, .18], [0, .3, .08], [furM, furM, furM, furM, faceM, furM]);
      [-1, 1].forEach(s => { let p = this.head, at = [s * .28, .62, 0], sc = .2; for (let i = 0; i < 4; i++) { const h = part(p, [sc, .3, sc], at, [0, .15, 0], horn); h.rotation.z = -s * (i ? .55 : .2); h.rotation.x = -.35; p = h; at = [0, .28, 0]; sc *= .78; } });
      this.tongue = part(this.head, [.14, .05, .55], [0, .08, .44], [0, 0, .26], lam(0xc0304a)); this.tongue.rotation.x = .35;
      this.eyes = [-1, 1].map(s => part(this.head, [.14, .06, .02], [s * .17, .4, .45], [0, 0, 0], glow(0xffc23a)));
      this.arms = [-1, 1].map(s => { const a = part(this.torso, [.26, 1.15, .3], [s * .6, 1.0, 0], [0, -.55, 0], furM); part(a, [.3, .22, .3], [0, -1.15, 0], [0, 0, 0], lam(0x15100c)); return a; });
      this.chain = []; for (let i = 0; i < 7; i++) { const c = part(this.arms[1], [.1, .14, .05], [0, -1.25 - i * .14, 0], [0, 0, 0], chain); c.rotation.y = i % 2 ? Math.PI / 2 : 0; this.chain.push(c); }
      this.grab = new THREE.Object3D(); this.grab.position.set(.6, .2, -.6); this.torso.add(this.grab);
    } else {
      const ice = new THREE.MeshLambertMaterial({ color: 0xbfe6ff, transparent: true, opacity: .78, emissive: 0x2a5a8a });
      const ice2 = new THREE.MeshLambertMaterial({ color: 0xe8f6ff, transparent: true, opacity: .6, emissive: 0x3a6a9a });
      this.robe = [];
      for (let i = 0; i < 5; i++) { const w = .55 + i * .16; const r = part(I, [w, .42, w * .8], [0, 1.9 - i * .38, 0], [0, 0, 0], i % 2 ? ice2 : ice); this.robe.push(r); }
      this.torso = I;
      const hood = part(I, [.8, .78, .78], [0, 2.3, 0], [0, 0, 0], ice);
      part(hood, [.6, .55, .1], [0, -.04, .37], [0, 0, 0], lam(0x0a1630));
      this.eyes = [-1, 1].map(s => part(hood, [.14, .1, .02], [s * .14, 0, .43], [0, 0, 0], glow(0x4ff0ff)));
      this.head = hood;
      this.arms = [-1, 1].map(s => { const a = part(I, [.22, .95, .22], [s * .55, 2.0, .1], [0, -.45, 0], ice2); return a; });
      this.legs = [];
      this.grab = new THREE.Object3D(); this.grab.position.set(0, 1.4, .8); I.add(this.grab);
    }
    G.traverse(o => { if (o.isMesh) o.castShadow = true; });
  }
  update(dt, t, ctx) { // ctx: {player, world, mul, frozen}
    this.t += dt;
    const D = this.def, w = ctx.world, p = ctx.player, G = this.group;
    // rise out of the snow when spawned
    if (this.rise > 0) { this.rise = Math.max(0, this.rise - dt * 1.2); }
    const to = new THREE.Vector3(p.x - this.pos.x, (p.y + .9) - (this.pos.y + 1), p.z - this.pos.z);
    const dh = Math.hypot(to.x, to.z), dist = to.length(); this.lookYaw = Math.atan2(to.x, to.z); this.idleNow = this.paused > 0;
    // random pauses: they come less often the more wishes you hold, but how long each lasts is always a gamble
    const found = ctx.found || 0, gap = () => (1.5 + found * 2) * (.5 + Math.random());
    if (this.nextPause === undefined) this.nextPause = gap();
    this.fleeT = Math.max(0, this.fleeT - dt);
    if (this.rise <= 0 && !this.leaving && !this.fleeT && !ctx.noPause) {
      if (this.paused > 0) { this.paused -= dt; if (this.paused <= 0) { this.paused = 0; this.nextPause = gap(); } }
      else { this.nextPause -= dt; if (this.nextPause <= 0) { this.paused = .7 + Math.random() * 2.6; this.pauseYaw = this.yaw; } }
    }
    const fleeing = this.fleeT > 0;
    // one special move per hunter, always telegraphed by a wind-up so it can be dodged
    if (this.abil) { this.abilT -= dt; if (fleeing || this.leaving) this.abil = null; else if (this.abilT <= 0) this.useAbility(ctx, to, dh); }
    else if (ctx.abilities !== false && !fleeing && !this.leaving && this.rise <= 0 && this.paused <= 0) {
      this.abilCd -= dt / (ctx.cdMul || 1); // cdMul .4 = cooldowns last 40% as long
      const R = { yeti: [3, 11], claus: [6, 18], krampus: [4, 15], wraith: [11, 28] }[this.type];
      if (this.abilCd <= 0 && dh > R[0] && dh < R[1] && (this.ground || D.fly)) { this.abil = 'wind'; this.abilT = this.type === 'wraith' ? 1.1 : this.type === 'claus' ? CONFIG.presentBox.windup : .75; this.windup(ctx, to, dh); }
    }
    this.dashT = Math.max(0, this.dashT - dt);
    const winding = this.abil === 'wind', idle = (this.paused > 0 || winding) && !fleeing;
    if (fleeing) { to.x = -to.x; to.z = -to.z; to.y = 0; }
    // steering: the heading can only turn so fast, so a sharp sidestep up close makes it overshoot (juke it!)
    const tgt = Math.atan2(to.x, to.z); if (this.heading === undefined) this.heading = tgt;
    let dd = tgt - this.heading; dd = Math.atan2(Math.sin(dd), Math.cos(dd));
    const tr = (ctx.turn || 2.5) * (this.dashT > 0 ? .45 : 1) * (fleeing || idle ? 2.5 : 1);
    this.heading += Math.max(-tr * dt, Math.min(tr * dt, dd));
    const align = Math.max(.3, Math.cos(dd)); // it slows down while it's still turning round
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
    const spd = D.speed * ctx.mul * align * (this.rise > 0 || this.leaving || idle ? 0 : fleeing ? 1.25 : this.dashT > 0 ? 1.4 : 1);
    if (D.fly) {
      const dir = new THREE.Vector3(hx * dh, to.y, hz * dh).normalize();
      this.vel.lerp(dir.multiplyScalar(spd), Math.min(1, dt * 2));
      this.pos.addScaledVector(this.vel, dt);
      const g = w.groundBelow(this.pos.x, this.pos.y + 1, this.pos.z);
      if (this.pos.y < g - 1.5 && dh > 3) this.pos.y += dt * 2; // drifts up out of the ground when far
    } else {
      const want = dh > .2 ? new THREE.Vector3(hx, 0, hz).multiplyScalar(spd) : new THREE.Vector3();
      const acc = this.ground ? 9 : this.stomping ? 0 : 2.5;
      this.vel.x += (want.x - this.vel.x) * Math.min(1, acc * dt); this.vel.z += (want.z - this.vel.z) * Math.min(1, acc * dt);
      const hs = Math.hypot(this.vel.x, this.vel.z);
      const ax = this.pos.x + (this.vel.x / (hs || 1)) * .9, az = this.pos.z + (this.vel.z / (hs || 1)) * .9;
      const gAhead = w.groundBelow(ax, this.pos.y + D.climb + .5, az);
      if (this.ground && hs > .5 && gAhead - this.pos.y > .4) {
        if (gAhead - this.pos.y <= D.climb + .1) { this.vel.y = Math.sqrt(2 * 26 * (gAhead - this.pos.y + .6)); this.ground = false; }
      }
      // Can't reach you? It escalates in fair steps instead of jumping straight onto you:
      //  level 1 (stuck 1.6 s): a small hop over the obstacle, no higher than it can climb + 1.5 blocks
      //  level 2 (no way to you for 4 s): a big leap that always lands at least 3 blocks short of you
      //  level 3 (no way to you for 9 s): it burrows into the snow and resurfaces 14-20 blocks away on the
      //  ground near you, rising slowly. It can never catch you while leaping, burrowing or rising.
      this.lvl2Cd = Math.max(0, (this.lvl2Cd || 0) - dt); this.lvl3Cd = Math.max(0, (this.lvl3Cd || 0) - dt);
      if (this.ground) {
        const moved = this.lastPos ? Math.hypot(this.pos.x - this.lastPos.x, this.pos.z - this.lastPos.z) : 1;
        this.stuck = moved < dt * spd * .3 && dh > 2 ? this.stuck + dt : Math.max(0, this.stuck - dt);
        this.lastPos = { x: this.pos.x, z: this.pos.z };
        this.above = p.y - this.pos.y > Math.min(D.climb, 3) + .6 && dh < 10 ? this.above + dt : Math.max(0, this.above - dt);
        const blocked = (this.stuck > .3 || this.above > .3) && !fleeing && !idle;
        this.unreach = blocked ? (this.unreach || 0) + dt : (idle || fleeing) ? (this.unreach || 0) : Math.max(0, (this.unreach || 0) - dt * 2);
        if (this.noCatch > 0) this.noCatch -= dt;
        if (blocked && this.unreach > (ctx.burrowAt || 9) && this.lvl3Cd <= 0) { this.burrow = 1; this.unreach = 0; this.lvl3Cd = 12; (ctx.fx || (() => {}))('burrow', { pos: this.pos.clone() }); }
        else if (blocked && this.unreach > 4 && D.leap && this.lvl2Cd <= 0 && dh > 3.5) {
          const need = Math.max(2, p.y - this.pos.y + 1), vy = Math.min(D.leap * 1.4, Math.sqrt(2 * 26 * need)), air = 2 * vy / 26;
          const go = Math.max(0, dh - 3) / Math.max(air, .3) / Math.max(dh, .1);
          this.vel.set(to.x * go, vy, to.z * go); this.ground = false; this.lvl2Cd = 5; this.stuck = 0; this.noCatch = 99; this.leapT = .6; this.leaping = true;
        } else if (this.stuck > 1.6 && !fleeing && !idle && dh > 3.5) {
          const hop = Math.sqrt(2 * 26 * (Math.min(D.climb, 3) + 1.5)), l = Math.max(dh, .1);
          this.vel.set(to.x / l * Math.min(spd, 5), hop, to.z / l * Math.min(spd, 5)); this.ground = false; this.stuck = 0; this.noCatch = 99; this.leaping = true;
        }
      }
      this.lastDist = dist;
      this.vel.y -= 26 * dt;
      let nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
      const climbing = !this.ground && this.vel.y > 0 && !this.leaping; // leaps and hops still bump into walls
      if (!climbing && w.solid(nx, this.pos.y + .5, this.pos.z)) { nx = this.pos.x; this.vel.x *= .2; }
      if (!climbing && w.solid(this.pos.x, this.pos.y + .5, nz)) { nz = this.pos.z; this.vel.z *= .2; }
      this.pos.x = Math.max(1, Math.min(W - 2, nx)); this.pos.z = Math.max(1, Math.min(W - 2, nz)); this.pos.y += this.vel.y * dt;
      const g = w.groundBelow(this.pos.x, this.pos.y + .6, this.pos.z);
      if (this.pos.y <= g) { if (this.stomping && this.vel.y < 0) { this.stomping = false; (ctx.fx || (() => {}))('stomp', { pos: this.pos }); } this.pos.y = g; this.vel.y = 0; if (this.noCatch > 1) this.noCatch = .4; this.leaping = false; this.ground = true; } else this.ground = false;
    }
    if (winding) { const ty = Math.atan2(to.x, to.z); let d = ty - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 8); }
    else if (idle) { const ty = this.pauseYaw + Math.sin(this.t * 1.6) * .9; let d = ty - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 3); }
    else if (dh > .1) { const ty = this.heading; let d = ty - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 7); }
    if (this.leaving) { this.sink = (this.sink || 0) + dt * 1.1; this.vel.multiplyScalar(.9); }
    if (this.burrow > 0) {
      this.burrow -= dt; this.vel.set(0, 0, 0); this.sink = 1 - Math.max(0, this.burrow);
      if (this.burrow <= 0) {
        const pg = w.groundBelow(p.x, p.y + .5, p.z);
        for (let k = 0; k < 40; k++) {
          const a2 = Math.random() * Math.PI * 2, r = 14 + Math.random() * 6, x = Math.max(3, Math.min(W - 4, p.x + Math.sin(a2) * r)), z = Math.max(3, Math.min(W - 4, p.z + Math.cos(a2) * r));
          const y = w.groundBelow(x, pg + 4, z); if (Math.abs(y - pg) > 3 || w.solid(x, y + .5, z) || w.solid(x, y + 1.5, z)) continue;
          this.pos.set(x, y, z); break;
        }
        this.sink = 0; this.rise = 1; this.unreach = 0; this.stuck = 0; this.above = 0; this.lastPos = null;
      }
    }
    this.animate(dt, dist);
    const st = Math.floor(this.phase / Math.PI); if (st !== this.lastStepN && (this.ground || D.fly) && Math.hypot(this.vel.x, this.vel.z) > .8 && this.rise <= 0) this.stepped = true; this.lastStepN = st;
    return !this.leaving && !fleeing && !(this.burrow > 0) && !(this.noCatch > 0) && dist < (D.reach || 1.15) + (ctx.extraReach || 0) && this.rise <= 0;
  }
  windup(ctx, to, dh) {
    const fx = ctx.fx || (() => {});
    if (this.type === 'wraith') {
      // mark the spot it will step out of: 6 blocks short of you, along its line in
      const k = Math.max(0, dh - 6) / dh; this.blinkTo = new THREE.Vector3(this.pos.x + to.x * k, 0, this.pos.z + to.z * k);
      fx('blinkMark', { at: this.blinkTo, t: this.abilT });
    } else fx('windup', { type: this.type, pos: this.pos });
  }
  useAbility(ctx, to, dh) {
    const fx = ctx.fx || (() => {}), p = ctx.player; this.abil = null;
    if (this.type === 'yeti') { const l = Math.max(dh, .1), reachD = Math.max(0, dh - 3.2); /* lands short of you: the blast slows, it doesn't grab */ this.vel.set(to.x / l * reachD / .77, 10, to.z / l * reachD / .77); this.ground = false; this.stomping = true; this.abilCd = 12 + Math.random() * 5; }
    else if (this.type === 'claus') { fx('gift', { from: this.pos.clone().add(new THREE.Vector3(0, 2.4, 0)) }); { const r = CONFIG.presentBox.cooldown; this.abilCd = r[0] + Math.random() * (r[1] - r[0]); } }
    else if (this.type === 'krampus') { this.dashT = 1.1; this.abilCd = 11 + Math.random() * 5; fx('dash', { pos: this.pos }); }
    else if (this.type === 'wraith') { if (this.blinkTo) { this.pos.x = this.blinkTo.x; this.pos.z = this.blinkTo.z; this.pos.y = ctx.world.groundBelow(this.pos.x, 60, this.pos.z); /* always steps out on the ground */ fx('blink', { pos: this.pos }); } this.abilCd = 12 + Math.random() * 5; }
  }
  scare(t) { if (this.leaving) return; this.fleeT = Math.max(this.fleeT, t); this.paused = 0; this.stuck = 0; this.above = 0;
  }
  animate(dt, dist) {
    const G = this.group, k = this.type, t = this.t;
    G.position.copy(this.pos); G.rotation.y = this.yaw;
    G.position.y -= this.rise * 2.6 + (this.sink || 0) * 2.6;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.phase += dt * hs * (k === 'yeti' ? 1.9 : 2.4);
    const s = Math.sin(this.phase), amp = Math.min(.9, hs * .16);
    this.legs.forEach((l, i) => { l.rotation.x = (i ? -s : s) * amp; });
    const reach = dist < 4 ? 1 : 0;
    this.arms.forEach((a, i) => {
      let x = (i ? s : -s) * amp * .8;
      if (k === 'yeti') x = reach ? -1.4 + Math.sin(t * 12 + i) * .2 : x - .1;
      if (k === 'claus') x = i === 0 ? -2.6 + Math.sin(t * 3) * .1 : (reach ? -1.6 : x); // left arm holds the sack up
      if (k === 'krampus') x = reach ? -1.2 + Math.sin(t * 10 + i * 2) * .5 : x;
      if (k === 'wraith') { x = -1.1 + Math.sin(t * 3 + i) * .25; a.rotation.z = (i ? -1 : 1) * (.25 + Math.sin(t * 2 + i) * .1); }
      a.rotation.x += (x - a.rotation.x) * Math.min(1, dt * 10);
    });
    if (this.torso && k !== 'wraith') this.torso.rotation.z = Math.sin(this.phase) * amp * .06;
    if (k === 'yeti') { this.head.rotation.x = Math.sin(t * 2) * .05; this.inner.position.y = Math.abs(Math.cos(this.phase)) * amp * .12; }
    if (k === 'claus') { this.sack.rotation.z = .35 + Math.sin(this.phase * 2) * .08 * amp; this.inner.position.y = Math.abs(Math.cos(this.phase)) * amp * .1; this.inner.rotation.z = Math.sin(this.phase) * .08 * amp; }
    if (k === 'krampus') { this.tongue.rotation.x = .35 + Math.sin(t * 6) * .25; this.chain.forEach((c, i) => { c.rotation.z = Math.sin(t * 7 + i * .6) * .3; }); }
    if (k === 'wraith') { this.inner.position.y = .4 + Math.sin(t * 1.7) * .25; this.robe.forEach((r, i) => { r.rotation.y = Math.sin(t * 1.3 + i * .7) * .25; r.position.x = Math.sin(t * 2 + i) * .06 * i; }); }
    // ---- monster motion: lean into the run, heavy footfalls, breathing, a head that tracks you and twitches
    const run = Math.min(1, hs / 6), wind = this.abil === 'wind';
    const lean = { yeti: .32, claus: .14, krampus: .42, wraith: .22 }[k] * run;
    this.inner.rotation.x += ((wind ? -.18 : lean) - this.inner.rotation.x) * Math.min(1, dt * 6);
    if (k !== 'wraith') {
      const fall = Math.pow(Math.abs(Math.sin(this.phase)), 6); // a sharp dip on every footfall
      if (k === 'krampus') this.inner.position.y = 0;
      this.inner.position.y -= fall * amp * .16;
      this.inner.rotation.z = Math.sin(this.phase) * amp * (k === 'claus' ? .12 : .06);
    }
    if (this.torso && this.torso !== this.inner) { const br = 1 + Math.sin(t * (this.idleNow ? 2.2 : 4.5)) * (this.idleNow ? .035 : .015); this.torso.scale.set(1 / Math.sqrt(br), br, 1 / Math.sqrt(br)); }
    if (this.head) {
      this.twitchT = (this.twitchT || 0) - dt;
      if (this.twitchT <= 0) { this.twitchT = (k === 'krampus' ? .35 : .9) + Math.random() * (k === 'krampus' ? .9 : 2.2); this.twitch = (Math.random() - .5) * (k === 'krampus' ? 1.1 : .6); }
      this.twitch = (this.twitch || 0) * Math.pow(.02, dt);
      let rel = (this.lookYaw || 0) - this.yaw; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const hy = Math.max(-.8, Math.min(.8, rel)) * (dist < 18 ? 1 : .3) + this.twitch;
      this.head.rotation.y += (hy - this.head.rotation.y) * Math.min(1, dt * (k === 'krampus' ? 14 : 7));
      if (wind) this.head.rotation.x += (-.45 - this.head.rotation.x) * Math.min(1, dt * 10); // throws its head back before a move
      else if (this.idleNow) this.head.rotation.x += (Math.sin(t * 1.3) * .2 - this.head.rotation.x) * Math.min(1, dt * 3); // sniffing about
    }
    if (k === 'yeti' && run > .55 && dist > 3) this.arms.forEach((a, i) => { const x = -1.1 + Math.sin(this.phase + i * Math.PI) * .7; a.rotation.x += (x - a.rotation.x) * Math.min(1, dt * 12); }); // knuckle-gallop
    if (k === 'krampus' && Math.random() < dt * 3) this.arms[Math.floor(Math.random() * 2)].rotation.z = (Math.random() - .5) * .6; // twitchy claws
    if (k === 'krampus') this.arms.forEach(a => { a.rotation.z *= Math.pow(.05, dt); });
    if (k === 'wraith') { const fl = .62 + Math.sin(t * 9) * .08 + (Math.random() < dt * 4 ? -.3 : 0); this.robe.forEach(r => r.material.opacity = Math.max(.25, fl)); this.inner.rotation.z = Math.sin(t * .9) * .12; if (dist < 6) this.arms.forEach(a => { a.rotation.x += (-1.6 - a.rotation.x) * Math.min(1, dt * 6); }); }
    if (wind && k !== 'wraith') { this.inner.scale.set(1.08, .86, 1.08); } else this.inner.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 8));
    this.eyes.forEach(e => { e.scale.setScalar(dist < 8 ? 1.3 + Math.sin(t * 14) * .25 : 1); });
    if (this.abil === 'wind') { this.eyes.forEach(e => e.scale.setScalar(1.7 + Math.sin(t * 30) * .3)); if (this.inner) this.inner.position.y = -.25 + Math.sin(t * 40) * .03; }
  }
  dispose(scene) { scene.remove(this.group); }
}
