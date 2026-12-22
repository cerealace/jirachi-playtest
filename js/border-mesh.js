// Everything in the border scenes that isn't a block, merged into two meshes (two draw calls for the whole border).
import * as THREE from 'three';

const C = { wood: 0x5b4032, plank: 0x99694a, red: 0xc4303c, white: 0xf2f5ff, gold: 0xe9b142, black: 0x1b1a26, grey: 0x5f657b, steel: 0x8f96ad, green: 0x2f7a55, purple: 0x6b3fd1, lilac: 0xe9dcff, orange: 0xf08a2c, brown: 0x7a5434, blue: 0x5c8fd8, cream: 0xf4e6cf };
class Batch { // many coloured boxes, one mesh
  constructor() { this.p = []; this.n = []; this.c = []; this.m = new THREE.Matrix4(); this.box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(); this.o = new THREE.Object3D(); this.v = new THREE.Vector3(); this.k = new THREE.Color(); }
  frame(m) { this.base = m; return this; }
  add(x, y, z, sx, sy, sz, col, ry = 0, rx = 0, rz = 0, boost = 1) {
    const o = this.o; o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(rx, ry, rz); o.updateMatrix(); this.m.multiplyMatrices(this.base, o.matrix); this.k.setHex(col).multiplyScalar(boost);
    const P = this.box.attributes.position, N = this.box.attributes.normal;
    for (let i = 0; i < P.count; i++) { this.v.fromBufferAttribute(P, i).applyMatrix4(this.m); this.p.push(this.v.x, this.v.y, this.v.z); this.v.set(N.getX(i) / sx, N.getY(i) / sy, N.getZ(i) / sz).transformDirection(this.m); this.n.push(this.v.x, this.v.y, this.v.z); this.c.push(this.k.r, this.k.g, this.k.b); }
  }
  mesh(mat) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); return new THREE.Mesh(g, mat); }
}
function penguin(b, x, z, ry, s = 1) {
  const c = Math.cos(ry), k = Math.sin(ry), at = (dx, dz) => [x + (dx * c + dz * k) * s, z + (-dx * k + dz * c) * s];
  const part = (dx, y, dz, w, h, d, col) => { const [px, pz] = at(dx, dz); b.add(px, y * s, pz, w * s, h * s, d * s, col, ry); };
  part(0, .45, 0, .5, .7, .42, C.black); part(0, .42, .2, .36, .56, .06, C.white); part(0, .95, 0, .4, .34, .36, C.black); part(0, .92, .2, .28, .2, .04, C.white); part(0, .9, .26, .12, .08, .14, C.orange);
  part(-.08, .98, .23, .05, .06, .02, C.black); part(.08, .98, .23, .05, .06, .02, C.black); part(-.29, .5, 0, .07, .46, .24, C.black); part(.29, .5, 0, .07, .46, .24, C.black);
  part(-.12, .05, .08, .16, .08, .24, C.orange); part(.12, .05, .08, .16, .08, .24, C.orange); part(0, .76, 0, .5, .1, .44, C.red); part(.16, .6, .24, .1, .26, .05, C.red);
}

