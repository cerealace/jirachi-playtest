// Minecraft-skin characters: exact 64x64 skin layout (slim or classic arms, with overlay layers),
// procedural walk / run / jump / glide animation, and talking NPCs.
import * as THREE from 'three';

const PX = 1.8 / 32; // one skin pixel in world units
const loader = new THREE.TextureLoader();
export function loadSkinP(url) {
  return new Promise(res => { const t = loader.load(url, () => res(t), undefined, () => res(t)); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; });
}
export function loadSkin(url) {
  const t = loader.load(url); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false;
  return t;
}
// Box with Minecraft UVs: u,v = texture origin, w,h,d = size in skin pixels, inflate in pixels
function skinBox(w, h, d, u, v, inflate = 0) {
  const g = new THREE.BoxGeometry((w + inflate * 2) * PX, (h + inflate * 2) * PX, (d + inflate * 2) * PX);
  const R = (x, y, ww, hh) => [x / 64, 1 - y / 64, (x + ww) / 64, 1 - (y + hh) / 64];
  const faces = [
    R(u + d + w, v + d, d, h), // +x  character's left side
    R(u, v + d, d, h),         // -x  character's right side
    R(u + d, v, w, d),         // +y  top
    R(u + d + w, v, w, d),     // -y  bottom
    R(u + d, v + d, w, h),     // +z  front
    R(u + d * 2 + w, v + d, w, h), // -z back
  ];
  const uv = g.attributes.uv;
  faces.forEach(([u0, v0, u1, v1], f) => {
    if (f === 3) [v0, v1] = [v1, v0]; // bottom faces are stored flipped
    uv.setXY(f * 4 + 0, u0, v0); uv.setXY(f * 4 + 1, u1, v0); uv.setXY(f * 4 + 2, u0, v1); uv.setXY(f * 4 + 3, u1, v1);
  });
  return g;
}
function limb(parent, tex, base, over, size, pivot, offPx, inflate) {
  const pv = new THREE.Group(); pv.position.set(pivot[0] * PX, pivot[1] * PX, pivot[2] * PX); parent.add(pv);
  // skin and overlay layer share one mesh, so a character is 6 draw calls instead of 12
  const [w, h, d] = size, a = skinBox(w, h, d, base[0], base[1]), b = skinBox(w, h, d, over[0], over[1], inflate), g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) { const A = a.attributes[k], C = b.attributes[k], arr = new Float32Array(A.array.length * 2); arr.set(A.array); arr.set(C.array, A.array.length); g.setAttribute(k, new THREE.BufferAttribute(arr, A.itemSize)); }
  g.setIndex([...a.index.array, ...[...b.index.array].map(i => i + a.attributes.position.count)]);
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, alphaTest: .5, side: THREE.DoubleSide }));
  m.position.set(offPx[0] * PX, offPx[1] * PX, offPx[2] * PX); m.castShadow = true; pv.add(m);
  return pv;
}

