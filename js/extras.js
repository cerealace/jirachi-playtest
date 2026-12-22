// Island extras drawn as meshes on top of the voxel world: Christmas string lights between the lamp posts,
// Bakumon team camp flags and campfires, apricorn fruit, snowman faces, the battle field sign, and birds
// that fly over the treetops (birds can be hooked with the Wish Grapple).
import * as THREE from 'three';
import { W, H, SEA } from './world.js';
import { CONFIG } from './config.js';
import { buildBorderMesh } from './border-mesh.js';

const BULB = [0xff3040, 0x30ff70, 0xffd040, 0x40a0ff, 0xff60e0, 0xffffff];
const APRICORN = [0xe8323c, 0xf2c230, 0x3cbf4a, 0x3a6fe0, 0xf27ab8, 0x2a2430, 0xf4f1ea];
const TEAM_COL = { 'Team Haze': ['#6b3fd1', '#e9dcff'], 'Team Kow-Pal': ['#d9822b', '#fff2dc'], 'Wang Familia': ['#b3202d', '#ffe9a8'], 'Yamazaki Syndicate': ['#1d1d28', '#ff5a6a'], 'Moon Dwellers': ['#22305e', '#cfe0ff'], 'Roscenthal': ['#7a1f3d', '#ffd6e4'], 'The Commandmentz': ['#2c6e49', '#e6ffe9'], 'Team X': ['#0f0f12', '#7fe7ff'] };

function textTex(lines, w = 256, h = 160, bg = '#22163a', fg = '#ffe9a8') {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => { g.font = `900 ${l[1]}px Nunito, sans-serif`; g.fillText(l[0], w / 2, h / 2 + (i - (lines.length - 1) / 2) * l[1] * 1.15); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// a two-sided sign or flag cloth: the back is mirrored so the words read right from both sides
function twoSided(tex, w, h, emissive = .6) {
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(w, h);
  const front = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: emissive }));
  const bgeo = geo.clone(); const uv = bgeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
  const back = new THREE.Mesh(bgeo, front.material.clone()); back.material.side = THREE.BackSide;
  g.add(front, back); return g;
}

// pixel flames: four frames painted in code, flipped through like Minecraft's fire
let flameTex = null;
function flameFrames() {
  if (flameTex) return flameTex;
  const cols = ['#ff5a18', '#ff8c24', '#ffbe48', '#fff0b4'];
  return flameTex = [0, 1, 2, 3].map(f => {
    const c = document.createElement('canvas'); c.width = 12; c.height = 16; const g = c.getContext('2d');
    for (let x = 0; x < 12; x++) { const m = 1 - Math.abs(x - 5.5) / 6, tall = Math.max(0, Math.round(m * 13 + Math.sin(x * 1.9 + f * 1.7) * 2.6 + Math.cos(x * 3.1 - f * 2.3) * 1.6)); for (let y = 0; y < tall; y++) { const k = 1 - y / tall; g.fillStyle = cols[Math.min(3, Math.floor(k * m * 5.2))]; g.fillRect(x, 15 - y, 1, 1); } }
    const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; return t;
  });
}

export class Extras {
  constructor(scene, world, halo) {
    this.scene = scene; this.world = world; this.halo = halo; this.root = new THREE.Group(); scene.add(this.root);
    this.birds = []; this.flags = []; this.flames = []; this.spawnT = 1; this.t = 0;
    this.buildLights(); this.buildDecor();
    this.small = this.root.children.filter(o => (o.isGroup || (o.isMesh && !o.isInstancedMesh)) && o !== this.havenDome); // hidden when far away (see hideFar in main.js)
    this.buildBorder();
  }
  dispose() { this.scene.remove(this.root); this.birds = []; }

