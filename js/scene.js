// Sky (procedural stars, aurora, moon, dawn), snowfall, the frozen sea beyond the island,
// a GPU particle system with code-generated sprites, voxel debris, and the wish-star objects.
import * as THREE from 'three';
import { SEA, W } from './world.js';
import { shineSea } from './shading.js';

export function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uDawn: { value: 0 }, uMoonDir: { value: new THREE.Vector3(-.45, .55, -.7).normalize() } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position = p.xyww; }`,
    fragmentShader: `
      varying vec3 vDir; uniform float uTime, uDawn; uniform vec3 uMoonDir;
      float h31(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.x+p.y)*p.z); }
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*vn(p); p*=2.03; a*=.5; } return s; }
      void main(){
        vec3 d = normalize(vDir); float y = d.y;
        vec3 top = mix(vec3(.012,.012,.05), vec3(.16,.26,.55), uDawn);
        vec3 hor = mix(vec3(.11,.07,.24), vec3(1.,.52,.36), uDawn);
        vec3 col = mix(hor, top, smoothstep(-.02, .55, y));
        col += vec3(.28,.12,.42) * pow(1.-abs(y), 8.) * .5 * (1.-uDawn);
        // stars
        vec3 sp = d * 260.; vec3 cell = floor(sp); float hs = h31(cell);
        if (hs > .982) {
          float s = smoothstep(.42, 0., length(fract(sp) - .5));
          float tw = .6 + .4 * sin(uTime * (2. + hs * 9.) + hs * 50.);
          col += vec3(1., .95, .85) * s * tw * (hs - .982) * 90. * smoothstep(.0, .25, y) * (1. - uDawn);
        }
        // milky band
        float band = exp(-pow(dot(d, normalize(vec3(.3,.5,-.8))) * 3.2, 2.)) * fbm(d.xz * 6. + 3.);
        col += vec3(.22,.18,.38) * band * .35 * smoothstep(.05,.4,y) * (1.-uDawn);
        // aurora curtains, projected onto a sky dome
        if (y > .03) {
          vec2 p = d.xz / (y + .35);
          float a = 0.;
          for (int i = 0; i < 3; i++) {
            float fi = float(i);
            float wave = fbm(vec2(p.x * 1.1 + uTime * .03 + fi * 7., fi * 3.1)) * 2.2;
            float curtain = exp(-pow((p.y + .55 - fi * .35 - wave * .45) * 5.5, 2.));
            float rays = .55 + .45 * fbm(vec2(p.x * 9. + uTime * .2, fi));
            a += curtain * rays * (1. - fi * .22);
          }
          vec3 ac = mix(vec3(.15,1.,.6), vec3(.55,.35,1.), smoothstep(.2, .9, y));
          col += ac * a * .55 * smoothstep(.03, .3, y) * (1. - uDawn * .9);
        }
        // moon
        float m = dot(d, uMoonDir);
        float disk = smoothstep(.99935, .99955, m);
        float crater = fbm(d.xy * 380.) * .25;
        col = mix(col, vec3(1., .97, .9) * (1.6 - crater), disk * (1. - uDawn * .7));
        col += vec3(.75,.8,1.) * (pow(max(m,0.), 600.) * .9 + pow(max(m,0.), 30.) * .06) * (1. - uDawn);
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(450, 48, 24), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -1;
  return mesh;
}