export function buildBorderMesh(scenes) {
  const root = new THREE.Group(), b = new Batch(), g = new Batch(), anim = {};
  for (const s of scenes) {
    const m = new THREE.Matrix4().makeRotationY(s.yaw).setPosition(s.x + .5, s.y, s.z + .5); b.frame(m); g.frame(m); // local +z looks towards the island
    const gift = (x, z, w, col, rib) => { b.add(x, w / 2, z, w, w, w, col); b.add(x, w / 2, z, w * 1.03, w * 1.03, w * .2, rib); b.add(x, w / 2, z, w * .2, w * 1.03, w * 1.03, rib); b.add(x, w + .06, z, w * .4, .1, w * .16, rib, .6); };
    const bulbs = (x0, y0, x1, y1, z, n, sag) => { for (let i = 0; i <= n; i++) { const k = i / n; g.add(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k - Math.sin(k * Math.PI) * sag, z, .1, .13, .1, [0xff3040, 0x30ff70, 0xffd040, 0x40a0ff, 0xff60e0][i % 5], 0, 0, 0, 2); } };
    if (s.kind === 'desk') { b.frame(m.clone().multiply(new THREE.Matrix4().makeTranslation(-1.2, 0, 0))); g.frame(b.base); } // off to the side of its board
    if (s.kind === 'desk') { // where the game was made: a desk on the ice, two screens, a mug and too many notes
      b.add(-1.6, .78, .3, 2, .1, .9, C.plank); for (const x of [-2.5, -.7]) for (const z of [-.05, .65]) b.add(x, .38, z, .1, .76, .1, C.wood);
      b.add(-1.9, 1.2, .1, .95, .6, .07, C.black, .15); g.add(-1.89, 1.2, .145, .85, .5, .01, 0x8a5dff, .15, 0, 0, 1.1); b.add(-1.05, 1.15, .12, .62, .48, .07, C.black, -.25); g.add(-1.06, 1.15, .165, .54, .4, .01, 0x40c8a0, -.25, 0, 0, 1);
      for (let i = 0; i < 4; i++) g.add(-1.98 + (i % 2) * .06, 1.34 - i * .1, .16, .3 + (i * 7 % 3) * .1, .035, .01, 0xffffff, .15); b.add(-1.6, .85, .5, .7, .04, .22, C.steel); b.add(-.95, .92, .55, .16, .2, .16, C.red);
      b.add(-1.6, .5, 1.2, .6, .1, .6, C.purple); b.add(-1.6, .9, 1.47, .6, .7, .1, C.purple); b.add(-1.6, .24, 1.2, .12, .46, .12, C.black); gift(-2.6, 1.3, .45, C.purple, C.lilac);
    }
    b.frame(m); g.frame(m);
    if (s.kind === 'podium') { b.frame(m.clone().multiply(new THREE.Matrix4().makeTranslation(-.8, 0, .3))); g.frame(b.base);  b.add(-1.6, .55, .3, .8, 1.1, .5, C.wood); b.add(-1.6, 1.14, .35, 1, .1, .7, C.plank, 0, .25); b.add(-1.6, 1.24, .36, .6, .05, .4, C.white, 0, .25); b.add(-1.6, .6, .57, .4, .4, .04, C.gold); [C.red, C.blue, C.green, C.purple].forEach((c, i) => b.add(-2.5, .08 + i * .14, .4, .6 - i * .05, .13, .45, c, i * .2)); g.add(-1.15, 1.3, .3, .12, .22, .12, 0xffb347, 0, 0, 0, 2.2); b.add(-.7, .12, 1, .9, .02, .9, C.red); }
    b.frame(m); g.frame(m);
    if (s.kind === 'racks') for (let k = 0; k < 2; k++) { const x = -3.3 + k * 1.1; b.add(x, .95, .2, .9, 1.9, .7, C.black); b.add(x, 1.95, .2, 1, .14, .8, C.white); for (let i = 0; i < 6; i++) { b.add(x, .3 + i * .27, .56, .78, .2, .03, C.grey); for (let j = 0; j < 4; j++) g.add(x - .28 + j * .12, .3 + i * .27, .585, .05, .05, .02, (i * 3 + j + k) % 4 ? 0x40ff90 : 0xffb040, 0, 0, 0, 1.8); } }
    if (s.kind === 'cocoa') { b.add(0, 1.02, -1, 3.2, .08, 1.2, C.cream); for (const x of [-1.5, 1.5]) b.add(x, 1.3, -1.4, .12, 2.6, .12, C.wood); for (let i = 0; i < 7; i++) b.add(-1.5 + i * .5, 2.55, -1, .5, .12, 1.7, i % 2 ? C.white : C.red, 0, .18); b.add(-.9, 1.3, -1, .45, .5, .45, C.steel); b.add(-.9, 1.58, -1, .5, .06, .5, C.black); [0, .4, .8].forEach((x, i) => { b.add(x, 1.16, -.8, .18, .22, .18, [C.red, C.green, C.gold][i]); b.add(x, 1.28, -.8, .13, .04, .13, C.brown); }); bulbs(-1.5, 2.45, 1.5, 2.45, -.15, 12, .25); }
    if (s.kind === 'scaffold') { for (const x of [-2.6, 1.6]) for (const z of [-1.4, -.4]) b.add(x, 1.7, z, .1, 3.4, .1, C.wood); b.add(-.5, 1.9, -.9, 4.4, .08, 1.1, C.plank); b.add(-.5, 3.2, -.9, 4.4, .08, 1.1, C.plank); b.add(-.5, .95, -.4, 4.4, .08, .08, C.wood, 0, 0, .35); b.add(-1.2, 2.1, -.9, .5, .3, .5, C.steel); b.add(.4, 2.05, -.9, .4, .2, .2, C.red); b.add(2.6, .7, .3, .08, 1.3, .08, C.wood, 0, 0, .3); b.add(2.4, 1.3, .3, .7, .12, .1, C.steel, 0, 0, .3); }
    if (s.kind === 'hazefire') { for (let k = 0; k < 6; k++) { const a = k / 6 * 6.28; b.add(Math.cos(a) * .55, .12, 1 + Math.sin(a) * .55, .3, .24, .3, C.grey, a); } b.add(0, .16, 1, .8, .16, .16, C.wood, .5); b.add(0, .22, 1, .8, .16, .16, C.wood, -.7); for (const x of [-3.2, 2.2]) { b.add(x, 1.5, -.8, .1, 3, .1, C.wood); b.add(x + .5, 2.35, -.8, .9, 1.2, .05, C.purple); b.add(x + .5, 2.35, -.8, .5, .5, .07, C.lilac, 0, 0, .785); } anim.fire = new THREE.Vector3(0, .25, 1).applyMatrix4(m); }
    if (s.kind === 'tree') { for (let i = 0; i < 26; i++) { const k = i / 26, a = i * 1.1, r = k < .22 ? 2.75 : k < .6 ? 1.75 : .62; g.add(Math.cos(a) * r, 1.3 + k * 4, -1 + Math.sin(a) * r, .15, .18, .15, [0xff3040, 0xffd040, 0x40a0ff, 0xff60e0][i % 4], 0, 0, 0, 2); } gift(1.1, 1.8, .5, C.green, C.gold); gift(-.9, 2, .4, C.blue, C.white); }
    if (s.kind === 'igloo') { penguin(b, 2.6, 2, -.5); b.add(-2.2, .5, 2.2, .1, 1, .1, C.wood); b.add(-2.2, 1, 2.2, .8, .4, .06, C.plank, .2); g.add(-2.2, 1, 2.25, .5, .06, .02, 0xffd36a, .2); }
    if (s.kind === 'sleigh') { b.add(0, .75, 0, 1.4, .5, 2.6, C.red); b.add(0, 1.15, 1.2, 1.4, .7, .16, C.red, 0, -.3); b.add(0, 1.05, -1.25, 1.4, .3, .2, C.gold); b.add(0, .78, 0, 1.46, .1, 2.66, C.gold); for (const x of [-.6, .6]) { b.add(x, .12, 0, .1, .12, 3, C.gold); b.add(x, .32, -1.55, .1, .4, .1, C.gold, 0, .5); b.add(x, .35, .8, .08, .4, .08, C.gold); b.add(x, .35, -.8, .08, .4, .08, C.gold); } b.frame(m.clone().multiply(new THREE.Matrix4().makeTranslation(0, .95, 0))); gift(-.3, .6, .6, C.green, C.gold); gift(.32, .5, .5, C.purple, C.white); gift(0, -.1, .7, C.blue, C.gold); gift(-.35, -.7, .45, C.white, C.red); b.frame(m); gift(1.6, .9, .5, C.red, C.white); }
    if (s.kind === 'fishing') { b.add(-1.4, .8, 0, .05, .05, 1.6, C.wood, Math.PI / 2, 0, .4); b.add(-.02, .6, 0, .02, 1.1, .02, C.white); for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28; b.add(Math.cos(a) * .8, .07, Math.sin(a) * .8, .4, .14, .3, C.white, -a); } penguin(b, 1.7, .4, -1.5); b.add(-2, .25, 1.2, .5, .5, .5, C.steel); [0, .16].forEach(z => { b.add(-2, .56, 1.1 + z, .1, .3, .12, C.blue, 0, 0, .3); }); }
    if (s.kind === 'canes') for (const x of [-2, 2]) { for (let i = 0; i < 9; i++) b.add(x, .16 + i * .32, 0, .26, .32, .26, i % 2 ? C.white : C.red); const d = -Math.sign(x); for (let i = 0; i < 5; i++) { const a = i / 4 * 2.6; b.add(x + d * (.5 - Math.cos(a) * .5), 3.05 + Math.sin(a) * .5, 0, .26, .34, .26, i % 2 ? C.red : C.white, 0, 0, d * -a); } if (x < 0) bulbs(-1.2, 3.3, 1.2, 3.3, 0, 10, .5); }
    if (s.kind === 'globe') { b.add(0, .25, 0, 2.6, .5, 2.6, C.wood); b.add(0, .55, 0, 2.2, .14, 2.2, C.gold); b.add(0, .7, 0, 1.9, .2, 1.9, C.white); b.add(-.3, 1.1, 0, .7, .6, .6, C.plank); for (let i = 0; i < 3; i++) b.add(-.3, 1.45 + i * .13, 0, .9 - i * .28, .13, .8 - i * .24, C.red); g.add(-.3, 1.1, .31, .16, .2, .02, 0xffcb70, 0, 0, 0, 2); b.add(.45, .95, .2, .1, .3, .1, C.wood); for (let i = 0; i < 3; i++) b.add(.45, 1.15 + i * .2, .2, .5 - i * .15, .22, .5 - i * .15, C.green); const d = new THREE.Mesh(new THREE.SphereGeometry(1.25, 20, 14), new THREE.MeshBasicMaterial({ color: 0xbfe0ff, transparent: true, opacity: .14, depthWrite: false })); d.position.set(0, 1.65, 0).applyMatrix4(m); root.add(d); anim.globe = d.position; }
    if (s.kind === 'penguins') { [[-2, -.6, .5], [-1.1, -1.2, .2], [0, -1.4, 0], [1.1, -1.2, -.2], [2, -.6, -.5]].forEach(([x, z, r], i) => penguin(b, x, z, r, i % 2 ? .75 : 1)); const sk = new Batch().frame(new THREE.Matrix4()); penguin(sk, 0, 0, 0, .9); const o = sk.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })); o.castShadow = true; root.add(o); anim.skater = { o, c: new THREE.Vector3(0, 0, 1.6).applyMatrix4(m) }; }
    if (s.kind === 'signpost') { b.add(0, 1.7, 0, .18, 3.4, .18, C.wood); b.add(0, 3.45, 0, .4, .14, .4, C.white); [[2.9, .35, C.red], [2.3, -.5, C.green], [1.7, .2, C.purple]].forEach(([y, r, c], i) => { b.add((i % 2 ? -1 : 1) * .7, y, 0, 1.5, .42, .08, c, r); b.add((i % 2 ? -1 : 1) * .7, y + .23, 0, 1.5, .06, .12, C.white, r); }); }
  }
  const body = b.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })); body.castShadow = body.receiveShadow = true; root.add(body, g.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
  return { root, anim };
}
