// The look of the game: small shader additions on top of three.js's normal materials, no extra render passes.
//   terrain   : glinting ice, sparkling snow, flickering lanterns, swaying pine needles, raised texels (High only)
//   fog       : fades into the colour of the horizon, so the far sea and the sky meet without a hard line
//   entities  : characters and hunters pick up lantern and crystal light, and darken in caves
//   grade     : contrast, warmth, soft vignette and dithering inside the existing output pass
//   GroundMarks: soft contact shadows and footprints, one draw call each
import * as THREE from 'three';
import { W, H, SEA, B } from './world.js';
import { T, COLS, ROWS } from './atlas.js';

export const fx = { uTime: { value: 0 }, uMoon: { value: new THREE.Vector3(-.45, .55, -.7).normalize() }, uHorizon: { value: new THREE.Color() } };

// ---- fog: dark and clear up close, the sky's horizon colour far away
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace('mix( gl_FragColor.rgb, fogColor, fogFactor )', 'mix( gl_FragColor.rgb, fogColor * mix( .38, 1., smoothstep( .25, .95, fogFactor ) ), fogFactor )');
export function horizonColor(c, dawn) { // same maths as the sky shader at eye level
  return c.setRGB(.11 + .89 * dawn + .14 * (1 - dawn), .07 + .45 * dawn + .06 * (1 - dawn), .24 + .12 * dawn + .21 * (1 - dawn));
}

const list = a => a.map(t => `t == ${t}.`).join(' || ');
const ICE = list([T.ICE, T.ICE2]), SNOW = list([T.SNOW, T.SNOW2, T.SNOW3, T.LEAVES_TOP, T.LEAVES_TOP2]), LEAF = list([T.LEAVES, T.LEAVES2, T.LEAVES_TOP, T.LEAVES_TOP2, T.LEAVES_UNDER]);
const ICE_GLSL = `
  vec3 iceShine(vec3 wp, vec3 n, float sky) {
    vec3 v = normalize(cameraPosition - wp); vec2 c = floor(wp.xz * 8.);
    vec2 h = fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)))) * 43758.5);
    float dist = length(cameraPosition - wp); vec3 nn = normalize(n + vec3(h.x - .5, 0., h.y - .5) * .13 * smoothstep(160., 20., dist));
    float spec = pow(max(dot(reflect(-v, nn), uMoon), 0.), 190.), fres = pow(1. - max(dot(n, v), 0.), 4.);
    return (vec3(.75, .85, 1.) * spec * .9 + uHorizon * fres * .55) * sky;
  }`;