export function makeSnow(count = 3200) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(count * 3), s = new Float32Array(count);
  for (let i = 0; i < count; i++) { p[i * 3] = Math.random() * 70; p[i * 3 + 1] = Math.random() * 40; p[i * 3 + 2] = Math.random() * 70; s[i] = Math.random(); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(s, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uWind: { value: 0 }, uPx: { value: 1 } },
    vertexShader: `attribute float aSeed; uniform float uTime, uWind, uPx; uniform vec3 uCam; varying float vA;
      void main(){
        vec3 p = position; float sp = .8 + aSeed * 1.4;
        p.y = mod(p.y - uTime * sp, 40.) + uCam.y - 18.;
        p.x += sin(uTime * (.6 + aSeed) + aSeed * 30.) * .8 + uTime * uWind;
        p.z += cos(uTime * (.5 + aSeed) + aSeed * 20.) * .8;
        p.xz = mod(p.xz - uCam.xz + 35., 70.) + uCam.xz - 35.;
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1. + aSeed * 1.6) * uPx * (60. / -mv.z), 1., 7. * uPx);
        vA = smoothstep(60., 14., -mv.z) * smoothstep(1.5, 5., -mv.z) * (.5 + aSeed * .5);
      }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(.92,.95,1.), vA * smoothstep(.5, .15, d)); }`,
  });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false;
  return pts;
}

export function makeSeaPlane(atlas, TS, tileIdx, COLS) {
  const c = document.createElement('canvas'); c.width = c.height = TS;
  c.getContext('2d').drawImage(atlas, (tileIdx % COLS) * TS, Math.floor(tileIdx / COLS) * TS, TS, TS, 0, 0, TS, TS);
  const tex = new THREE.CanvasTexture(c); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(3000, 3000); tex.colorSpace = THREE.SRGBColorSpace;
  // endless ice beyond the island, with a hole where the real (breakable) ice blocks are, so digging shows what's below
  tex.repeat.set(1, 1);
  const shape = new THREE.Shape([new THREE.Vector2(-1500, -1500 - W), new THREE.Vector2(1500 + W, -1500 - W), new THREE.Vector2(1500 + W, 1500), new THREE.Vector2(-1500, 1500)]);
  shape.holes.push(new THREE.Path([new THREE.Vector2(0, 0), new THREE.Vector2(W, 0), new THREE.Vector2(W, -W), new THREE.Vector2(0, -W)]));
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), shineSea(new THREE.MeshLambertMaterial({ map: tex, color: 0xffffff })));
  m.rotation.x = -Math.PI / 2; m.position.set(0, SEA + 0.985, 0); // no shadows out here: nothing casts any, and the moon's shadow box leaves a false dark patch
  return m;
}

// ---------- generated sprite sheet: soft dot, sparkle, heart, star ----------
export function spriteSheet() {
  const S = 64, c = document.createElement('canvas'); c.width = S * 4; c.height = S;
  const g = c.getContext('2d');
  // 0 soft dot
  let gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, '#fff'); gr.addColorStop(.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  // 1 sparkle (4-point)
  g.save(); g.translate(S * 1.5, S / 2); g.fillStyle = '#fff';
  g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? 5 : 30; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill();
  gr = g.createRadialGradient(0, 0, 0, 0, 0, 16); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(-16, -16, 32, 32); g.restore();
  // 2 heart (pixel heart, white so it can be tinted)
  const heart = ['01100110', '11111111', '11111111', '11111111', '01111110', '00111100', '00011000'];
  heart.forEach((row, y) => [...row].forEach((v, x) => { if (v === '1') { g.fillStyle = '#fff'; g.fillRect(S * 2 + 4 + x * 7, 8 + y * 7, 7, 7); } }));
  g.fillStyle = 'rgba(0,0,0,.35)'; [[6, 4], [7, 3], [6, 5]].forEach(([x, y]) => g.fillRect(S * 2 + 4 + x * 7, 8 + y * 7, 7, 7));
  // 3 five-point star
  g.save(); g.translate(S * 3.5, S / 2 + 2); g.fillStyle = '#fff';
  g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 11 : 27; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { tex: t, canvas: c };
}