  // a campfire: one steady glow, two pixel flames, two embers drifting up
  fire(x, y, z) {
    for (let i = 0; i < 5; i++) {
      const flame = i === 1 || i === 2, mat = flame ? new THREE.SpriteMaterial({ map: flameFrames()[0], color: new THREE.Color(1.9, 1.7, 1.5), transparent: true, alphaTest: .3 })
        : new THREE.SpriteMaterial({ map: this.halo, color: i ? 0xffa030 : 0xff6a20, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
      const s = new THREE.Sprite(mat); if (flame) s.center.set(.5, 0); s.position.set(x, y, z); this.root.add(s); this.flames.push({ s, i, x, y, z, ph: Math.random() * 6 });
    }
  }
  buildBorder() {
    if (!this.world.border || !this.world.border.length) return;
    const { root, anim } = buildBorderMesh(this.world.border); this.root.add(root); this.borderAnim = anim; if (anim.fire) this.fire(anim.fire.x, anim.fire.y, anim.fire.z);
  }

  // ---- Christmas lights: little glowing bulbs hanging in a sag between neighbouring lamp posts
  buildLights() {
    const lamps = this.world.lamps || [], pts = [], cols = [];
    const lines = {}; lamps.forEach(l => (lines[l.line] = lines[l.line] || []).push(l));
    for (const [id, ls] of Object.entries(lines)) {
      const pairs = []; for (let i = 0; i + 1 < ls.length; i++) pairs.push([ls[i], ls[i + 1]]);
      if (+id === 0 && ls.length > 2) pairs.push([ls[ls.length - 1], ls[0]]); // close the village ring
      for (const [a, b] of pairs) {
        const L = Math.hypot(b.x - a.x, b.z - a.z); if (L > 17 || L < 2) continue;
        const n = Math.max(6, Math.round(L * 1.6)), sag = .25 + L * .07;
        for (let i = 0; i <= n; i++) { const k = i / n; pts.push([a.x + (b.x - a.x) * k, a.y + .15 + (b.y - a.y) * k - Math.sin(k * Math.PI) * sag, a.z + (b.z - a.z) * k]); cols.push(BULB[(i + pts.length) % BULB.length]); }
      }
      // a short garland wrapped round each post too
      for (const l of ls) for (let i = 0; i < 9; i++) { const a = i * 1.2; pts.push([l.x + Math.cos(a) * .56, l.y - 1 - i * .38, l.z + Math.sin(a) * .56]); cols.push(BULB[i % BULB.length]); }
    }
    if (!pts.length) return;
    const geo = new THREE.BoxGeometry(.16, .2, .16), mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const im = new THREE.InstancedMesh(geo, mat, pts.length), m = new THREE.Matrix4(), c = new THREE.Color();
    pts.forEach((p, i) => { m.makeTranslation(p[0], p[1], p[2]); im.setMatrixAt(i, m); im.setColorAt(i, c.setHex(cols[i]).multiplyScalar(2.2)); });
    im.instanceColor.needsUpdate = true; this.root.add(im);
    this.bulbs = { im, cols, n: pts.length };
    // the wire
    const wire = [], lm = new THREE.LineBasicMaterial({ color: 0x1b2a1b });
    for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1]; if (Math.hypot(a[0] - b[0], a[2] - b[2]) < 1.2 && Math.abs(a[1] - b[1]) < .8) wire.push(...a, ...b); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)); this.root.add(new THREE.LineSegments(lg, lm));
  }

  buildDecor() {
    const dec = this.world.decor || [], wood = new THREE.MeshLambertMaterial({ color: 0x4a3124 });
    const fruitPts = [];
    for (const d of dec) {
      if (d.kind === 'camp') {
        const [bg, fg] = TEAM_COL[d.team] || ['#22163a', '#ffe9a8'];
        const pole = new THREE.Mesh(new THREE.BoxGeometry(.14, 4.2, .14), wood); pole.position.set(d.flag.x, d.flag.y + 2.1, d.flag.z); this.root.add(pole); pole.userData.flag = 1;
        const cloth = twoSided(textTex([[d.team.toUpperCase(), d.team.length > 14 ? 26 : 34], ['BAKUMON', 22]], 320, 160, bg, fg), 2.2, 1.1, .7);
        cloth.position.set(d.flag.x + 1.17, d.flag.y + 3.55, d.flag.z); this.root.add(cloth); cloth.userData.flag = 1; this.flags.push({ g: cloth, ph: Math.random() * 6, x: d.flag.x });
        this.fire(d.x, d.y - .55, d.z);
      } else if (d.kind === 'haven') {
        // a barely-there dome and a slow ring of motes mark the edge; the fire and a little sign sit in the middle
        const dome = new THREE.Mesh(new THREE.SphereGeometry(d.r, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9fffe0, transparent: true, opacity: .045, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
        dome.position.set(d.x, d.y - 1, d.z); this.root.add(dome); this.havenDome = dome;
        const n = 36, geo = new THREE.BoxGeometry(.09, .09, .09), im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xbfffe8, toneMapped: false, transparent: true, opacity: .8 }), n);
        this.root.add(im); this.havenMotes = { im, n, d };
        this.fire(d.x, d.y - .55, d.z);
        const sign = twoSided(textTex([['SAFE HAVEN', 38], ['hunters can\u2019t reach you', 22]], 340, 150, '#0f2a24', '#bfffe0'), 2.2, .98, .8);
        sign.position.set(d.x, d.y + 1.6, d.z - 4.7); this.root.add(sign);
        const post = new THREE.Mesh(new THREE.BoxGeometry(.12, 1.6, .12), wood); post.position.set(d.x, d.y + .4, d.z - 4.72); this.root.add(post);
      } else if (d.kind === 'apricorn') {
        for (const f of d.fruit) fruitPts.push([f, APRICORN[d.color]]);
      } else if (d.kind === 'snowman') {
        const g = new THREE.Group(), coal = new THREE.MeshLambertMaterial({ color: 0x141018 }), black = new THREE.MeshLambertMaterial({ color: 0x1a1622 });
        [-.18, .18].forEach(x => { const e = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .04), coal); e.position.set(x, -.38, .51); g.add(e); });
        const nose = new THREE.Mesh(new THREE.BoxGeometry(.09, .09, .42), new THREE.MeshLambertMaterial({ color: 0xff7a1a })); nose.position.set(0, -.52, .7); g.add(nose);
        for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(.07, .07, .04), coal); b.position.set((i - 2) * .11, -.76 - Math.abs(i - 2) * -.03, .51); g.add(b); }
        const brim = new THREE.Mesh(new THREE.BoxGeometry(.9, .08, .9), black); brim.position.y = .04; g.add(brim);
        const crown = new THREE.Mesh(new THREE.BoxGeometry(.6, .5, .6), black); crown.position.y = .32; g.add(crown);
        const band = new THREE.Mesh(new THREE.BoxGeometry(.62, .1, .62), new THREE.MeshLambertMaterial({ color: 0xc0283a })); band.position.y = .14; g.add(band);
        const scarf = new THREE.Mesh(new THREE.BoxGeometry(1.06, .16, 1.06), new THREE.MeshLambertMaterial({ color: 0xc0283a })); scarf.position.y = -1.02; g.add(scarf);
        const tail = new THREE.Mesh(new THREE.BoxGeometry(.18, .5, .06), scarf.material); tail.position.set(.3, -1.3, .54); g.add(tail);
        [-1, 1].forEach(s => { const arm = new THREE.Mesh(new THREE.BoxGeometry(.9, .07, .07), wood); arm.position.set(s * .85, -1.45, 0); arm.rotation.z = s * .5; g.add(arm); });
        g.position.set(d.x, d.y, d.z); g.rotation.y = d.yaw; this.root.add(g);
      } else if (d.kind === 'arena') {
        const sign = twoSided(textTex([['TRAINER', 40], ['BATTLE FIELD', 40]], 320, 160), 2.4, 1.2, .6);
        sign.position.set(d.x + (d.ax ? 0 : 7.2), d.y + 1.6, d.z + (d.ax ? 7.2 : 0)); sign.rotation.y = d.ax ? 0 : Math.PI / 2; this.root.add(sign);
        [-1, 1].forEach(s => { const p = new THREE.Mesh(new THREE.BoxGeometry(.12, 1.6, .12), wood); p.position.copy(sign.position).add(new THREE.Vector3(d.ax ? s * 1.1 : 0, -.9, d.ax ? 0 : s * 1.1)); this.root.add(p); });
      }
    }
    if (fruitPts.length) {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(.42, .46, .42), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x222222 }), fruitPts.length), m = new THREE.Matrix4(), c = new THREE.Color();
      fruitPts.forEach(([p, col], i) => { m.makeTranslation(p[0], p[1], p[2]); im.setMatrixAt(i, m); im.setColorAt(i, c.setHex(col)); });
      im.instanceColor.needsUpdate = true; this.root.add(im);
    }
  }

  // ---- birds: spawn near the player, fly in a random straight line just above the treetops
  ceiling(x, z) { let m = 0; for (const [dx, dz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) m = Math.max(m, this.world.topAt(x + dx, z + dz)); return Math.max(m, SEA + 2); }
  spawnBird(p) {
    const B = CONFIG.birds;
    for (let tries = 0; tries < 20; tries++) {
      const a = Math.random() * Math.PI * 2, r = B.spawnDist[0] + Math.random() * (B.spawnDist[1] - B.spawnDist[0]);
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (x < 4 || z < 4 || x > W - 4 || z > W - 4) continue;
      const hd = Math.random() * Math.PI * 2, sp = B.speed[0] + Math.random() * (B.speed[1] - B.speed[0]);
      const above = B.above[0] + Math.random() * (B.above[1] - B.above[0]), y = Math.min(H - 3, this.ceiling(x, z) + above);
      const bird = { pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(Math.sin(hd) * sp, 0, Math.cos(hd) * sp), above, life: B.life, alive: true, ph: Math.random() * 6, hooked: false };
      bird.group = this.makeBird(Math.floor(Math.random() * 3)); bird.group.position.copy(bird.pos); this.root.add(bird.group);
      this.birds.push(bird); return bird;
    }
    return null;
  }
  makeBird(kind) {
    const pal = [[0xf4f6ff, 0x9fc4ff, 0xffb347], [0xc8202e, 0x7a1018, 0xffd040], [0x6a5040, 0x3a2a20, 0xffc060]][kind];
    const body = new THREE.MeshLambertMaterial({ color: pal[0] }), wing = new THREE.MeshLambertMaterial({ color: pal[1] }), beak = new THREE.MeshLambertMaterial({ color: pal[2] });
    const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
    const b = new THREE.Mesh(new THREE.BoxGeometry(.5, .45, .9), body); inner.add(b);
    const head = new THREE.Mesh(new THREE.BoxGeometry(.4, .4, .4), body); head.position.set(0, .2, .55); inner.add(head);
    const bk = new THREE.Mesh(new THREE.BoxGeometry(.12, .1, .22), beak); bk.position.set(0, .16, .84); inner.add(bk);
    [-1, 1].forEach(s => { const e = new THREE.Mesh(new THREE.BoxGeometry(.06, .08, .06), new THREE.MeshBasicMaterial({ color: 0x101010 })); e.position.set(s * .2, .28, .66); inner.add(e); });
    const tail = new THREE.Mesh(new THREE.BoxGeometry(.4, .08, .4), wing); tail.position.set(0, .05, -.6); inner.add(tail);
    const wings = [-1, 1].map(s => { const pivot = new THREE.Group(); pivot.position.set(s * .25, .12, 0); const wm = new THREE.Mesh(new THREE.BoxGeometry(1.1, .06, .6), wing); wm.position.x = s * .55; pivot.add(wm); inner.add(pivot); return pivot; });
    g.userData = { wings, inner }; g.scale.setScalar(1.3); g.traverse(o => o.isMesh && (o.castShadow = true));
    return g;
  }

  update(dt, t, p, playing) {
    this.t = t;
    // twinkle
    if (this.bulbs) {
      const { im, cols, n } = this.bulbs, c = new THREE.Color();
      for (let k = 0; k < 24; k++) { const i = Math.floor(Math.random() * n); const on = Math.sin(t * 3 + i * 1.7) > -.6; im.setColorAt(i, c.setHex(cols[i]).multiplyScalar(on ? 2.4 : .35)); }
      im.instanceColor.needsUpdate = true;
    }
    for (const f of this.flags) { f.g.rotation.y = Math.sin(t * 1.7 + f.ph) * .22; f.g.position.x = f.x + 1.17 * Math.cos(f.g.rotation.y); }
    for (const f of this.flames) {
      const S = f.s; S.visible = Math.abs(f.x - p.x) < 80 && Math.abs(f.z - p.z) < 80; if (!S.visible) continue;
      if (f.i === 0) { const k = 2.5 + Math.sin(t * 9 + f.ph) * .14 + Math.sin(t * 5.3) * .1; S.position.y = f.y + .5; S.scale.set(k, k, 1); S.material.opacity = .5; }
      else if (f.i < 3) { S.material.map = flameFrames()[Math.floor(t * 9 + f.ph) & 3]; S.position.set(f.x + (f.i - 1.5) * .22, f.y, f.z + (f.i - 1.5) * .12); S.scale.set(f.i === 1 ? .8 : .6, (f.i === 1 ? 1.15 : .85) + Math.sin(t * 7 + f.ph) * .07, 1); }
      else { const k = (t * .5 + f.ph) % 1; S.position.set(f.x + Math.sin(t * 2 + f.ph) * .25, f.y + .5 + k * 2.2, f.z + Math.cos(t * 1.6 + f.ph) * .25); S.scale.setScalar(.16 * (1 - k * .6)); S.material.opacity = 1 - k; }
    }
    const an = this.borderAnim; if (an && an.skater) { const a = t * .9, { o, c } = an.skater; o.position.set(c.x + Math.cos(a) * 1.7, c.y, c.z + Math.sin(a) * 1.7); o.rotation.set(0, -a, 0); o.rotateZ(-.2); }
    if (this.havenMotes) {
      const { im, n, d } = this.havenMotes, m = new THREE.Matrix4();
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + t * .12, y = d.y - .6 + ((i * 7) % 5) * .35 + Math.sin(t * 1.3 + i) * .25; m.makeTranslation(d.x + Math.cos(a) * d.r, y, d.z + Math.sin(a) * d.r); im.setMatrixAt(i, m); }
      im.instanceMatrix.needsUpdate = true; this.havenDome.material.opacity = .028 + Math.sin(t * 1.5) * .01;
    }
    // birds
    if (playing) { this.spawnT -= dt; if (this.spawnT <= 0 && this.birds.length < CONFIG.birds.max) { this.spawnBird(p); const s = CONFIG.birds.spawnEvery; this.spawnT = s[0] + Math.random() * (s[1] - s[0]); } }
    for (const b of this.birds) {
      b.life -= dt;
      const sp = b.hooked ? .6 : 1;
      b.pos.x += b.vel.x * dt * sp; b.pos.z += b.vel.z * dt * sp;
      const want = Math.min(H - 3, this.ceiling(b.pos.x + b.vel.x * .6, b.pos.z + b.vel.z * .6) + b.above) - (b.hooked ? 1.2 : 0);
      b.pos.y += (want - b.pos.y) * Math.min(1, dt * 1.8) + Math.sin(t * 2 + b.ph) * .01;
      if (b.pos.x < 1 || b.pos.z < 1 || b.pos.x > W - 1 || b.pos.z > W - 1 || b.life <= 0) b.alive = false;
      const g = b.group, u = g.userData, flap = Math.sin(t * (b.hooked ? 18 : 11) + b.ph);
      g.position.copy(b.pos); g.rotation.y = Math.atan2(b.vel.x, b.vel.z);
      u.wings[0].rotation.z = -flap * .9; u.wings[1].rotation.z = flap * .9; u.inner.position.y = flap * .08; u.inner.rotation.x = b.hooked ? .35 : -.05;
    }
    for (const b of this.birds.filter(b => !b.alive)) this.root.remove(b.group);
    this.birds = this.birds.filter(b => b.alive);
  }
}