export class SkinChar {
  constructor(scene, tex, slim = true) {
    this.root = new THREE.Group(); scene.add(this.root);
    this.body = new THREE.Group(); this.root.add(this.body);
    const aw = slim ? 3 : 4;
    // legs pivot at the hip (12 px up); right side is -x when facing +z
    this.legR = limb(this.body, tex, [0, 16], [0, 32], [4, 12, 4], [-2, 12, 0], [0, -6, 0], .25);
    this.legL = limb(this.body, tex, [16, 48], [0, 48], [4, 12, 4], [2, 12, 0], [0, -6, 0], .25);
    this.torso = limb(this.body, tex, [16, 16], [16, 32], [8, 12, 4], [0, 12, 0], [0, 6, 0], .25);
    this.armR = limb(this.torso, tex, [40, 16], [40, 32], [aw, 12, 4], [-(4 + aw / 2), 10, 0], [0, -4, 0], .25);
    this.armL = limb(this.torso, tex, [32, 48], [48, 48], [aw, 12, 4], [4 + aw / 2, 10, 0], [0, -4, 0], .25);
    this.head = limb(this.torso, tex, [0, 0], [32, 0], [8, 8, 8], [0, 12, 0], [0, 4, 0], .5);
    this.phase = 0; this.land = 0; this.swing = 0; this.lean = 0; this.lastYaw = 0;
  }
  setVisible(v) { this.root.visible = v; }
  // st: {pos, yaw, speed, ground, vy, glide, lookYaw, t, wave}
  update(dt, st) {
    const R = this.root; R.position.copy(st.pos); R.rotation.y = st.yaw;
    const sp = Math.min(1, st.speed / 6.5);
    this.phase += dt * (4 + st.speed * 1.5) * (st.ground ? 1 : .2);
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    let lL = s * .95 * sp, lR = -s * .95 * sp, aL = -s * .85 * sp, aR = s * .85 * sp, aZL = .05, aZR = -.05, pitch = sp * .13, bob = Math.abs(c) * .07 * sp, twist = s * .16 * sp, tilt = 0;
    if (!st.ground) {
      if (st.glide) { lL = .25; lR = .4; aL = 0; aR = 0; aZL = 1.4 + Math.sin(st.t * 9) * .08; aZR = -1.4 - Math.sin(st.t * 9) * .08; pitch = .32; }
      else { const up = st.vy > 0 ? 1 : .55; lL = -.55 * up; lR = .35; aL = -2.5 * up; aR = -2.3 * up; aZL = .25; aZR = -.25; pitch = -.05; }
      bob = 0;
    } else if (sp < .05) {
      const b = Math.sin(st.t * 2.2); aZL = .06 + b * .03; aZR = -.06 - b * .03; aL = b * .03; aR = -b * .03; bob = b * .008; twist = Math.sin(st.t * .7) * .05; tilt = Math.sin(st.t * .9) * .04; // breathing, shifting weight
      if (st.wave) { aR = -2.7 + Math.sin(st.t * 9) * .35; aZR = -.3; }
    }
    if (st.clutch) { aL = -1.1; aR = -1.1; aZL = -.6; aZR = .6; pitch = .2; lL = .12; lR = -.12; } // hands pressed to the chest
    if (st.aim) { aR = -2.9; aZR = -.15; } // arm thrown out at the hook
    if (st.grapple) { // hanging on the rope: arm up the line, knees tucked, body leaning into the swing
      aR = -2.95; aZR = -.1; aL = -.9 + Math.sin(st.t * 6) * .15; aZL = .5; lL = -.9; lR = -.35; pitch = Math.max(-.5, Math.min(.5, -(st.vy || 0) * .03)) + .15;
    }
    if (st.grabbed) { aL = -3; aR = -3; aZL = .4; aZR = -.4; lL = Math.sin(st.t * 18) * .8; lR = -lL; pitch = 0; }
    if (this.swing > 0) { this.swing = Math.max(0, this.swing - dt * 4.5); const q = 1 - this.swing; aR = -1.9 + Math.sin(q * Math.PI) * 1.5 - .4 * (1 - q); aZR = .3 * Math.sin(q * Math.PI); twist -= Math.sin(q * Math.PI) * .35; } // breaking and placing blocks
    // lean into turns
    let turn = st.yaw - this.lastYaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); this.lastYaw = st.yaw;
    this.lean += (Math.max(-.22, Math.min(.22, -turn / Math.max(dt, .008) * .035 * sp)) - this.lean) * Math.min(1, dt * 8);
    const k = 1 - Math.pow(this.swing > 0 ? 1e-9 : .0001, dt);
    const lerp = (o, key, v) => { o.rotation[key] += (v - o.rotation[key]) * k; };
    lerp(this.legL, 'x', lL); lerp(this.legR, 'x', lR); lerp(this.armL, 'x', aL); lerp(this.armR, 'x', aR); lerp(this.armL, 'z', aZL); lerp(this.armR, 'z', aZR);
    lerp(this.body, 'x', pitch); this.body.rotation.z = this.lean; lerp(this.torso, 'y', twist); lerp(this.head, 'z', tilt - this.lean * .6);
    this.land = Math.max(0, this.land - dt * 5);
    this.body.scale.set(1 + this.land * .12, 1 - this.land * .18, 1 + this.land * .12);
    this.body.position.y = bob - this.land * .05;
    let dy = st.lookYaw - st.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    lerp(this.head, 'y', Math.max(-1, Math.min(1, dy)) * .8 - twist);
    lerp(this.head, 'x', st.clutch ? .45 : (st.lookPitch || 0));
  }
}

// NPCs: stand around, turn to face you, wave, and talk about Bakumon in a speech bubble
export class NPC {
  constructor(scene, tex, pos, name, lines, slim = true) {
    this.char = new SkinChar(scene, tex, slim);
    this.pos = pos.clone(); this.yaw = Math.random() * 6.28; this.name = name; this.lines = lines; this.line = 0; this.t = Math.random() * 10;
    this.talking = false; this.cool = 0;
  }
  update(dt, t, player) {
    const dx = player.x - this.pos.x, dz = player.z - this.pos.z, d = Math.hypot(dx, dz);
    const near = d < 5.5 && Math.abs(player.y - this.pos.y) < 4;
    const look = near ? Math.atan2(dx, dz) : this.yaw + Math.sin(t * .3 + this.t) * .6;
    if (near) { let dd = look - this.yaw; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); this.yaw += dd * Math.min(1, dt * 2.5); }
    if (near && !this.talking) { this.talking = true; this.say = this.lines[this.line % this.lines.length]; this.line++; this.sayT = 0; }
    if (!near && this.talking && d > 7) this.talking = false;
    if (this.talking) { this.sayT += dt; if (this.sayT > 6) { this.say = this.lines[this.line % this.lines.length]; this.line++; this.sayT = 0; } }
    this.char.update(dt, { pos: this.pos, yaw: this.yaw, speed: 0, ground: true, vy: 0, glide: false, lookYaw: look, t: t + this.t, wave: near && this.sayT < 1.4 });
  }
}