export class Particles {
  constructor(tex, max = 1800, additive = true) {
    this.max = max; this.n = 0;
    this.P = new Float32Array(max * 3); this.V = new Float32Array(max * 3); this.C = new Float32Array(max * 3);
    this.S = new Float32Array(max); this.A = new Float32Array(max); this.K = new Float32Array(max);
    this.life = new Float32Array(max); this.age = new Float32Array(max); this.grav = new Float32Array(max); this.size0 = new Float32Array(max); this.drag = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.aP = new THREE.BufferAttribute(this.P, 3).setUsage(THREE.DynamicDrawUsage);
    this.aC = new THREE.BufferAttribute(this.C, 3).setUsage(THREE.DynamicDrawUsage);
    this.aS = new THREE.BufferAttribute(this.S, 1).setUsage(THREE.DynamicDrawUsage);
    this.aA = new THREE.BufferAttribute(this.A, 1).setUsage(THREE.DynamicDrawUsage);
    this.aK = new THREE.BufferAttribute(this.K, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aP); g.setAttribute('aColor', this.aC); g.setAttribute('aSize', this.aS); g.setAttribute('aAlpha', this.aA); g.setAttribute('aKind', this.aK);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uTex: { value: tex }, uPx: { value: 1 } },
      vertexShader: `attribute vec3 aColor; attribute float aSize, aAlpha, aKind; uniform float uPx; varying vec3 vC; varying float vA, vK;
        void main(){ vC = aColor; vA = aAlpha; vK = aKind; vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * uPx * (260. / max(.5, -mv.z)); }`,
      fragmentShader: `uniform sampler2D uTex; varying vec3 vC; varying float vA, vK;
        void main(){ vec2 uv = vec2((gl_PointCoord.x + vK) / 4., 1. - gl_PointCoord.y); vec4 t = texture2D(uTex, uv); if (t.a * vA < .01) discard; gl_FragColor = vec4(vC * t.rgb, t.a * vA); }`,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false;
    g.setDrawRange(0, 0);
  }
  emit(x, y, z, o = {}) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.P[i * 3] = x; this.P[i * 3 + 1] = y; this.P[i * 3 + 2] = z;
    this.V[i * 3] = o.vx || 0; this.V[i * 3 + 1] = o.vy || 0; this.V[i * 3 + 2] = o.vz || 0;
    const c = o.color || [1, 1, 1]; this.C[i * 3] = c[0]; this.C[i * 3 + 1] = c[1]; this.C[i * 3 + 2] = c[2];
    this.size0[i] = o.size || .3; this.K[i] = o.kind || 0; this.life[i] = o.life || 1; this.age[i] = 0; this.grav[i] = o.grav || 0; this.drag[i] = o.drag ?? .98;
  }
  burst(x, y, z, n, o) { for (let k = 0; k < n; k++) { const a = Math.random() * Math.PI * 2, e = Math.random() * 2 - 1, sp = (o.speed || 3) * (.4 + Math.random() * .6), r = Math.sqrt(1 - e * e); this.emit(x, y, z, { ...o, vx: Math.cos(a) * r * sp, vy: e * sp + (o.up || 0), vz: Math.sin(a) * r * sp, life: (o.life || 1) * (.6 + Math.random() * .6), color: o.colors ? o.colors[k % o.colors.length] : o.color }); } }
  update(dt) {
    let j = 0;
    for (let i = 0; i < this.n; i++) {
      this.age[i] += dt; if (this.age[i] >= this.life[i]) continue;
      if (j !== i) {
        for (let k = 0; k < 3; k++) { this.P[j * 3 + k] = this.P[i * 3 + k]; this.V[j * 3 + k] = this.V[i * 3 + k]; this.C[j * 3 + k] = this.C[i * 3 + k]; }
        this.size0[j] = this.size0[i]; this.K[j] = this.K[i]; this.life[j] = this.life[i]; this.age[j] = this.age[i]; this.grav[j] = this.grav[i]; this.drag[j] = this.drag[i];
      }
      const t = this.age[j] / this.life[j];
      this.V[j * 3 + 1] -= this.grav[j] * dt;
      const dr = Math.pow(this.drag[j], dt * 60);
      for (let k = 0; k < 3; k++) { this.V[j * 3 + k] *= dr; this.P[j * 3 + k] += this.V[j * 3 + k] * dt; }
      this.A[j] = t < .12 ? t / .12 : 1 - Math.pow((t - .12) / .88, 2);
      this.S[j] = this.size0[j] * (t < .15 ? .5 + t / .3 : 1);
      j++;
    }
    this.n = j;
    this.points.geometry.setDrawRange(0, j);
    this.aP.needsUpdate = this.aC.needsUpdate = this.aS.needsUpdate = this.aA.needsUpdate = this.aK.needsUpdate = true;
  }
}