export function terrainMaterial(map) {
  const m = new THREE.MeshLambertMaterial({ map, vertexColors: true });
  m.defines = { FANCY: 1 };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, fx);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 blight; varying vec3 vBlight, vWP, vWN; varying float vTile; uniform float uTime;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvBlight = blight;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float t = floor(uv.x * ${COLS}.) + floor((1. - uv.y) * ${ROWS}.) * ${COLS}.; vTile = t; vWP = position; vWN = normal;
        #ifdef FANCY
        if (${LEAF}) transformed.xz += vec2(sin(uTime * 1.3 + position.x * .6 + position.y * .4), cos(uTime * 1.1 + position.z * .6 + position.y * .3)) * .035;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBlight, vWP, vWN; varying float vTile; uniform float uTime; uniform vec3 uMoon, uHorizon;\n${ICE_GLSL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef RELIEF
        { // raised texels: compare this texel's brightness with its neighbours inside the same tile
          vec2 dim = vec2(${COLS * 16}., ${ROWS * 16}.), tx = floor(vMapUv * dim), t0 = floor(tx / 16.) * 16.;
          vec2 a = clamp(tx + vec2(1., 0.), t0, t0 + 15.), b = clamp(tx + vec2(0., 1.), t0, t0 + 15.);
          vec3 W3 = vec3(.4, .5, .3); float h0 = dot(texture2D(map, (tx + .5) / dim).rgb, W3), hx = dot(texture2D(map, (a + .5) / dim).rgb, W3) - h0, hy = dot(texture2D(map, (b + .5) / dim).rgb, W3) - h0;
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv);
          float det = ux.x * uy.y - uy.x * ux.y;
          if (abs(det) > 1e-12) { vec3 tg = normalize((dpx * uy.y - dpy * ux.y) / det), bt = normalize((dpy * ux.x - dpx * uy.x) / det); normal = normalize(normal - (tg * hx + bt * hy) * 1.6 * smoothstep(40., 12., length(vViewPosition))); }
        }
        #endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float flick = 1. + .05 * sin(uTime * 6.3 + vWP.x * .5 + vWP.z * .3) + .035 * sin(uTime * 11.7 + vWP.z * .7);
        totalEmissiveRadiance += vBlight * flick * diffuseColor.rgb;
        #ifdef FANCY
        { float t = floor(vTile + .5), sky = vColor.r * vColor.r;
          if (${ICE}) totalEmissiveRadiance += iceShine(vWP, vWN, sky * step(.5, vWN.y));
          else if (vWN.y > .5 && (${SNOW})) {
            float d = length(cameraPosition - vWP);
            if (d < 30.) { vec2 c = floor(vWP.xz * 16.); float h = fract(sin(dot(c, vec2(12.99, 78.23))) * 43758.5);
              if (h > .988) { vec3 v = normalize(cameraPosition - vWP); totalEmissiveRadiance += vec3(.75, .88, 1.) * smoothstep(.86, 1., sin(h * 900. + dot(v, vec3(9., 5., 7.)) * 3. + uTime * .8)) * smoothstep(30., 8., d) * 1.6 * (sky + .15); } }
          } }
        #endif`);
  };
  return m;
}
// lanterns and crystals breathe a little
export function glowMaterial(map) {
  const m = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.7, 1.55, 1.5) });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = fx.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = floor(position - normal * .5);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform float uTime;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= 1. + .1 * sin(uTime * 2.1 + vWP.x * 1.3 + vWP.z * 2.1 + vWP.y) + .04 * sin(uTime * 9. + vWP.x * 3.);');
  };
  return m;
}
// the endless sea outside the island gets the same shine as the ice blocks
export function shineSea(m) {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, fx);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform vec3 uMoon, uHorizon;\n${ICE_GLSL}`).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += iceShine(vWP, vec3(0., 1., 0.), 1.);');
  };
  return m;
}

// ---- characters, creatures and hunters standing in block light
const litKey = () => 'lit';
export function makeLit(group) {
  const u = { uBL: { value: new THREE.Vector3() }, uSky: { value: 1 } };
  group.traverse(o => { for (const m of o.isMesh ? [].concat(o.material) : []) if (m.isMeshLambertMaterial && !m.userData.lit) {
    m.userData.lit = 1; m.customProgramCacheKey = litKey;
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uBL; uniform float uSky;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uBL * diffuseColor.rgb; diffuseColor.rgb *= uSky;');
    };
  } });
  return u;
}
export function lightAt(u, world, p, dt) {
  const x = Math.floor(p.x), y = Math.floor(p.y + .9), z = Math.floor(p.z); let s = 15, w = 0, c = 0;
  if (x >= 0 && z >= 0 && x < W && z < W && y >= 0 && y < H) { const i = (y * W + z) * W + x; s = world.sky[i]; w = world.warm[i]; c = world.purp[i]; }
  w = Math.pow(w / 15, 2.2); c = Math.pow(c / 15, 2.2); const k = Math.min(1, dt * 8), v = u.uBL.value;
  v.x += (w * .8 + c * .22 - v.x) * k; v.y += (w * .5 + c * .12 - v.y) * k; v.z += (w * .2 + c * .5 - v.z) * k;
  u.uSky.value += (.3 + .7 * Math.pow(s / 15, 1.4) - u.uSky.value) * k;
}

// ---- final picture: runs inside OutputPass, so it costs almost nothing
export function gradeOutput(pass) {
  const m = pass.material, i = m.fragmentShader.lastIndexOf('}');
  m.fragmentShader = m.fragmentShader.slice(0, i) + `
    vec3 c = gl_FragColor.rgb; float l = dot(c, vec3(.3, .59, .11));
    c = mix(vec3(l), c, 1.1);                                           // a little more colour
    c = mix(c, c * c * (3. - 2. * c), .22);                             // soft contrast
    c += vec3(.022, .008, -.012) * smoothstep(.35, .9, l) + vec3(-.004, 0., .014) * (1. - smoothstep(0., .4, l)); // warm lights, cool shadows
    vec2 q = vUv - .5; c *= 1. - dot(q, q) * .42;                       // vignette
    c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.; // hides colour bands in the sky
    gl_FragColor.rgb = c;
  }`;
}

// ---- contact shadows and footprints
export class GroundMarks {
  constructor(scene) {
    const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.45, 'rgba(255,255,255,.65)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    const flat = new THREE.PlaneGeometry(1, 1); flat.rotateX(-Math.PI / 2);
    const mk = (n, o) => { const im = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...o }), n); im.count = 0; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(im); return im; };
    this.blobs = mk(48, { map: new THREE.CanvasTexture(c), color: 0x05030f, opacity: .5 });
    this.prints = mk(90, { color: 0x4d5f9c, opacity: .5 }); this.steps = []; this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.up = new THREE.Vector3(0, 1, 0); this.a = new THREE.Vector3(); this.b = new THREE.Vector3();
  }
  clear() { this.steps = []; this.prints.count = this.blobs.count = 0; }
  begin() { this.n = 0; }
  blob(world, p, size) {
    if (this.n >= 48) return; const y = world.groundBelow(p.x, p.y + .3, p.z), h = p.y - y; if (h > 9 || y < 1) return;
    const s = size * Math.max(.25, 1 - h * .09); this.m.makeScale(s, 1, s).setPosition(p.x, y + .025, p.z); this.blobs.setMatrixAt(this.n++, this.m);
  }
  print(world, p, yaw, side, size = 1) {
    const x = p.x + Math.cos(yaw) * side * .13 * size, z = p.z - Math.sin(yaw) * side * .13 * size, y = Math.floor(p.y + .05), b = world.get(Math.floor(x), y - 1, Math.floor(z));
    if ((b !== B.SNOW && b !== B.GRASS) || world.solid(x, y + .1, z)) return;
    if (this.steps.length >= 90) this.steps.shift(); this.steps.push({ x, y: y + .015, z, yaw, size, t: 0 });
  }
  end(dt) {
    this.blobs.count = this.n; this.blobs.instanceMatrix.needsUpdate = true;
    let n = 0; for (const s of this.steps) { s.t += dt; const k = Math.min(1, (14 - s.t) / 4); if (k <= 0) continue; this.q.setFromAxisAngle(this.up, s.yaw); this.m.compose(this.a.set(s.x, s.y, s.z), this.q, this.b.set(.17 * s.size * k, 1, .27 * s.size * k)); this.prints.setMatrixAt(n++, this.m); }
    this.steps = this.steps.filter(s => s.t < 14); this.prints.count = n; this.prints.instanceMatrix.needsUpdate = true;
  }
}