// Voxel debris with simple bounce physics against the world
export class Debris {
  constructor(world, max = 500) {
    this.world = world; this.max = max; this.items = [];
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.count = 0; this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.s = new THREE.Vector3(); this.v3 = new THREE.Vector3(); this.c = new THREE.Color();
  }
  spawn(x, y, z, colors, n = 14) {
    for (let k = 0; k < n && this.items.length < this.max; k++) this.items.push({ x: x + Math.random() * .8 + .1, y: y + Math.random() * .8 + .1, z: z + Math.random() * .8 + .1, vx: (Math.random() - .5) * 5, vy: 2 + Math.random() * 4, vz: (Math.random() - .5) * 5, r: Math.random() * 6, vr: (Math.random() - .5) * 14, s: .09 + Math.random() * .1, life: 1.2 + Math.random() * .9, color: colors[k % colors.length] });
  }
  update(dt) {
    const w = this.world; let n = 0;
    this.items = this.items.filter(p => (p.life -= dt) > 0);
    for (const p of this.items) {
      p.vy -= 22 * dt;
      const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt;
      if (w.solid(nx, p.y, p.z)) p.vx *= -.4; else p.x = nx;
      if (w.solid(p.x, p.y, nz)) p.vz *= -.4; else p.z = nz;
      if (w.solid(p.x, ny, p.z)) { p.vy *= -.35; p.vx *= .7; p.vz *= .7; p.vr *= .6; } else p.y = ny;
      p.r += p.vr * dt;
      const sc = p.s * Math.min(1, p.life * 3);
      this.e.set(p.r, p.r * .7, 0); this.q.setFromEuler(this.e); this.s.set(sc, sc, sc); this.v3.set(p.x, p.y, p.z);
      this.m.compose(this.v3, this.q, this.s);
      this.mesh.setMatrixAt(n, this.m); this.c.setRGB(p.color[0], p.color[1], p.color[2]); this.mesh.setColorAt(n, this.c); n++;
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// ---------- wish star: extruded star + halo + sky beam ----------
const starShape = (() => {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .19 : .45; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? s.lineTo(x, y) : s.moveTo(x, y); }
  s.closePath(); return s;
})();
export const starGeo = new THREE.ExtrudeGeometry(starShape, { depth: .14, bevelEnabled: true, bevelThickness: .07, bevelSize: .05, bevelSegments: 2 });
starGeo.center();
export function haloTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,240,190,1)'); gr.addColorStop(.25, 'rgba(255,210,120,.45)'); gr.addColorStop(1, 'rgba(255,190,90,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function makeWishStar(halo) {
  const grp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffd36a, emissive: 0xffb43c, emissiveIntensity: 2.6, metalness: .3, roughness: .35 });
  const star = new THREE.Mesh(starGeo, mat); grp.add(star);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: 0xffd890, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .9 }));
  sp.scale.set(2.6, 2.6, 1); grp.add(sp);
  // light beam visible from afar
  const bg = new THREE.CylinderGeometry(.22, .5, 60, 12, 1, true); bg.translate(0, 30, 0);
  const beam = new THREE.Mesh(bg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uA: { value: 1 } },
    vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = position.y / 60.; vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uTime, uA; varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){ float edge = pow(1. - abs(dot(vN, vV)), 1.5); float f = (1. - vY) * (1. - vY) * (.55 + .45 * sin(vY * 40. - uTime * 3.)); gl_FragColor = vec4(vec3(1., .78, .4) * f * (1.-edge) * .55 * uA, 1.); }`,
  }));
  grp.add(beam);
  grp.userData = { star, sp, beam, mat };
  return grp;
}
