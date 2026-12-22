import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildAtlas, atlasMips, blockIcon, TS, COLS, T } from './atlas.js';
import { World, W, H, SEA, CH, NCH, B, BLOCKS } from './world.js';
import { makeSky, makeSnow, makeSeaPlane, spriteSheet, Particles, Debris, makeWishStar, haloTexture } from './scene.js';
import { Trainer, Creature, Dragon, SPECIES } from './entities.js';
import { Sound } from './audio.js';
import { SkinChar, NPC, loadSkin, loadSkinP } from './chars.js';
import { Chaser, CHASERS } from './chasers.js';
import { mulberry32 } from './noise.js';
import { Extras } from './extras.js';
import { terrainMaterial, glowMaterial, makeLit, lightAt, gradeOutput, horizonColor, GroundMarks, fx } from './shading.js';
import { Route, drawRoute } from './route.js';
import { CONFIG } from './config.js';
import * as API from './api.js';

const $ = id => document.getElementById(id);
const OFFICIAL_SEED = CONFIG.season.officialSeed; // Wish Hunt island: same for everyone until the season ends
const SEASON_OVER = Date.now() >= Date.parse(CONFIG.season.until);
const NIGHT = CONFIG.nightMinutes * 60; // seconds until dawn (the run's time limit)
const store = { get(k, d) { try { const v = localStorage.getItem('bkm-wishes:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('bkm-wishes:' + k, JSON.stringify(v)); } catch (e) { } } };
const isPhone = matchMedia('(pointer: coarse)').matches; // phones and tablets, not laptops that also have a touchscreen
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
// player settings (Settings button on the title screen and in the pause menu)
const SETTINGS_DEFAULT = { sens: +(store.get('sens', 1)) || 1, invert: false, fov: 62, vol: .8, music: true, shake: true, splits: true, ghost: true, countdown: true, speedo: false };
const settings = Object.assign({}, SETTINGS_DEFAULT, store.get('settings', {}));
// directional sound: pan a sound left/right (and muffle it from behind) by where it is relative to the camera
function soundAt(pos, fn) {
  if (!pos || !player) return fn();
  const dx = pos.x - player.pos.x, dz = pos.z - player.pos.z, l = Math.hypot(dx, dz) || 1;
  const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw), fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  const pan = (dx * rx + dz * rz) / l * .9, back = Math.max(0, -(dx * fx + dz * fz) / l);
  sound.at(pan, back * .8, fn);
}

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.info.autoReset = false; renderer.toneMappingExposure = 1.1;
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, .1, 900);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .55, .5, .93);
const outPass = new OutputPass(); gradeOutput(outPass); composer.addPass(bloom); composer.addPass(outPass);
let quality = store.get('gfx', 'medium'); // Low / Medium / High: Medium by default, change it on the title screen or in Settings
function applyQuality() {
  const dpr = devicePixelRatio || 1;
  const pr = quality === 'high' ? Math.min(2, dpr) : quality === 'medium' ? Math.min(isPhone ? 1 : 1.35, dpr) : Math.min(.85, dpr);
  renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
  bloom.enabled = quality !== 'low';
  terrainMat.defines = quality === 'low' ? {} : quality === 'medium' ? { FANCY: 1 } : { FANCY: 1, RELIEF: 1 }; terrainMat.needsUpdate = true;
  const aa = quality === 'high' ? 2 : 0; for (const rt of [composer.renderTarget1, composer.renderTarget2]) if (rt.samples !== aa) { rt.samples = aa; rt.dispose(); } // smooth block edges on High
  renderer.shadowMap.enabled = quality !== 'low' && !isPhone; // phones keep the soft shadows under characters
  moon.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
  if (moon.shadow.map) { moon.shadow.map.dispose(); moon.shadow.map = null; }
  camera.far = quality === 'low' ? 320 : quality === 'medium' ? 600 : 900; camera.updateProjectionMatrix();
  if (scene.fog) scene.fog.density = quality === 'low' ? .015 : .0105;
  try { snow.visible = quality !== 'low'; } catch (e) { }
  CONFIG.birds.max = quality === 'low' ? 4 : 8;
  resize();
  $('qualityBtn').textContent = 'Graphics: ' + quality[0].toUpperCase() + quality.slice(1);
  document.querySelectorAll('#gfxSeg button, #gfxSeg2 button').forEach(b => b.classList.toggle('on', b.dataset.q === quality));
}
function setQuality(q) { quality = q; store.set('gfx', q); slowFrames = 0; applyQuality(); }
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h); composer.setSize(w, h);
  bloom.resolution.set(w / 2, h / 2);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const px = renderer.getPixelRatio();
  snow.material.uniforms.uPx.value = px * h / 800; parts.mat.uniforms.uPx.value = px * h / 800; partsN.mat.uniforms.uPx.value = px * h / 800;
}

// ---------------------------------------------------------------- textures & lights
const atlasCanvas = buildAtlas(11);
const atlasTex = new THREE.CanvasTexture(atlasCanvas);
atlasTex.magFilter = THREE.NearestFilter; atlasTex.minFilter = THREE.NearestMipmapLinearFilter; atlasTex.colorSpace = THREE.SRGBColorSpace; atlasTex.generateMipmaps = false;
atlasTex.mipmaps = atlasMips(atlasCanvas);
const terrainMat = terrainMaterial(atlasTex), glowMat = glowMaterial(atlasTex);

const hemi = new THREE.HemisphereLight(0x8090ff, 0x4a3f78, 1.15); scene.add(hemi);
const moon = new THREE.DirectionalLight(0xb4c2ff, 2.0);
moon.castShadow = true; moon.shadow.bias = -0.0006; moon.shadow.normalBias = .04;
Object.assign(moon.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 220 });
scene.add(moon, moon.target);
const MOON_DIR = new THREE.Vector3(-.45, .55, -.7).normalize();

const sky = makeSky(); scene.add(sky);
const snow = makeSnow(isTouch ? 1800 : 3200); scene.add(snow);
scene.fog = new THREE.FogExp2(0x1d1a44, .0105);
const sprites = spriteSheet();
const parts = new Particles(sprites.tex, 2200, true); scene.add(parts.points);
const partsN = new Particles(sprites.tex, 400, false); scene.add(partsN.points);
const halo = haloTexture(), marks = new GroundMarks(scene);
const logoImg = new Image(); logoImg.src = 'img/logo-winter.webp';
const logoTex = new THREE.Texture(logoImg); logoTex.colorSpace = THREE.SRGBColorSpace;
logoImg.onload = () => { logoTex.needsUpdate = true; bannerTex.userData.draw(); boardTexs.forEach(t => t.userData.draw()); };
// banner cloth: deep purple with the logo and the server address, painted in code
const bannerTex = (() => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 448; const g = c.getContext('2d');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.userData.draw = () => {
    const gr = g.createLinearGradient(0, 0, 0, 448); gr.addColorStop(0, '#3a2560'); gr.addColorStop(1, '#1b1326'); g.fillStyle = gr; g.fillRect(0, 0, 256, 448);
    g.fillStyle = '#ffd978'; g.fillRect(0, 0, 256, 10); g.fillRect(14, 10, 4, 400); g.fillRect(238, 10, 4, 400);
    g.beginPath(); g.moveTo(0, 400); g.lineTo(128, 448); g.lineTo(256, 400); g.lineTo(256, 448); g.lineTo(0, 448); g.fillStyle = '#07040f'; g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over';
    if (logoImg.complete && logoImg.naturalWidth) g.drawImage(logoImg, 33, 26, 190, 190);
    g.textAlign = 'center'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 6;
    g.fillStyle = '#ffe9a8'; g.font = '900 48px Nunito, sans-serif'; g.fillText('BAKUMON', 128, 266);
    g.fillStyle = '#ffffff'; g.font = '900 27px Nunito, sans-serif'; g.fillText('bakumon.net', 128, 314);
    g.fillStyle = '#d9c9ff'; g.font = '800 22px Nunito, sans-serif'; g.fillText('Play your way!', 128, 356); g.shadowBlur = 0;
    t.needsUpdate = true;
  };
  t.userData.draw(); return t;
})();
const boardTexs = [];
if (document.fonts) document.fonts.ready.then(() => { boardTexs.forEach(t => t.userData.draw()); bannerTex.userData.draw(); });
const BAKU_FACTS = [
  'Bakumon is a Minecraft Cobblemon server: explore, catch Pok\u00e9mon, build, battle, collect, trade or just hang out.',
  'The Bakumon motto: "There\u2019s no right way to play, just play your way!"',
  'Usually 40 to 90 trainers are online on Bakumon, about 57 on average.',
  'Bakumon is whitelisted: get in with a vouch from a current player, or a staff interview on Discord.',
  'bakumon.net has Pok\u00e9mon spawn data and an item reference for Cobblemon.',
  'On Bakumon you can claim your land and keep what you build.',
  'Night of Tricks and Treats (Oct 29) peaked at about 80 trainers trick-or-treating staff and player teams.',
  'Creep Couture was Bakumon\u2019s Halloween costume contest, judged on a 100-point scorecard.',
  'Team Kow-Pal\u2019s KP Grand Prix (Nov 7\u20138) had doubles battles, the Unova Circuit race and the Flavor Showcase.',
  'Double Down was Team Haze\u2019s duo doubles tournament. The champions won Latios and Latias!',
  'Bakumon teams include Team Rocket, Kow-Pal, Wang Familia, Yamazaki Syndicate, Team Haze, Moon Dwellers, Roscenthal, The Commandmentz and Team X.',
  'Nurse Joys and Cobble Merchants are shared on Bakumon, so they stay where every trainer can reach them.',
];

// tile average colours for debris
const tileCols = (() => {
  const g = atlasCanvas.getContext('2d'), out = {};
  for (let i = 0; i < COLS * 4; i++) {
    const d = g.getImageData((i % COLS) * TS, Math.floor(i / COLS) * TS, TS, TS).data, cs = [];
    for (let k = 0; k < 3; k++) { const p = ((k * 5 + 3) * TS + (k * 4 + 5)) * 4; cs.push([d[p] / 255, d[p + 1] / 255, d[p + 2] / 255].map(v => Math.pow(v, 2.2))); }
    out[i] = cs;
  }
  return out;
})();

// ---------------------------------------------------------------- world & game objects
let world, chunks = [], seaPlane, starObjs = [], creatures = [], dragon, trainer, debris, signs = [];
let seed = OFFICIAL_SEED, official = true;
const sound = new Sound();
sound.muted = store.get('muted', false);

function buildChunk(cx, cz) {
  const old = chunks[cz * NCH + cx];
  const m = world.meshChunk(cx, cz);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(m.col, 3)); g.setAttribute('blight', new THREE.BufferAttribute(m.bl, 3));
  g.setIndex([...m.idxO, ...m.idxE]); g.addGroup(0, m.idxO.length, 0); g.addGroup(m.idxO.length, m.idxE.length, 1);
  g.computeBoundingSphere();
  if (old) { old.geometry.dispose(); old.geometry = g; return; }
  const mesh = new THREE.Mesh(g, [terrainMat, glowMat]); mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh); chunks[cz * NCH + cx] = mesh;
}
let remeshQueue = [];
function flushDirty(priority) {
  for (const id of world.dirty) if (!remeshQueue.includes(id)) remeshQueue.push(id);
  world.dirty.clear();
  if (priority !== undefined) { remeshQueue = remeshQueue.filter(i => i !== priority); buildChunk(priority % NCH, Math.floor(priority / NCH)); }
}

function signTexture(lines, w = 512, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = '#6e4a31'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 32) { g.fillStyle = y % 64 ? '#7b5439' : '#6a4630'; g.fillRect(0, y, w, 30); }
  g.strokeStyle = '#3b271d'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach(([t, size, col], i) => { g.font = `900 ${size}px Nunito, sans-serif`; while (size > 14 && g.measureText(t).width > w - 56) { size -= 2; g.font = `900 ${size}px Nunito, sans-serif`; } g.fillStyle = 'rgba(0,0,0,.35)'; g.fillText(t, w / 2 + 3, (i + .5) * h / lines.length + 3); g.fillStyle = col; g.fillText(t, w / 2, (i + .5) * h / lines.length); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function addSign(x, z, faceYaw, lines) {
  const y = world.topAt(x, z) + 1, grp = new THREE.Group();
  faceYaw = Math.atan2(world.village.x - x, world.village.z - z);
  const post = new THREE.MeshLambertMaterial({ color: 0x4a3124 });
  const p1 = new THREE.Mesh(new THREE.BoxGeometry(.14, 1.6, .14), post); p1.position.set(-.8, .8, 0);
  const p2 = p1.clone(); p2.position.x = .8;
  const face = new THREE.MeshLambertMaterial({ map: signTexture(lines), emissive: 0x241608 }); // readable from both sides
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, .1), [post, post, post, post, face, face]);
  board.position.y = 1.55; grp.add(p1, p2, board);
  grp.position.set(x + .5, y, z + .5); grp.rotation.y = faceYaw; grp.traverse(o => o.isMesh && (o.castShadow = true));
  scene.add(grp); signs.push(grp);
}

function newWorld(s) {
  seed = s; official = s === OFFICIAL_SEED;
  chunks.forEach(c => { scene.remove(c); c.geometry.dispose(); }); chunks = [];
  starObjs.forEach(o => scene.remove(o)); starObjs = [];
  creatures.forEach(c => scene.remove(c.group)); creatures = [];
  signs.forEach(o => scene.remove(o)); signs = [];
  if (dragon) scene.remove(dragon.root);
  if (seaPlane) scene.remove(seaPlane);
  marks.clear(); world = new World(s); world.generate(); world.dirty.clear(); remeshQueue = [];
  for (let cz = 0; cz < NCH; cz++) for (let cx = 0; cx < NCH; cx++) buildChunk(cx, cz);
  seaPlane = makeSeaPlane(atlasCanvas, TS, T.ICE, COLS); scene.add(seaPlane);
  world.stars.forEach(s => { const o = makeWishStar(halo); o.position.set(s.x, s.y, s.z); o.userData.s = s; scene.add(o); starObjs.push(o); });
  const peakTop = Math.max(...world.top);
  dragon = new Dragon(scene, new THREE.Vector3(world.peak.x, Math.min(peakTop + 5, H - 6), world.peak.z));
  for (let i = 0; i < 260; i++) dragon.update(1 / 30);
  if (!debris) { debris = new Debris(world); scene.add(debris.mesh); } else debris.world = world;
  spawnCreatures();
  const v = world.village;
  addSign(v.x - 3, v.z + 12, 0, EVENT_DONE ? [["JIRACHI'S LOST WISHES", 34, '#ffe9a8'], [`SPEEDRUN · UNTIL ${DEADLINE.toUpperCase()}`, 40, '#ffffff'], ['bakumon.net', 34, '#c9a8ff']] : [["JIRACHI'S WISHES & WONDERS", 34, '#ffe9a8'], ['SAT · DEC 26 · 9 PM PH', 40, '#ffffff'], ['bakumon.net', 34, '#c9a8ff']]);
  addSign(v.x + 12, v.z - 3, Math.PI / 2, [['BAKUMON VILLAGE', 48, '#ffe9a8'], ['Find all 12 wishes', 32, '#ffffff'], ['before dawn!', 32, '#ffffff']]);
  dressVillage(); spawnNPCs();
  if (extras) extras.dispose(); extras = new Extras(scene, world, halo);
  buildMinimapBase();
  $('seedLabel').textContent = official ? 'Wish Hunt island (official)' : 'Free play island #' + s;
}

let banners = [], boards = [], emblem = null, dressing = [], extras = null;
function addBanner(x, y, z, yaw, h = 4.4) {
  const grp = new THREE.Group(), wood = new THREE.MeshLambertMaterial({ color: 0x4a3124 }), gold = new THREE.MeshLambertMaterial({ color: 0xd9a441, emissive: 0x3a2508 });
  // pole off to the side so it never covers the cloth from either side
  const pole = new THREE.Mesh(new THREE.BoxGeometry(.16, h, .16), wood); pole.position.set(-.98, h / 2, 0); grp.add(pole);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.9, .1, .1), gold); bar.position.set(-.1, h - .15, 0); grp.add(bar);
  const knob = new THREE.Mesh(new THREE.BoxGeometry(.26, .26, .26), gold); knob.position.set(-.98, h + .1, 0); grp.add(knob);
  const geo = new THREE.PlaneGeometry(1.5, 2.62, 1, 12); geo.translate(0, -1.31, 0);
  const cloth = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: bannerTex, side: THREE.FrontSide, transparent: true, alphaTest: .5, emissive: 0x22163a, emissiveMap: bannerTex, emissiveIntensity: .9 }));
  cloth.position.set(0, h - .2, 0); grp.add(cloth);
  const bgeo = geo.clone(); const uv = bgeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
  const back = new THREE.Mesh(bgeo, new THREE.MeshLambertMaterial({ map: bannerTex, side: THREE.BackSide, transparent: true, alphaTest: .5, emissive: 0x22163a, emissiveMap: bannerTex, emissiveIntensity: .9 }));
  back.position.copy(cloth.position); grp.add(back);
  grp.position.set(x, y, z); grp.rotation.y = yaw; grp.traverse(o => o.isMesh && (o.castShadow = true));
  scene.add(grp); dressing.push(grp);
  banners.push({ cloth, back, base: Float32Array.from(geo.attributes.position.array), ph: Math.random() * 6 });
}
function boardTexture(title, sub, icon) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320; const g = c.getContext('2d');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.userData.draw = () => {
    const gr = g.createLinearGradient(0, 0, 0, 320); gr.addColorStop(0, '#2e1d4d'); gr.addColorStop(1, '#170f2a'); g.fillStyle = gr; g.fillRect(0, 0, 512, 320);
    g.strokeStyle = '#ffd978'; g.lineWidth = 10; g.strokeRect(5, 5, 502, 310);
    if (logoImg.complete && logoImg.naturalWidth) g.drawImage(logoImg, 24, 70, 150, 150);
    g.fillStyle = '#ffe9a8'; g.textAlign = 'left'; let fs = 44; g.font = `900 ${fs}px Nunito, sans-serif`;
    while (fs > 22 && Math.max(...title.split('\n').map(l => g.measureText(l).width)) > 290) { fs -= 2; g.font = `900 ${fs}px Nunito, sans-serif`; }
    title.split('\n').forEach((l, i) => g.fillText(l, 190, 120 + i * 48));
    g.fillStyle = '#d9c9ff'; let ss = 24; g.font = `800 ${ss}px Nunito, sans-serif`; while (ss > 14 && g.measureText(sub).width > 300) { ss--; g.font = `800 ${ss}px Nunito, sans-serif`; } g.fillText(sub, 190, 130 + title.split('\n').length * 48);
    g.fillStyle = '#ffffff'; g.font = '800 22px Nunito, sans-serif'; g.textAlign = 'center'; g.fillText(isTouch ? 'Walk up and tap \u2726 to read' : 'Walk up and press E to read', 256, 290);
    t.needsUpdate = true;
  };
  t.userData.draw(); boardTexs.push(t); return t;
}
const BOARDS = [
  { tab: 'join', title: 'HOW TO JOIN\nBAKUMON', sub: '4 easy steps' },
  { tab: 'events', title: 'PAST EVENTS', sub: 'Halloween, Grand Prix & more' },
  { tab: 'community', title: 'TEAMS &\nCOMMUNITY', sub: 'Play your way!' },
  { tab: 'web', title: 'BAKUMON.NET', sub: 'Spawns, items & info' },
];
// find open, flat ground beside each cabin door: the full board width on one level, nothing above it, nothing blocking the view
function boardSpot(c) {
  const dx = Math.sign(c.door.x), dz = Math.sign(c.door.z), px = dz ? 1 : 0, pz = dx ? 1 : 0;
  const doorX = c.x + c.door.x, doorZ = c.z + c.door.z;
  for (const d of [2, 3, 4, 5, 6]) for (const s of [3, -3, 4, -4, 5, -5]) {
    const x0 = doorX + dx * d + px * s, z0 = doorZ + dz * d + pz * s, y = world.topAt(x0, z0); let ok = y > SEA;
    for (let k = -2; k <= 2 && ok; k++) {
      const x = x0 + px * k, z = z0 + pz * k, b = world.get(x, world.topAt(x, z), z);
      if (Math.abs(k) <= 1 && world.topAt(x, z) !== y) ok = false;
      if (b === B.LEAVES || b === B.LOG || b === B.ROOF || b === B.LANTERN) ok = false;
      for (let yy = y + 1; yy <= y + 4 && ok; yy++) if (world.get(x, yy, z) !== B.AIR) ok = false;
      for (let f = 1; f <= 3 && ok; f++) if (world.topAt(x + dx * f, z + dz * f) > y + 1) ok = false;
    }
    if (ok) return { x: x0, z: z0, y: y + 1, yaw: Math.atan2(dx, dz) };
  }
  return null;
}
function addBoard(spot, def) {
  const v = world.village, y = spot.y ?? world.topAt(spot.x, spot.z) + 1, grp = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x4a3124 });
  [-1, 1].forEach(s => { const p = new THREE.Mesh(new THREE.BoxGeometry(.18, 2.7, .18), wood); p.position.set(s * 1.25, 1.35, 0); grp.add(p); });
  const bt = boardTexture(def.title, def.sub);
  const face = new THREE.MeshLambertMaterial({ map: bt, emissiveMap: bt, emissive: 0xffffff, emissiveIntensity: .6 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.75, .12), [wood, wood, wood, wood, face, face]);
  board.position.y = 1.95; grp.add(board);
  grp.position.set(spot.x + .5, y, spot.z + .5); grp.rotation.y = spot.yaw ?? Math.atan2(v.x - spot.x, v.z - spot.z);
  grp.traverse(o => o.isMesh && (o.castShadow = true)); scene.add(grp); dressing.push(grp);
  boards.push({ pos: new THREE.Vector3(spot.x + .5, y, spot.z + .5), ...def });
}
// Bakumon boards and banners out at the island's landmarks: the frozen lake shore, the forest, the mountain, the open fields
function scatterSigns() {
  const v = world.village, rng = mulberry32((seed ^ 0xb0a4d) >>> 0), placed = [];
  const C = W / 2, distV = (x, z) => Math.hypot(x - v.x, z - v.z);
  const leafy = (x, z, r) => { let n = 0; for (let a = -r; a <= r; a += 2) for (let c = -r; c <= r; c += 2) if (world.get(x + a, world.topAt(x + a, z + c), z + c) === B.LEAVES) n++; return n; };
  const nearIce = (x, z) => [[5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, -4], [4, -4], [-4, 4]].some(([a, c]) => world.topAt(x + a, z + c) <= SEA && world.get(x + a, world.topAt(x + a, z + c), z + c) === B.ICE);
  const REGION = {
    shore: (x, z, y) => y <= SEA + 3 && nearIce(x, z),
    forest: (x, z) => leafy(x, z, 6) >= 8,
    mountain: (x, z, y) => y >= SEA + 12,
    field: (x, z, y) => y < SEA + 14 && leafy(x, z, 4) <= 1 && !nearIce(x, z),
  };
  // width 0 = a single banner pole; width 1 = a 3-block board
  const fits = (x0, z0, half, facing) => {
    const y = world.topAt(x0, z0); if (y <= SEA) return null;
    const [dx, dz] = facing, px = Math.abs(dz) > Math.abs(dx) ? 1 : 0, pz = 1 - px;
    for (let k = -half - 1; k <= half + 1; k++) {
      const x = Math.round(x0 + px * k), z = Math.round(z0 + pz * k), t = world.topAt(x, z), b = world.get(x, t, z);
      if (Math.abs(k) <= half && t !== y) return null;
      if (b === B.LEAVES || b === B.LOG || b === B.ROOF || b === B.LANTERN || b === B.ICE) return null;
      for (let yy = t + 1; yy <= y + 5; yy++) if (world.get(x, yy, z) !== B.AIR) return null;
      for (let f = 1; f <= 3; f++) if (world.topAt(Math.round(x + dx * f), Math.round(z + dz * f)) > y + 1) return null;
    }
    return y + 1;
  };
  const find = (region, half, minGap) => {
    for (let t = 0; t < 6000; t++) {
      const x = 4 + Math.floor(rng() * (W - 8)), z = 4 + Math.floor(rng() * (W - 8)), y = world.topAt(x, z);
      if (distV(x, z) < 24 || !REGION[region](x, z, y)) continue;
      if (placed.some(p => Math.hypot(p.x - x, p.z - z) < minGap) || world.stars.some(s => Math.hypot(s.x - x, s.z - z) < 5)) continue;
      // face whoever is coming from the island's heart (or the village, out on the shore)
      const tx = region === 'shore' ? C : v.x, tz = region === 'shore' ? C : v.z, l = Math.hypot(tx - x, tz - z) || 1, f = [(tx - x) / l, (tz - z) / l];
      const gy = fits(x, z, half, f); if (gy === undefined || gy === null) continue;
      const s = { x, z, y: gy, yaw: Math.atan2(f[0], f[1]), region }; placed.push(s); return s;
    }
    return null;
  };
  world.boards = [];
  ['shore', 'forest', 'mountain', 'field'].forEach((r, i) => { const s = find(r, 1, 26); if (s) { world.boards.push(s); addBoard(s, BOARDS[i % BOARDS.length]); } });
  ['shore', 'shore', 'forest', 'forest', 'mountain', 'field'].forEach(r => { const s = find(r, 0, 18); if (s) addBanner(s.x + .5, s.y, s.z + .5, s.yaw); });
}
function dressVillage() {
  dressing.forEach(o => scene.remove(o)); dressing = []; banners = []; boards = [];
  const v = world.village, base = world.topAt(v.x, v.z);
  // the plaza keeps just one banner per path in; everything else goes out into the island
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + (k % 2 ? .3 : -.3), x = v.x + .5 + Math.cos(a) * 6.5, z = v.z + .5 + Math.sin(a) * 6.5;
    addBanner(x, world.spawn.y, z, Math.atan2(x - v.x - .5, z - v.z - .5));
  }
  scatterSigns();
  for (const b of world.border || []) if (b.board) addBoard({ x: b.bx, z: b.bz, y: b.y, yaw: b.yaw }, { title: b.board[0], sub: b.board[1], tab: 'credits' });
  // floating emblem above the great tree
  emblem = new THREE.Group();
  const em = new THREE.Sprite(new THREE.SpriteMaterial({ map: logoTex, transparent: true, depthWrite: false, fog: false })); em.scale.set(12, 12, 1); emblem.add(em);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: 0xb48cff, blending: THREE.AdditiveBlending, transparent: true, opacity: .55, depthWrite: false, fog: false })); glow.scale.set(18, 18, 1); emblem.add(glow);
  emblem.position.set(v.x + .5, base + 26, v.z + .5); scene.add(emblem); dressing.push(emblem);
  // flag on the summit
  const pk = world.stars[0]; if (pk) addBanner(pk.x + 2.5, world.groundBelow(pk.x + 2.5, H - 1, pk.z) , pk.z, Math.atan2(v.x - pk.x, v.z - pk.z), 5.5);
}
function animateDressing(t) {
  for (const b of banners) {
    const p = b.cloth.geometry.attributes.position, base = b.base;
    for (let i = 0; i < p.count; i++) { const y = base[i * 3 + 1], k = -y / 2.62; p.array[i * 3 + 2] = base[i * 3 + 2] + Math.sin(t * 2.2 + b.ph - y * 1.8) * .16 * k; p.array[i * 3] = base[i * 3] + Math.sin(t * 1.4 + b.ph) * .05 * k; }
    p.needsUpdate = true;
    if (b.back) { b.back.geometry.attributes.position.array.set(p.array); b.back.geometry.attributes.position.needsUpdate = true; }
  }
  if (emblem) { emblem.position.y += Math.sin(t * .9) * .004; emblem.children[1].material.opacity = .45 + .15 * Math.sin(t * 1.6); }
}

// ---------------------------------------------------------------- NPCs (skins) + bubbles
// skins: the event's own characters plus every Team Haze member
const HAZE = [
  ['miki', 'Miki', 1], ['wiggly', 'Wiggly', 1], ['coffee', 'Coffee', 1], ['bimbyj', 'BimbyJ', 0], ['jie', 'Jie', 1], ['jhem', 'Jhem', 1],
  ['ashurafrost', 'Ashurafrost', 0], ['fox', 'Fox', 1], ['sairinx', 'Sairinx', 0], ['filo', 'Filo', 1], ['yaci', 'Yaci', 1], ['kei', 'Kei', 1],
  ['chill', 'Chill', 0], ['max', 'Max', 1], ['stoic', 'Stoic', 0], ['mio', 'Mio', 1], ['zyber', 'Zyber', 0], ['ran', 'Ran', 1],
  ['bapples', 'Bapples', 0], ['hinami', 'Hinami', 1], ['salt', 'Salt', 0], ['drew', 'Drew', 1], ['knight', 'Knight', 0],
].map(([id, name, slim]) => ({ id, name, slim: !!slim, file: `img/haze/${id}.png` }));
const SKINDEF = Object.fromEntries([
  { id: 'player', file: 'img/skins/player.png', slim: true }, ...[1, 2, 3, 4].map(i => ({ id: 'npc' + i, file: `img/skins/npc${i}.png`, slim: true })), ...HAZE,
].map(d => [d.id, d]));
const SKINS = Object.fromEntries(Object.values(SKINDEF).map(d => [d.id, loadSkin(d.file)]));
// four looks that are easy to tell apart: purple kimono, red penguin kimono, blue jacket, crimson armour
const SKIN_CHOICES = [{ id: 'player', name: 'Snow Kimono' }, { id: 'ashurafrost', name: 'Ashurafrost' }, { id: 'max', name: 'Max' }, { id: 'zyber', name: 'Zyber' }];
let skinChoice = Math.max(0, Math.min(SKIN_CHOICES.length - 1, store.get('skin', 0) | 0));

// the Christmas event is on Sat Dec 26 (9 PM PH); the Wish Hunt itself stays open until Jan 31
const EVENT_DONE = Date.now() > Date.UTC(2026, 11, 26, 18); // after 2 AM PH on Dec 27
const DEADLINE = CONFIG.season.deadlineLabel;
const TRIVIA_FACTS = [
  'Mari and Tess love to overhear conversations around spawn.',
  'Yumi is the TCG Master in the Auction House at spawn.',
  'Martin is the Auction Master in the Auction House.',
  'Need team info? Talk to Nihil in the Town Hall at spawn.',
  'Team Kow-Pal built the Evergreen Ravine.',
  'NumbNub has the third-most Air Drop wins on Bakumon.',
  'Selling in the Auction House? There\u2019s a 10% tax when it sells.',
  'Look up! The Doublade on top of the main shop near spawn is sheathed.',
  'Flame Donor Rank gives you 3 Homes.',
  'Our Professor\u2019s in-game name is DikoySan.',
  'An Air Drop lasts 32 minutes, not counting sudden death.',
  'The Battle Tower has 12 levels. How far can you climb?',
  'sairinx won Creep Couture, the Halloween costume contest!',
  'Safety Goggles cost 35k at the market near spawn.',
  'Junard, the \u201cTambay sa Kanto\u201d, loves doing the griddy.',
  'KeiKei_09 is the manager of O!Haze, Team Haze\u2019s shop.',
  'The #1 Air Drop winner on Bakumon is from Wang Familia.',
  'Team Rocket\u2019s base has a Meowth Air Balloon.',
  'Team Eggdrasil\u2019s main base sits in a Deep Lukewarm Ocean.',
  'In Bakumon Rogue, Palkia\u2019s Space Distortion pulls everyone in the air back down.',
  'A Toxtricity looms over the Phantom Troupe arena, watching every battle.',
  'Moon Dweller\u2019s pink base is 20,000 blocks from spawn, with a Porygon floating above it.',
  'In Double Down, the winning beginner was from Team Yey.',
  'WGDrizzile, one of our Helpers, is in Team Code Blue.',
  'Bakumon has 15 official teams right now.',
  'Bakumon\u2019s tagline: \u201cNo right way to play, just play your way!\u201d',
  'Want to join the real Bakumon? Everything you need is on bakumon.net and in the Discord.',
  'Battle tip: Feint goes right through Protect.',
  'Battle tip: Tailwind lasts 4 turns, counting the turn you use it.',
  'Battle tip: in doubles, a move that hits two or more targets does 0.75x damage.',
  'Battle tip: Unburden doubles Speed once the Pok\u00e9mon loses its held item.',
  'Battle tip: Psychic Terrain blocks priority moves against grounded Pok\u00e9mon.',
  'Battle tip: Sturdy does NOT stop Intimidate. Clear Body, Inner Focus and Mirror Armor do.',
  'Battle tip: Helping Hand moves before Fake Out, Extreme Speed and even Protect.',
  'Battle tip: paralysis halves Speed, so under Trick Room a paralyzed Pok\u00e9mon moves earlier.',
  'Battle tip: a Ghost-type\u2019s Curse costs half its max HP, then the target loses 1/4 of its max HP every turn.',
];
// a few at random for each NPC, so every run (and every NPC) has something new to say
const randomFacts = n => { const a = [...TRIVIA_FACTS, ...BAKU_FACTS]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
let npcs = [];
const NPC_DEFS = [
  { name: 'Bakumon Guide', skin: 'npc1', lines: ['Jirachi\u2019s 12 wishes fell all over the island. Follow the golden beams!', 'Something is hunting tonight\u2026 keep moving and don\u2019t let it catch you!', 'This is just a taste. Find out how to join the real Bakumon at bakumon.net!'] },
  { name: 'Village Trainer', skin: 'npc2', lines: ['Bakumon boards stand by the lake, in the forest, on the mountain and out in the fields. One tells you how to join!', 'On Bakumon you can claim your land and keep what you build.', EVENT_DONE ? `The Wish Hunt is open until ${DEADLINE}. Fastest times win prizes!` : 'Our Christmas event is Sat Dec 26, 9 PM PH. See you there!'] },
  { name: 'Shore Watcher', skin: 'npc3', lines: ['Look at the frozen sea from up high\u2026 it spells something!', 'bakumon.net lists every Pok\u00e9mon spawn and item. Super handy.', 'Teams like Team Haze and Team Kow-Pal have hosted their own events!'] },
  { name: 'Mountain Hiker', skin: 'npc4', lines: ['The Professor\u2019s dragon circles this mountain every night.', 'They say the dragon never lands\u2026 and never refuses a passenger.', 'The fastest Wish Hunt times win prizes. Don\u2019t chat too long!'] },
];
const HAZE_LINES = [
  ...(EVENT_DONE ? ['Thanks to everyone who joined Jirachi\u2019s Wishes & Wonders on Dec 26!', 'The Wish Hunt runs until Jan 31. Can you beat the fastest times?'] : ['Jirachi\u2019s Wishes & Wonders is Sat Dec 26, 9 PM PH. Will you be there?', 'Trivia, Bring Me Okami!, Bakumon\u2019s Got Talent and the Christmas Raffle, all in one night!']),
  'Have you seen the event posters around the island? Walk up and take a look.',
  'Team Haze hosted Double Down, a duo doubles tournament on Bakumon!',
  'Bakumon is whitelisted: get a vouch from a friend or apply on the Discord.',
  'There\u2019s no right way to play on Bakumon, just play your way!',
  'bakumon.net has spawn info and an item list. Check it out!',
  'On Bakumon you can claim land and keep everything you build.',
  'Bakumon\u2019s Got Talent is your chance to show the whole server what you can do.',
  'Psst\u2026 keep moving. Something is hunting tonight.',
  'Lots of teams call Bakumon home. Join one, or start your own!',
  'The fastest Wish Hunt times win prizes. Go go go!',
];
const LEADER_LINES = {
  miki: [EVENT_DONE ? `Find all 12 wishes and post your Wish Card before ${DEADLINE}!` : 'Find all 12 wishes, then come celebrate with us on Dec 26 at 9 PM PH!', 'Thanks for playing! Come say hi in the Bakumon Discord.'],
  wiggly: ['The Christmas event has trivia, Bring Me Okami!, a talent show and a raffle!', 'Don\u2019t stand still too long\u2026 the hunter is out tonight.'],
};
function spawnNPCs() {
  placePosters();
  npcs.forEach(n => scene.remove(n.char.root)); npcs = [];
  const v = world.village, rng = mulberry32((seed ^ 0x5eed) >>> 0), taken = [];
  const okBlock = b => b !== B.LEAVES && b !== B.LOG && b !== B.ROOF && b !== B.LANTERN && b !== B.CRYSTAL && b !== B.GIFT && b !== B.ICE;
  // stand on real ground, even under a tree's needles
  const groundUnder = (x, z) => {
    if (x < 3 || z < 3 || x > W - 4 || z > W - 4) return null;
    let y = world.topAt(x, z); while (y > 0 && (world.get(x, y, z) === B.LEAVES || world.get(x, y, z) === B.AIR)) y--;
    const b = world.get(x, y, z); if (!okBlock(b) || y <= SEA) return null;
    if (world.get(x, y + 1, z) !== B.AIR || world.get(x, y + 2, z) !== B.AIR) return null;
    return new THREE.Vector3(x + .5, y + 1, z + .5);
  };
  const clear = (p, d) => taken.every(q => q.distanceTo(p) > d) && world.stars.every(s => Math.hypot(s.x - p.x, s.z - p.z) > 3) && boards.every(b => Math.hypot(b.pos.x - p.x, b.pos.z - p.z) > 2.5);
  const pick = (test, d = 9, tries = 2500) => { for (let t = 0; t < tries; t++) { const x = 3 + Math.floor(rng() * (W - 6)), z = 3 + Math.floor(rng() * (W - 6)); const p = groundUnder(x, z); if (p && test(p, x, z) && clear(p, d)) { taken.push(p); return p; } } return null; };
  const fixed = (x, z) => { const p = new THREE.Vector3(x + .5, world.spawn.y, z + .5); taken.push(p); return p; };
  const add = (skinId, name, lines, pos, yaw) => { if (!pos) return; const d = SKINDEF[skinId]; const mix = [], fx = randomFacts(6); lines.forEach(l => { mix.push(l); if (fx.length) mix.push(fx.shift()); }); mix.push(...fx); const n = new NPC(scene, SKINS[skinId], pos, name, mix, d.slim); if (yaw !== undefined) n.yaw = yaw; npcs.push(n); };
  const distV = p => Math.hypot(p.x - v.x, p.z - v.z), forest = (p, x, z) => world.get(x, world.topAt(x, z), z) === B.LEAVES && distV(p) > 22;
  const shore = (p, x, z) => p.y <= SEA + 3 && [[4, 0], [-4, 0], [0, 4], [0, -4]].some(([a, b]) => world.topAt(x + a, z + b) <= SEA && world.get(x + a, world.topAt(x + a, z + b), z + b) === B.ICE);
  const high = p => p.y > SEA + 15, field = (p, x, z) => !forest(p, x, z) && distV(p) > 24 && p.y < SEA + 14;
  // the event's own guides
  add('npc1', NPC_DEFS[0].name, NPC_DEFS[0].lines, fixed(v.x + 3, v.z + 5));
  add('npc2', NPC_DEFS[1].name, NPC_DEFS[1].lines, fixed(v.x + 4, v.z - 4));
  add('npc3', NPC_DEFS[2].name, NPC_DEFS[2].lines, pick(shore, 10));
  const pk = world.peak; let hike = null; for (let t = .45; t < .85 && !hike; t += .05) { const p = groundUnder(Math.round(v.x + (pk.x - v.x) * t), Math.round(v.z + (pk.z - v.z) * t)); if (p && p.y > SEA + 4) hike = p; }
  add('npc4', NPC_DEFS[3].name, NPC_DEFS[3].lines, hike || pick(high));
  // Team Haze: Miki and Wiggly host the plaza, everyone else is spread over the island (and the one you're playing as stays home)
  const me = SKIN_CHOICES[skinChoice].id, crew = HAZE.filter(h => h.id !== me);
  const lines = h => LEADER_LINES[h.id] || [...HAZE_LINES].sort(() => Math.random() - .5).slice(0, 2);
  const face = p => Math.atan2(world.spawn.x - p.x, world.spawn.z - p.z);
  const leaders = crew.filter(h => LEADER_LINES[h.id]), rest = crew.filter(h => !LEADER_LINES[h.id]);
  [[-2, 5], [-3.6, 3.9]].forEach(([dx, dz], i) => { const h = leaders[i]; if (h) { const p = fixed(v.x + dx, v.z + dz); add(h.id, h.name, lines(h), p, face(p)); } });
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  const queue = [...rest];
  (world.cabins || []).forEach(c => { const h = queue.shift(); if (!h) return; const dx = c.door.x ? -Math.sign(c.door.x) : 0, dz = c.door.z ? -Math.sign(c.door.z) : 0;
    const p = new THREE.Vector3(c.x + .5 + dx * 1.3 + (dz ? 1.3 : 0), c.floor, c.z + .5 + dz * 1.3 + (dx ? 1.3 : 0)); taken.push(p); add(h.id, h.name, lines(h), p, Math.atan2(-dx, -dz)); });
  const plan = [[forest, 7], [shore, 3], [high, 2]];
  for (const [test, n] of plan) for (let k = 0; k < n && queue.length; k++) { const p = pick(test); if (p) { const h = queue.shift(); add(h.id, h.name, lines(h), p); } }
  while (queue.length) { const h = queue.shift(); add(h.id, h.name, lines(h), pick(field, 9) || pick(() => true, 6)); }
  $('bubbles').innerHTML = npcs.map((_, i) => `<div class="bubble" id="bub${i}" hidden><b></b><span></span></div>`).join('');
}

// ---------------------------------------------------------------- Christmas event posters, scattered differently every run
const POSTERS = [
  { id: 'teaser', title: 'Jirachi\u2019s Wishes & Wonders', sub: 'The Bakumon Christmas event \u00b7 Sat Dec 26 \u00b7 9 PM PH' },
  { id: 'trivia', title: 'Professor\u2019s Bakumon Trivia', sub: 'Part of Jirachi\u2019s Wishes & Wonders \u00b7 Sat Dec 26 \u00b7 9 PM PH' },
  { id: 'bringme', title: 'Bring Me Okami!', sub: 'Part of Jirachi\u2019s Wishes & Wonders \u00b7 Sat Dec 26 \u00b7 9 PM PH' },
  { id: 'talent', title: 'Bakumon\u2019s Got Talent', sub: 'Part of Jirachi\u2019s Wishes & Wonders \u00b7 Sat Dec 26 \u00b7 9 PM PH' },
  { id: 'raffle', title: 'Bakumon Christmas Raffle', sub: 'Part of Jirachi\u2019s Wishes & Wonders \u00b7 Sat Dec 26 \u00b7 9 PM PH' },
];
const posterLoader = new THREE.TextureLoader();
POSTERS.forEach(p => { p.src = `img/posters/${p.id}.webp`; p.tex = posterLoader.load(p.src); p.tex.colorSpace = THREE.SRGBColorSpace; p.tex.anisotropy = 4; });
let posterObjs = [];
function posterMesh(def, w, h) {
  const grp = new THREE.Group(), gold = new THREE.MeshLambertMaterial({ color: 0xd9a441, emissive: 0x3a2508 });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + .14, h + .14, .06), gold); frame.position.z = -.03; grp.add(frame);
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: def.tex, emissiveMap: def.tex, emissive: 0xffffff, emissiveIntensity: .5 }));
  pic.position.z = .005; grp.add(pic); return grp;
}
function addPoster(def, pos, yaw, stand) {
  const grp = new THREE.Group();
  if (stand) {
    const wood = new THREE.MeshLambertMaterial({ color: 0x4a3124 });
    [-1, 1].forEach(s => { const p = new THREE.Mesh(new THREE.BoxGeometry(.16, 2.9, .16), wood); p.position.set(s * .86, 1.45, -.1); grp.add(p); });
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.72, 2.12, .08), wood); back.position.set(0, 1.86, -.1); grp.add(back);
    const pm = posterMesh(def, 1.52, 1.9); pm.position.y = 1.86; grp.add(pm);
    const pb = posterMesh(def, 1.52, 1.9); pb.position.set(0, 1.86, -.2); pb.rotation.y = Math.PI; grp.add(pb); // same poster on the back
  } else { const pm = posterMesh(def, 1.04, 1.3); grp.add(pm); }
  grp.position.copy(pos); grp.rotation.y = yaw; grp.traverse(o => o.isMesh && (o.castShadow = true));
  scene.add(grp); posterObjs.push(grp);
  boards.push({ pos: new THREE.Vector3(pos.x, stand ? pos.y : pos.y - 1.25, pos.z), poster: def, title: def.title });
}
function placePosters() {
  posterObjs.forEach(o => scene.remove(o)); posterObjs = [];
  for (let i = boards.length - 1; i >= 0; i--) if (boards[i].poster) boards.splice(i, 1);
  const v = world.village, deck = [];
  const nextDef = () => { if (!deck.length) { deck.push(...POSTERS); for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; } } return deck.pop(); };
  // inside every cabin, on the wall facing the door
  (world.cabins || []).forEach(c => {
    const y = c.floor + 1.3;
    if (c.door.x) { const wx = -Math.sign(c.door.x), x = wx > 0 ? c.x + 3 - .03 : c.x - 2 + .03; addPoster(nextDef(), new THREE.Vector3(x, y, c.z + .5), wx > 0 ? -Math.PI / 2 : Math.PI / 2, false); }
    else { const wz = -Math.sign(c.door.z), z = wz > 0 ? c.z + 3 - .03 : c.z - 2 + .03; addPoster(nextDef(), new THREE.Vector3(c.x + .5, y, z), wz > 0 ? Math.PI : 0, false); }
  });
  // the rest on stands out in the open, a different spread every run
  const spots = [];
  for (let t = 0; t < 4000 && spots.length < 10; t++) {
    const x = 4 + Math.floor(Math.random() * (W - 8)), z = 4 + Math.floor(Math.random() * (W - 8)), y = world.topAt(x, z), b = world.get(x, y, z);
    if (y <= SEA || b === B.LEAVES || b === B.LOG || b === B.ICE || b === B.ROOF || Math.hypot(x - v.x, z - v.z) < 24) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, c]) => Math.abs(world.topAt(x + a, z + c) - y) > 0)) continue;
    let crowded = false; for (let a = -2; a <= 2 && !crowded; a++) for (let c = -2; c <= 2 && !crowded; c++) { const tb = world.get(x + a, world.topAt(x + a, z + c), z + c); if (tb === B.LEAVES || tb === B.LOG || world.topAt(x + a, z + c) > y + 1) crowded = true; }
    if (crowded) continue;
    if (world.stars.some(s => Math.hypot(s.x - x, s.z - z) < 5) || spots.some(s => Math.hypot(s.x - x, s.z - z) < 16)) continue;
    if ((world.boards || []).some(b => Math.hypot(b.x - x, b.z - z) < 8) || (world.cabins || []).some(c => Math.hypot(c.x - x, c.z - z) < 8)) continue;
    spots.push({ x, z, y });
  }
  spots.forEach(s => { const px = s.x + .5, pz = s.z + .5; addPoster(nextDef(), new THREE.Vector3(px, s.y + 1, pz), Math.atan2(v.x - px, v.z - pz) + (Math.random() - .5) * .6, true); });
}
function openPoster(def) {
  if (state === 'play') { infoReturn = 'play'; state = 'reading'; } else infoReturn = null;
  $('posterImg').src = def.src; $('posterImg').alt = def.title + ' poster'; $('posterTitle').textContent = def.title; $('posterSub').textContent = def.sub;
  $('posterView').hidden = false; sound.ui();
}

function updateBubbles() {
  let best = null, bd = 7.5; npcs.forEach(n => { const d = n.pos.distanceTo(player.pos); if (n.talking && d < bd) { bd = d; best = n; } });
  npcs.forEach((n, i) => {
    const el = $('bub' + i); if (!el) return;
    const show = n === best && state === 'play';
    if (!show) { el.hidden = true; return; }
    const v = n.pos.clone(); v.y += 2.25; v.project(camera);
    if (v.z > 1) { el.hidden = true; return; }
    el.hidden = false; el.style.transform = `translate(${(v.x * .5 + .5) * innerWidth}px, ${(-v.y * .5 + .5) * innerHeight}px) translate(-50%, -100%)`;
    el.querySelector('b').textContent = n.name; const sp = el.querySelector('span'); if (sp.textContent !== n.say) sp.textContent = n.say;
  });
}

// ---------------------------------------------------------------- night hunters
let chasers = [], hunter = 'yeti', nextSpawn = 20, allOut = false, metHunter = {}, caught = null, caughtT = 0, heartT = 0;
function spawnChaser(type, near) {
  const p = player.pos;
  for (let tries = 0; tries < 60; tries++) {
    const a = player.yaw + Math.PI + (Math.random() - .5) * 2.4, r = near ? 16 + Math.random() * 6 : impossible ? IMP.spawn[0] + Math.random() * (IMP.spawn[1] - IMP.spawn[0]) : 26 + Math.random() * 12;
    const x = Math.max(3, Math.min(W - 4, p.x + Math.sin(a) * r)), z = Math.max(3, Math.min(W - 4, p.z + Math.cos(a) * r));
    const y = world.topAt(x, z) + 1; if (Math.abs(y - p.y) > 14 && tries < 40) continue;
    const c = new Chaser(scene, type, new THREE.Vector3(x, y, z)); c.life = found >= 11 || impossible ? 1e9 : 12 + found * 2.5; if (impossible) c.abilCd = 2.4 + Math.random() * 2.4; chasers.push(c);
    parts.burst(x, y + 1, z, 40, { speed: 6, life: 1.2, size: .5, kind: 0, color: [.9, .95, 1], grav: 6 });
    debris.spawn(Math.floor(x), y - 1, Math.floor(z), tileCols[T.SNOW], 18);
    soundAt(c.pos, () => sound.hunter(type)); cam.shake = Math.max(cam.shake, .15);
    if (!metHunter[type]) { metHunter[type] = 1; toast(`${CHASERS[type].title} is coming! ${CHASERS[type].hint}`, 3800); }
    return c;
  }
  return null;
}
// ---------------------------------------------------------------- hunter special moves (effects side)
let frostT = 0, giftFly = [], blinkMarks = [];
const giftMat = [new THREE.MeshLambertMaterial({ color: 0xc42a36, emissive: 0x3a0808 }), new THREE.MeshLambertMaterial({ color: 0xffd36a, emissive: 0x4a3008 })];
function hunterFx(kind, d) {
  const p = player.pos, src = d.pos || d.from || d.at, near = src ? src.distanceTo(p) : 99;
  if (window.__g) (window.__fxLog = window.__fxLog || []).push(kind + (d.pos ? '@' + near.toFixed(1) : ''));
  if (kind === 'windup') { if (near < 30) soundAt(d.pos, () => sound.windup(d.type)); }
  else if (kind === 'stomp') {
    parts.burst(d.pos.x, d.pos.y + .2, d.pos.z, 60, { speed: 9, grav: 7, life: 1.1, size: .6, kind: 0, color: [.92, .96, 1] });
    if (near < 30) { soundAt(d.pos, () => sound.stomp()); cam.shake = Math.max(cam.shake, .3 * (1 - near / 30)); }
    if (near < 4.5 && Math.abs(p.y - d.pos.y) < 2.5) { frostT = 1.6; toast('Caught in the Snow Stomp! Slowed for a moment\u2026', 1800); }
  } else if (kind === 'gift') {
    // Present Box: presents rain down in a ring around where you're heading, two blocks high.
    // Break one top present and jump over, use Puffling jump boost, or grapple out.
    const cx = Math.floor(p.x + player.vel.x * .35), cz = Math.floor(p.z + player.vel.z * .35), volley = { hit: false };
    cam.shake = Math.max(cam.shake, near < 20 ? .2 : 0);
    for (const [dx, dz] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
      const g = new THREE.Group(), box = new THREE.Mesh(new THREE.BoxGeometry(.7, .7, .7), giftMat[0]); g.add(box);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(.72, .72, .16), giftMat[1]); g.add(rib); const rib2 = rib.clone(); rib2.rotation.y = Math.PI / 2; g.add(rib2);
      g.position.copy(d.from); scene.add(g); giftFly.push({ g, from: d.from.clone(), to: new THREE.Vector3(cx + dx + .5, p.y, cz + dz + .5), t: -Math.random() * .12, stack: 2, volley });
    }
    if (near < 30) soundAt(d.from, () => sound.hunter('claus'));
    if (!firstPerk.box) { firstPerk.box = 1; scheduled.push({ t: 1.4, fn: () => toast('Boxed in by presents! Break a top present and jump out, or grapple away.', 3600) }); }
  } else if (kind === 'dash') { if (near < 30) soundAt(d.pos, () => sound.hunter('krampus')); parts.burst(d.pos.x, d.pos.y + .5, d.pos.z, 20, { speed: 4, life: .6, size: .4, kind: 0, color: [.6, .55, .55], grav: 3 }); }
  else if (kind === 'burrow') { parts.burst(d.pos.x, d.pos.y + .5, d.pos.z, 30, { speed: 5, life: 1, size: .5, kind: 0, color: [.9, .95, 1], grav: 6 }); if (near < 30) sound.land(); }
  else if (kind === 'blinkMark') { blinkMarks.push({ at: d.at.clone(), t: d.t }); if (Math.hypot(d.at.x - p.x, d.at.z - p.z) < 30) soundAt(d.at, () => sound.hunter('wraith')); }
  else if (kind === 'blink') parts.burst(d.pos.x, d.pos.y + 1, d.pos.z, 40, { speed: 5, life: 1, size: .5, kind: 0, color: [.6, .9, 1], grav: -1 });
}
function updateHunterFx(dt) {
  frostT = Math.max(0, frostT - dt);
  if (frostT > 0 && Math.random() < dt * 30) parts.emit(player.pos.x + (Math.random() - .5), player.pos.y + Math.random() * 1.8, player.pos.z + (Math.random() - .5), { vy: -.3, life: .6, size: .3, kind: 0, color: [.75, .9, 1] });
  for (let i = giftFly.length - 1; i >= 0; i--) {
    const f = giftFly[i]; f.t += dt / CONFIG.presentBox.fly; const k = Math.max(0, Math.min(1, f.t));
    const gy = world.groundBelow(f.to.x, f.to.y + 4, f.to.z);
    f.g.position.set(f.from.x + (f.to.x - f.from.x) * k, f.from.y + (gy + .35 - f.from.y) * k + Math.sin(k * Math.PI) * 3, f.from.z + (f.to.z - f.from.z) * k);
    f.g.rotation.set(k * 6, k * 4, 0);
    if (k >= 1) {
      scene.remove(f.g); giftFly.splice(i, 1);
      const x = Math.floor(f.to.x), z = Math.floor(f.to.z), y = gy, pp = player.pos;
      parts.burst(x + .5, y + .5, z + .5, 34, { speed: 7, grav: 8, life: 1, size: .4, kind: 1, colors: [[1, .3, .4], [1, .85, .4], [.9, .95, 1]] });
      if (f.volley && !f.volley.hit) { f.volley.hit = true; const dd = Math.hypot(pp.x - x, pp.z - z); if (dd < 14) { cam.shake = Math.max(cam.shake, .45 * (1 - dd / 14)); sound.stomp(); sound.hunter('claus'); } parts.burst(x + .5, y + 1, z + .5, 60, { speed: 10, grav: 6, life: 1.2, size: .5, kind: 1, colors: [[1, .85, .4], [1, .3, .4]] }); }
      // never drop it on top of the player
      if (world.haven && Math.hypot(x + .5 - world.haven.x, z + .5 - world.haven.z) < world.haven.r + .5) continue; // no presents inside the Safe Haven
      const inPlayer = yy => Math.abs(pp.x - (x + .5)) < .8 && Math.abs(pp.z - (z + .5)) < .8 && yy + 1 > pp.y && yy < pp.y + 1.8;
      let placed = 0;
      for (let k = 0; k < (f.stack || 1); k++) { const yy = y + k; if (world.get(x, yy, z) === B.AIR && yy > 0 && !inPlayer(yy)) { world.edit(x, yy, z, B.GIFT); placed++; } }
      if (placed) flushDirty(Math.floor(z / CH) * NCH + Math.floor(x / CH));
    }
  }
  for (let i = blinkMarks.length - 1; i >= 0; i--) {
    const b = blinkMarks[i]; b.t -= dt; if (b.t <= 0) { blinkMarks.splice(i, 1); continue; }
    const gy = world.groundBelow(b.at.x, 60, b.at.z);
    if (Math.random() < dt * 50) { const a = Math.random() * 6.28, r = Math.random() * 1.2; parts.emit(b.at.x + Math.cos(a) * r, gy + Math.random() * 2.2, b.at.z + Math.sin(a) * r, { vy: .8, life: .7, size: .4, kind: 0, color: [.6, .9, 1] }); }
  }
}
function clearHunterFx() { giftFly.forEach(f => scene.remove(f.g)); giftFly = []; blinkMarks = []; frostT = 0; }
function updateHunters(dt) {
  const p = player.pos; chaseI = 0;
  { const H = world.haven, was = playerSafe; playerSafe = !!H && Math.hypot(p.x - H.x, p.z - H.z) < H.r && Math.abs(p.y - H.y) < 6;
    if (playerSafe !== was) { $('safeTag').hidden = !playerSafe; if (playerSafe) { sound.tone(660, .6, { type: 'sine', vol: .07 }); sound.tone(990, .8, { type: 'sine', vol: .05, when: .12 }); } } }
  if (devNoHunt) { if (chasers.length) clearHunters(); $('vignette').style.opacity = 0; return; }
  updateHunterFx(dt);
  // the island is safe until the first wish is found
  if (found < 1) { $('vignette').style.opacity = 0; $('dangerArrow').hidden = true; return; }
  if (impossible) {
    // Impossible mode: every hunter wakes at the first wish and never gives up; at 11 wishes a second pack arrives
    if (impPack < 1) { impPack = 1; toast('IMPOSSIBLE MODE: every hunter on the island is awake!', 3600); sound.roar(); }
    if (found >= 11 && impPack < 2) { impPack = 2; allOut = true; toast('ONE WISH LEFT\u2026 the hunters double, and so does their speed!', 4200); sound.roar(); }
    // keep the pack full: one of each hunter (two of each from 11 wishes); a failed spawn just tries again next frame
    for (const t of Object.keys(CHASERS)) if (chasers.filter(c => c.type === t && !c.leaving).length < impPack) spawnChaser(t);
    chasers.forEach(c => { c.life = 1e9; });
  } else {
  const maxN = found >= 11 ? 99 : found >= 8 ? 2 : 1;
  nextSpawn -= dt;
  if (nextSpawn <= 0 && chasers.filter(c => c.type === hunter && !c.leaving).length < maxN) { spawnChaser(hunter); nextSpawn = Math.max(7, 18 - found); }
  }
  for (const c of chasers) { if (c.leaving) continue; c.life -= dt; if (c.life <= 0) { c.leaving = true; parts.burst(c.pos.x, c.pos.y + .5, c.pos.z, 30, { speed: 5, life: 1, size: .5, kind: 0, color: [.9, .95, 1], grav: 5 }); if (c.pos.distanceTo(p) < 30) toast(`${c.def.title} lost your trail\u2026 for now.`, 2200); nextSpawn = Math.max(nextSpawn, 9 - found * .4); } }
  for (const c of chasers.filter(c => c.leaving && c.sink > 1.2)) { c.dispose(scene); chasers.splice(chasers.indexOf(c), 1); }
  if (found >= 11 && !allOut && !impossible) {
    allOut = true; toast('ONE WISH LEFT\u2026 and every hunter on the island is awake!', 4200); sound.roar();
    Object.keys(CHASERS).forEach(t => { if (t !== hunter || chasers.length === 0) spawnChaser(t, true); });
  }
  // difficulty curve: barely a threat at first, climbing steeply towards 8 wishes, then only a little more.
  // Even at the top a sprinting player (7.6) outruns every hunter, and the capped turn rate lets you juke them.
  const k8 = Math.min(found, 8) / 8, over = Math.max(0, found - 8);
  const CV = CONFIG.curve; let mul = CV.base + CV.ramp * k8 * k8 + over * CV.late, turn = CV.turnBase + CV.turnRamp * k8 * k8 + over * CV.turnLate, cdMul = 1;
  if (impossible) { mul = IMP.mul * (found >= 11 ? 2 : 1); turn = IMP.turn; cdMul = found >= 7 ? IMP.cd7 : IMP.cd; }
  let nearest = 1e9, nc = null;
  for (const c of chasers) {
    const got = c.update(dt, time, { player: p, world, mul, turn, found, abilities: (impossible || found >= 3) && !playerSafe, fx: hunterFx, cdMul, noPause: impossible, burrowAt: impossible ? IMP.burrowAt : 9 });
    if (c.stepped) { c.stepped = false; const sd = c.pos.distanceTo(p); if (sd < 42) marks.print(world, c.pos, c.yaw, c.foot = -(c.foot || 1), 2); if (sd < 42) { soundAt(c.pos, () => sound.hunterStep(c.type, Math.pow(1 - sd / 42, 1.4))); if (window.__g) window.__steps = (window.__steps || 0) + 1; } }
    const d = c.pos.distanceTo(p); if (d < nearest) { nearest = d; nc = c; }
    if (d > 80) { c.pos.set(p.x - Math.sin(player.yaw) * 30, 0, p.z - Math.cos(player.yaw) * 30); c.pos.x = Math.max(3, Math.min(W - 4, c.pos.x)); c.pos.z = Math.max(3, Math.min(W - 4, c.pos.z)); c.pos.y = world.topAt(c.pos.x, c.pos.z) + 1; c.rise = 1; }
    { const H = world.haven; if (H) { const dx = c.pos.x - H.x, dz = c.pos.z - H.z, d = Math.hypot(dx, dz); if (d < H.r + .7 && Math.abs(c.pos.y - H.y) < 9) { const k = (H.r + .7) / Math.max(d, .01); c.pos.x = H.x + dx * k; c.pos.z = H.z + dz * k; c.vel.x = 0; c.vel.z = 0; } } } // hunters can't step into the Safe Haven
    if (got && !riding && invuln <= 0 && !playerSafe && state === 'play') { gameOver(c); return; }
    if (c.type === 'wraith' && Math.random() < dt * 20) parts.emit(c.pos.x + (Math.random() - .5), c.pos.y + .8 + Math.random(), c.pos.z + (Math.random() - .5), { vy: .4, life: 1, size: .4, kind: 0, color: [.6, .9, 1] });
  }
  const danger = nc ? Math.max(0, 1 - nearest / 14) : 0;
  // up close: a red glow around the hunter and a shaking camera
  dangerLight.k += ((nc && nearest < 12 ? (1 - nearest / 12) ** 2 * 40 : 0) - dangerLight.k) * Math.min(1, dt * 6);
  if (nc) dangerLight.pos.set(nc.pos.x, nc.pos.y + 1.6, nc.pos.z);
  if (nc && nearest < 8) cam.shake = Math.max(cam.shake, (1 - nearest / 8) ** 2 * .14);
  $('vignette').style.opacity = (danger * .85).toFixed(2);
  const da = $('dangerArrow');
  if (nc && nearest < 30) {
    const ang = Math.atan2(nc.pos.x - p.x, nc.pos.z - p.z), rel = ang - (cam.yaw + Math.PI);
    da.hidden = false; da.style.transform = `translate(-50%,-50%) rotate(${-rel}rad) translateY(-${Math.min(innerWidth, innerHeight) * .36}px)`; da.style.opacity = (.35 + danger * .65).toFixed(2);
  } else da.hidden = true;
  // chase score: starts when a hunter is within 30 blocks and peaks at 3 blocks (heartbeat 60 -> 180 bpm)
  chaseI = nc && !playerSafe ? Math.max(0, Math.min(1, 1 - (nearest - 3) / 27)) : 0;
}
function clearHunters() { chasers.forEach(c => c.dispose(scene)); chasers = []; clearHunterFx(); }
function gameOver(c) {
  if (ghostChar) ghostChar.root.visible = false;
  state = 'caught'; caught = c; caughtT = 0; cam.shake = .5; sound.caught(c.type);
  $('hud').classList.add('cine'); $('touch').hidden = true; $('vignette').style.opacity = 0; $('dangerArrow').hidden = true;
  c.yaw += Math.PI;
}
function updateCaught(dt) {
  caughtT += dt; const c = caught;
  c.t += dt; c.pos.x += Math.sin(c.yaw) * dt * (caughtT > .8 ? 3 : 0); c.pos.z += Math.cos(c.yaw) * dt * (caughtT > .8 ? 3 : 0);
  c.pos.y = c.def.fly ? c.pos.y + dt * .8 : world.groundBelow(c.pos.x, c.pos.y + 1.5, c.pos.z);
  c.phase += dt * 6; c.animate(dt, 0);
  c.group.updateMatrixWorld(true);
  const gp = new THREE.Vector3(); c.grab.getWorldPosition(gp);
  const shrink = c.type === 'claus' ? Math.max(0, 1 - caughtT * 1.2) : 1;
  trainer.root.scale.setScalar(Math.max(.001, shrink));
  trainer.update(dt, { pos: gp.clone().add(new THREE.Vector3(0, -.9 * shrink, 0)), yaw: c.yaw + Math.PI, speed: 0, ground: false, vy: 0, glide: false, lookYaw: c.yaw, t: time, grabbed: true });
  const a = caughtT * .5 + cam.yaw, r = 6.5 - Math.min(2, caughtT);
  const tgt = new THREE.Vector3(c.pos.x, c.pos.y + 1.8, c.pos.z), dir = new THREE.Vector3(Math.sin(a) * r, 1.4, Math.cos(a) * r), len = dir.length(); dir.normalize();
  const hit = world.raycast(tgt, dir, len); const dd = hit ? Math.max(1.2, hit.t - .4) : len;
  camera.position.copy(tgt).addScaledVector(dir, dd); camera.lookAt(tgt.x, tgt.y - .2, tgt.z);
  if (caughtT > 2.8 && $('over').hidden) {
    $('overTitle').textContent = c.def.caught;
    $('overStats').innerHTML = `<div><b>${found}/12</b><span>wishes</span></div><div><b>${fmtCs(Math.round(runTime * 100))}</b><span>time</span></div><div><b>${party.length}</b><span>friends</span></div>`;
    $('overRouteBtn').hidden = !route.pts.length; $('overMsg').textContent = ''; $('overImg').style.display = 'none';
    $('over').hidden = false; $('hud').hidden = true; $('hud').classList.remove('cine');
  }
}

// ---------------------------------------------------------------- the secret
let riding = 0, dragonRider = false;
let impossible = false, impPack = 0, chaseI = 0, playerSafe = false;
const DEV = new URLSearchParams(location.search).has('dev'); let devFly = false, devNoHunt = false, devLm = 0; // developer mode: ?dev=1
// Impossible mode, about 25% harder than its first version: faster, sharper-turning hunters that spawn closer,
// use their moves more often and burrow to you sooner, and a slower wish light and grapple
const IMP = CONFIG.impossible;
function checkSecret(dt) {
  if (dragonRider || riding) return;
  const c = new THREE.Vector3(player.pos.x, player.pos.y + .9, player.pos.z);
  for (let i = 0; i < dragon.n; i++) { const d = dragon.segs[i].position.distanceTo(c); if (d < (i === 0 ? 2.6 : 1.9)) { startRide(); return; } }
}
function startRide() {
  riding = 7; dragonRider = true; sound.roar(); setTimeout(() => sound.finale(), 600); cam.shake = .4;
  $('secret').hidden = false; setTimeout(() => { $('secret').hidden = true; }, 6500);
  parts.burst(player.pos.x, player.pos.y + 1, player.pos.z, 80, { speed: 8, life: 1.6, size: .5, kind: 1, colors: [[.75, .5, 1], [1, .85, .4], [.5, .9, 1]] });
}

function spawnCreatures() {
  const R = mulberry32(seed + 99), v = world.village;
  const land = (minD, maxD) => {
    for (let t = 0; t < 400; t++) {
      const a = R() * Math.PI * 2, r = minD + R() * (maxD - minD), x = Math.floor(v.x + Math.cos(a) * r), z = Math.floor(v.z + Math.sin(a) * r);
      if (x < 3 || z < 3 || x > W - 4 || z > W - 4) continue;
      const h = world.topAt(x, z), b = world.get(x, h, z);
      if (h > SEA && (b === B.GRASS || b === B.SNOW || b === B.COBBLE) && world.get(x, h + 1, z) === B.AIR) return new THREE.Vector3(x + .5, h + 1, z + .5);
    }
    return new THREE.Vector3(v.x + 3, world.topAt(v.x + 3, v.z) + 1, v.z);
  };
  const SC = W / 160;
  for (let i = 0; i < 14; i++) creatures.push(new Creature('puffling', seed * 7 + i, world, land(6, 55 * SC)));
  for (let i = 0; i < 9; i++) creatures.push(new Creature('frostfox', seed * 11 + i, world, land(20, 65 * SC)));
  // Sparkits hover over the landmarks: spire tops, the arch, ruins and barns. Worth a grapple!
  (world.landmarks || []).filter(l => !l.sub).forEach((l, i) => { const y = l.top ? l.top + 1.5 : world.topAt(l.x, l.z) + 2; const c = new Creature('sparkit', seed * 17 + i, world, new THREE.Vector3(l.x + .5, y, l.z + .5)); c.flyH = 1; creatures.push(c); });
  // moths: near cave crystals and village lights
  const crystals = [];
  for (let k = 0; k < 6000 && crystals.length < 40; k++) { const x = (R() * W) | 0, z = (R() * W) | 0; for (let y = 4; y < world.topAt(x, z) - 4; y++) if (world.get(x, y, z) === B.CRYSTAL && world.get(x, y + 1, z) === B.AIR && world.get(x, y + 2, z) === B.AIR) { crystals.push(new THREE.Vector3(x + .5, y + 1, z + .5)); break; } }
  for (let i = 0; i < 8; i++) {
    let home = i < 4 && crystals.length ? crystals[Math.floor(R() * crystals.length)] : new THREE.Vector3(v.x + (R() - .5) * 14, SEA + 6, v.z + (R() - .5) * 14);
    const c = new Creature('glowmoth', seed * 13 + i, world, home); if (i < 4) c.flyH = .8 + R() * .6; creatures.push(c);
  }
  creatures.forEach(c => scene.add(c.group));
}

// ---------------------------------------------------------------- player state
const player = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, ground: false, stepOff: 0, still: 0, glide: false, lastStep: 0, fallStart: 0 };
const cam = { yaw: 0, pitch: .32, dist: 5.4, cur: 5.4, shake: 0 };
const inv = { [B.SNOW]: 24, [B.COBBLE]: 8, [B.PLANKS]: 12, [B.ICE]: 0, [B.LANTERN]: 6, [B.CRYSTAL]: 0 };
const HOTBAR = [B.SNOW, B.COBBLE, B.PLANKS, B.ICE, B.LANTERN, B.CRYSTAL];
const DROP = { [B.SNOW]: B.SNOW, [B.GRASS]: B.SNOW, [B.DIRT]: B.SNOW, [B.GRAVEL]: B.SNOW, [B.STONE]: B.COBBLE, [B.COBBLE]: B.COBBLE, [B.DEEP]: B.COBBLE, [B.BRICK]: B.COBBLE, [B.LOG]: B.PLANKS, [B.PLANKS]: B.PLANKS, [B.ROOF]: B.PLANKS, [B.ICE]: B.ICE, [B.LANTERN]: B.LANTERN, [B.CRYSTAL]: B.CRYSTAL };
let sel = 0, party = [], found = 0, runTime = 0, nightLeft = NIGHT, stats = { broken: 0, placed: 0 };
let state = 'title', ign = store.get('ign', ''), firstPerk = {}, sniffT = 4, explored = new Uint8Array(W * W);
let finaleT = 0, cooldown = 0, dragonMet = false, time = 0;

function resetRun() {
  const s = world.spawn; player.pos.set(s.x, s.y, s.z); player.vel.set(0, 0, 0);
  const ns = world.stars.slice().sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0];
  const ang = ns ? Math.atan2(ns.x - s.x, ns.z - s.z) : 0; player.yaw = ang; cam.yaw = ang + Math.PI; cam.pitch = .22;
  party = []; found = 0; runTime = 0; nightLeft = NIGHT; stats = { broken: 0, placed: 0 }; firstPerk = {}; explored.fill(0); dragonMet = false; finaleT = 0;
  Object.assign(inv, { [B.SNOW]: 24, [B.COBBLE]: 8, [B.PLANKS]: 12, [B.ICE]: 0, [B.LANTERN]: 6, [B.CRYSTAL]: 0 });
  const sd = SKINDEF[SKIN_CHOICES[skinChoice].id], wantSkin = SKINS[sd.id];
  if (trainer && trainer.skin !== wantSkin) { scene.remove(trainer.root); trainer = null; }
  if (!trainer) { trainer = new SkinChar(scene, wantSkin, sd.slim); trainer.skin = wantSkin; }
  trainer.setVisible(true); trainer.root.scale.setScalar(1);
  clearHunters(); hunter = Object.keys(CHASERS)[Math.floor(Math.random() * 4)]; nextSpawn = 22; allOut = false; impPack = 0; metHunter = {}; caught = null; riding = 0; dragonRider = false;
  lightCd = 0; lightCharge = 0; lightWave = 0;
  grap = null; grapCd = [0, 0]; grapUnlocked = false; fling = false; invuln = 0; missHook = null; dangerLight.k = 0; rope.visible = hookMesh.visible = false;
  $('over').hidden = true; $('secret').hidden = true; $('vignette').style.opacity = 0; $('dangerArrow').hidden = true; $('boost').hidden = true;
  partyOpen = false; partyUnlock = false; $('partyPanel').hidden = true; playerSafe = false; $('safeTag').hidden = true;
  updateHotbar(); updateStarsHUD(); updatePartyHUD(); srReset();
}

// ---------------------------------------------------------------- physics
const PW = .3, PH = 1.75;
function collides(x, y, z) {
  const x0 = Math.floor(x - PW), x1 = Math.floor(x + PW), y0 = Math.floor(y), y1 = Math.floor(y + PH - .001), z0 = Math.floor(z - PW), z1 = Math.floor(z + PW);
  for (let yy = y0; yy <= y1; yy++) for (let zz = z0; zz <= z1; zz++) for (let xx = x0; xx <= x1; xx++) if (world.get(xx, yy, zz) !== B.AIR) return true;
  return false;
}
function movePlayer(dt) {
  const p = player.pos, v = player.vel;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) * dt / .35));
  const h = dt / steps; let landed = false, impact = 0;
  for (let s = 0; s < steps; s++) {
    for (const ax of ['x', 'z']) {
      const d = v[ax] * h; if (!d) continue;
      p[ax] += d;
      if (collides(p.x, p.y, p.z)) {
        const up = player.ground && !collides(p.x, p.y + 1.02, p.z);
        if (up) { p.y += 1.02; player.stepOff -= 1.02; }
        else { p[ax] -= d; v[ax] = 0; }
      }
    }
    p.y += v.y * h;
    if (collides(p.x, p.y, p.z)) {
      if (v.y < 0) { p.y = Math.floor(p.y) + 1; impact = -v.y; landed = true; }
      else p.y = Math.floor(p.y + PH) - PH - .001;
      v.y = 0;
    }
  }
  const wasGround = player.ground;
  player.ground = landed || collides(p.x, p.y - .05, p.z);
  p.x = Math.max(1.3, Math.min(W - 1.3, p.x)); p.z = Math.max(1.3, Math.min(W - 1.3, p.z));
  if (p.y < -10) { const s = world.spawn; p.set(s.x, s.y + 2, s.z); toast('Whoosh! Back to the village.'); }
  if (!wasGround && player.ground && impact > 8) { trainer.land = Math.min(1, impact / 18); sound.land(); if (impact > 14) cam.shake = .25; dust(p.x, p.y, p.z, 10); }
}

// ---------------------------------------------------------------- input
const keys = {}; let jumpHeld = false, jumpPressed = false, sprint = false;
const moveIn = { x: 0, y: 0 };
addEventListener('keydown', e => {
  if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) togglePartyPanel(); return; }
  if (partyOpen && e.code === 'Escape') { togglePartyPanel(false); return; }
  if (e.target.tagName === 'INPUT') return;
  if (state === 'reading' && (e.code === 'Escape' || e.code === 'KeyF' || e.code === 'KeyE' || (!$('intro').hidden && (e.code === 'Space' || e.code === 'Enter')))) { e.preventDefault(); closeInfo(); return; }
  keys[e.code] = true;
  if (e.code === 'Space') { if (!jumpHeld) jumpPressed = true; jumpHeld = true; e.preventDefault(); }
  if (state === 'play') {
    if (e.code === 'KeyF') doAction('break');
    if (e.code === 'KeyE') doAction('interact');
    if (e.code === 'KeyG') doPlace();
    if (e.code === 'KeyQ' && !e.repeat) fireGrapple();
    if (e.code === 'KeyR') castLight();
    if (/^Digit[1-6]$/.test(e.code)) { sel = +e.code.slice(5) - 1; updateHotbar(); }
    if (e.code === 'F3' || e.code === 'Backquote') { e.preventDefault(); $('debug').hidden = !$('debug').hidden; }
  }
  if (e.code === 'Escape' && performance.now() - unlockAt < 500) return; // the same Esc that freed the mouse shouldn't also unpause
  if (e.code === 'Escape' || e.code === 'KeyP') { if (state === 'play') pause(); else if (state === 'paused') resume(); }
  if (e.code === 'KeyT' && !e.repeat && ['play', 'paused', 'caught', 'end', 'countdown'].includes(state) && $('settings').hidden) restartRun();
});
addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'Space') jumpHeld = false; if (e.code === 'KeyQ') releaseGrapple('key'); });
const view = $('view');
let drag = null;
view.addEventListener('contextmenu', e => e.preventDefault());
// PC: the mouse is locked to the game while playing, so moving it turns the camera (no dragging) and it can't wander out of the tab.
// Phones keep touch controls; drag-to-look stays as a fallback if the browser refuses the lock.
const canLock = !isTouch && 'requestPointerLock' in view;
const locked = () => document.pointerLockElement === view;
let lockTold = false, unlockAt = 0;
function lockMouse() {
  if (!canLock || state !== 'play' || locked()) return;
  try { const r = view.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) {}
}
document.addEventListener('pointerlockchange', () => {
  if (locked()) { if (partyOpen) { partyOpen = false; partyUnlock = false; $('partyPanel').hidden = true; } drag = null; if (!lockTold) { lockTold = true; toast('Mouse locked to the game: move it to look around. Press Esc to free it.', 3400); } }
  else { unlockAt = performance.now(); if (partyUnlock) return; if (state === 'play') pause(); } // Esc (or leaving the tab) frees the mouse, so pause the run
});
document.addEventListener('mousemove', e => {
  if (!locked() || state !== 'play') return;
  cam.yaw -= e.movementX * .0026 * lookSens; cam.pitch = Math.max(-1.25, Math.min(1.5, cam.pitch + e.movementY * .0022 * lookSens * (settings.invert ? -1 : 1)));
});
let lookSens = +(settings.sens) || 1;
view.addEventListener('pointerdown', e => {
  if (state !== 'play') return;
  if (e.pointerType === 'touch') return touchDown(e);
  if (canLock && !locked()) { lockMouse(); return; } // the first click just grabs the mouse
  if (locked()) { if (e.button === 2) doPlace(); else if (e.button === 0) doAction(isTouch ? 'any' : 'break'); return; }
  drag = { x: e.clientX, y: e.clientY, moved: 0, btn: e.button };
  view.setPointerCapture(e.pointerId);
});
view.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') return touchMove(e);
  if (!drag || locked()) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  if (drag.moved > 5) { cam.yaw -= dx * .0055; cam.pitch = Math.max(-1.25, Math.min(1.5, cam.pitch + dy * .0045 * lookSens * (settings.invert ? -1 : 1))); }
});
view.addEventListener('pointerup', e => {
  if (e.pointerType === 'touch') return touchUp(e);
  if (drag && drag.moved <= 5 && state === 'play') { if (drag.btn === 2) doPlace(); else doAction(drag.touch || isTouch ? 'any' : 'break'); }
  drag = null;
});
addEventListener('wheel', e => { if (state !== 'play') return; sel = (sel + (e.deltaY > 0 ? 1 : 5)) % 6; updateHotbar(); }, { passive: true });
// touch: left half = floating joystick, right half = look
const touches = {}; let joyId = null, joyO = null;
function touchDown(e) {
  if (e.clientX < innerWidth * .45 && joyId === null) { joyId = e.pointerId; joyO = { x: e.clientX, y: e.clientY }; $('joy').style.cssText = `display:block;left:${e.clientX - 60}px;top:${e.clientY - 60}px`; }
  else touches[e.pointerId] = { x: e.clientX, y: e.clientY, moved: 0 };
}
function touchMove(e) {
  if (e.pointerId === joyId) {
    let dx = e.clientX - joyO.x, dy = e.clientY - joyO.y; const d = Math.hypot(dx, dy), m = 55;
    if (d > m) { dx *= m / d; dy *= m / d; }
    moveIn.x = dx / m; moveIn.y = -dy / m; sprint = d > m * .98;
    $('knob').style.transform = `translate(${dx}px,${dy}px)`;
  } else if (touches[e.pointerId]) {
    const t = touches[e.pointerId], dx = e.clientX - t.x, dy = e.clientY - t.y; t.x = e.clientX; t.y = e.clientY; t.moved += Math.abs(dx) + Math.abs(dy);
    cam.yaw -= dx * .0075; cam.pitch = Math.max(-1.25, Math.min(1.5, cam.pitch + dy * .006 * lookSens * (settings.invert ? -1 : 1)));
  }
}
function touchUp(e) {
  if (e.pointerId === joyId) { joyId = null; moveIn.x = moveIn.y = 0; sprint = false; $('joy').style.display = 'none'; $('knob').style.transform = ''; }
  delete touches[e.pointerId];
}
const holdBtn = (id, down, up) => { const el = $(id); el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); el.classList.add('on'); down(); }); ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => el.addEventListener(ev, () => { el.classList.remove('on'); up && up(); })); };
holdBtn('bJump', () => { if (!jumpHeld) jumpPressed = true; jumpHeld = true; }, () => { jumpHeld = false; });
holdBtn('bAct', () => doAction());
holdBtn('bPlace', () => doPlace());

// ---------------------------------------------------------------- wish light: clutch your chest, then a burst of light that sends the hunters running
const LIGHT_CD = CONFIG.light.cooldown, LIGHT_CHARGE = CONFIG.light.charge, LIGHT_SCARE = CONFIG.light.scare, LIGHT_RANGE = CONFIG.light.range;
let lightCd = 0, lightCharge = 0, lightWave = 0;
const glowMatL = () => new THREE.SpriteMaterial({ map: halo, color: 0xfff0c0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, fog: false });
const chestGlow = new THREE.Sprite(glowMatL()); scene.add(chestGlow);
const waveSpr = new THREE.Sprite(glowMatL()); scene.add(waveSpr);
// Every light costs time on every pixel, so one real light is shared: wish light first, then a hunter's red glow, then a Glowmoth's lantern.
const lightPt = new THREE.PointLight(0xfff0c8, 0, 40, 1.4); scene.add(lightPt);
const wishGlow = { k: 0, pos: new THREE.Vector3(), color: new THREE.Color(0xfff0c8), far: 40, decay: 1.4 };
const dangerLight = { k: 0, pos: new THREE.Vector3(), color: new THREE.Color(0xff2a2a), far: 16, decay: 1.6 };
const mothLight = { k: 0, pos: new THREE.Vector3(), color: new THREE.Color(0x8ff0ff), far: 16, decay: 1.6 };
function shareLight() {
  const l = wishGlow.k > .05 ? wishGlow : dangerLight.k > Math.max(.05, mothLight.k) ? dangerLight : mothLight;
  lightPt.color.copy(l.color); lightPt.distance = l.far; lightPt.decay = l.decay; lightPt.intensity = l.k; lightPt.position.copy(l.pos);
}
function castLight() {
  if (state !== 'play' || lightCharge > 0 || riding > 0) return;
  if (lightCd > 0) { sound.fail(); toast(`Wish light recharging: ${Math.ceil(lightCd)}s`, 1200); return; }
  lightCharge = LIGHT_CHARGE; sound.lightCharge();
}
function lightBurst() {
  const p = player.pos; lightCd = impossible ? IMP.lightCd : LIGHT_CD; lightWave = 1;
  parts.burst(p.x, p.y + 1.2, p.z, 110, { speed: 15, grav: 1.5, life: 1.3, size: .6, kind: 1, colors: [[1, 1, .92], [1, .88, .5], [.92, .82, 1]] });
  sound.lightBurst(); cam.shake = Math.max(cam.shake, .35);
  const f = $('flash'); f.style.transition = 'none'; f.style.opacity = .8; requestAnimationFrame(() => requestAnimationFrame(() => { f.style.transition = 'opacity .9s ease-out'; f.style.opacity = 0; }));
  let n = 0; for (const c of chasers) if (!c.leaving && c.pos.distanceTo(p) < LIGHT_RANGE) { c.scare(LIGHT_SCARE); n++; }
  toast(n ? 'The light drives them back! Run!' : 'A burst of wish light!', 2200);
}
function updateLight(dt) {
  const p = player.pos;
  if (lightCd > 0) lightCd = Math.max(0, lightCd - dt / (1 - .2 * Math.min(2, party.filter(c => c.kind === 'sparkit').length)));
  if (lightCharge > 0) { lightCharge -= dt; if (lightCharge <= 0) { lightCharge = 0; lightBurst(); } }
  const k = lightCharge > 0 ? 1 - lightCharge / LIGHT_CHARGE : 0;
  chestGlow.position.set(p.x + Math.sin(player.yaw) * .32, p.y + 1.12, p.z + Math.cos(player.yaw) * .32);
  chestGlow.scale.setScalar(.3 + k * k * 2.8 + Math.sin(time * 45) * .08 * k);
  chestGlow.material.opacity = k > 0 ? .35 + k * .65 : 0;
  if (k > 0 && Math.random() < dt * 60) { const a = Math.random() * 6.28, r = 1.2 + Math.random(); parts.emit(p.x + Math.cos(a) * r, p.y + .4 + Math.random() * 1.6, p.z + Math.sin(a) * r, { vy: .6, life: .5, size: .25, kind: 1, color: [1, .92, .6] }); }
  if (lightWave > 0) { lightWave = Math.max(0, lightWave - dt * 2.2); const w = 1 - lightWave; waveSpr.position.set(p.x, p.y + 1.1, p.z); waveSpr.scale.setScalar(2 + w * 34); waveSpr.material.opacity = lightWave * lightWave * .7; } else waveSpr.material.opacity = 0;
  wishGlow.pos.set(p.x, p.y + 1.4, p.z); wishGlow.k = k * 30 + lightWave * 80;
  const b = $('lightBtn'), ready = lightCd <= 0 && lightCharge <= 0;
  b.classList.toggle('ready', ready); b.style.setProperty('--p', ready ? 1 : (1 - lightCd / (impossible ? IMP.lightCd : LIGHT_CD)).toFixed(3));
  const t = ready ? '' : lightCharge > 0 ? '' : Math.ceil(lightCd) + 's'; if (b.dataset.t !== t) { b.dataset.t = t; b.querySelector('b').textContent = t; }
}
$('lightBtn').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); castLight(); });

// ---------------------------------------------------------------- Wish Grapple (unlocks at 4 wishes)
// Pathfinder-style: the hook flies out, latches, and the rope both reels you in and lets you swing.
// The rope is a one-sided constraint (it can't stretch, only go slack), so tangential speed carries through
// the swing; letting go keeps all of it, and air control only nudges it until you land.
const GRAP_RANGE = CONFIG.grapple.range, GRAP_CD = CONFIG.grapple.cooldown, HOOK_SPEED = 120, REEL = CONFIG.grapple.reel, PULL = CONFIG.grapple.pull, SWING_CAP = CONFIG.grapple.cap;
let slideT = 0, grap = null, grapCd = [0, 0], grapUnlocked = false, fling = false, invuln = 0, grapTold = false, missHook = null;
const ropeMat = new THREE.MeshBasicMaterial({ color: 0xffe29a, fog: false });
const rope = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, 1, 6, 1, true), ropeMat); rope.visible = false; scene.add(rope);
const hookMesh = new THREE.Group();
hookMesh.add(new THREE.Mesh(new THREE.OctahedronGeometry(.2), new THREE.MeshBasicMaterial({ color: 0xfff1c4 })));
const hookGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: 0xffd36a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: .9 })); hookGlow.scale.setScalar(1.4); hookMesh.add(hookGlow);
hookMesh.visible = false; scene.add(hookMesh);
const handPos = () => new THREE.Vector3(player.pos.x + Math.cos(player.yaw) * -.32, player.pos.y + 1.45, player.pos.z - Math.sin(player.yaw) * -.32);
function raySphere(o, d, c, r) { const oc = o.clone().sub(c), b = oc.dot(d), q = oc.lengthSq() - r * r, h = b * b - q; if (h < 0) return null; const t = -b - Math.sqrt(h); return t > 0 ? t : null; }
function grappleAim() {
  const d = new THREE.Vector3(); camera.getWorldDirection(d);
  const o = camera.position.clone().addScaledVector(d, Math.max(0, cam.cur - .4));
  let best = null;
  const hit = world.raycast(o, d, GRAP_RANGE);
  if (hit && hit.b !== B.AIR) { const t = hit.t !== undefined ? hit.t : o.distanceTo(new THREE.Vector3(hit.x + .5, hit.y + .5, hit.z + .5)); best = { t, point: o.clone().addScaledVector(d, t) }; }
  // only the dragon and the hunters can be hooked: never NPCs or creatures
  for (const c of chasers) { if (c.leaving || c.rise > 0) continue; const t = raySphere(o, d, c.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), 1.4); if (t && t < GRAP_RANGE && (!best || t < best.t)) best = { t, ent: { kind: 'hunter', c } }; }
  // birds skim the treetops, so they win over leaves that are up to 2.5 blocks nearer (a little aim assist)
  if (extras) for (const b of extras.birds) { const t = raySphere(o, d, b.pos, 1.7); if (t && t < GRAP_RANGE && (!best || t < best.t + (best.ent ? 0 : 2.5))) best = { t, ent: { kind: 'bird', b } }; }
  for (let i = 0; i < dragon.n; i += 2) { const t = raySphere(o, d, dragon.segs[i].position, 1.7); if (t && t < GRAP_RANGE && (!best || t < best.t)) best = { t, ent: { kind: 'dragon', i } }; }
  return best;
}
const anchorOf = g => g.ent ? (g.ent.kind === 'hunter' ? g.ent.c.pos.clone().add(new THREE.Vector3(0, 1.3, 0)) : g.ent.kind === 'bird' ? g.ent.b.pos.clone() : dragon.segs[g.ent.i].position.clone()) : g.point;
function fireGrapple() {
  if (state !== 'play') return;
  if (!grapUnlocked) { toast(`The Wish Grapple unlocks at 4 wishes (${found}/4).`, 1600); return; }
  if (grap) return; // already out: letting go of Q (or the button) releases it
  if (riding > 0 || lightCharge > 0) return;
  const i = grapCd.findIndex(c => c <= 0);
  if (i < 0) { sound.fail(); toast(`Grapple recharging: ${Math.ceil(Math.min(...grapCd))}s`, 1100); return; }
  const aim = grappleAim();
  if (!aim) { // a miss doesn't cost a charge: the hook just flies out and snaps back
    const d = new THREE.Vector3(); camera.getWorldDirection(d); missHook = { from: handPos(), dir: d, t: 0 }; sound.windup('claus'); return;
  }
  grapCd[i] = impossible ? IMP.grapCd : GRAP_CD;
  grap = { phase: 'fly', ent: aim.ent || null, point: aim.point || null, hook: handPos(), t: 0, stuck: 0 }; hideGrapHint();
  sound.grappleFire();
}
function releaseGrapple(reason) {
  if (!grap) return;
  if (window.__g) (window.__rel = window.__rel || []).push(String(reason) + (grap.ent ? ':' + grap.ent.kind + (grap.ent.b ? (grap.ent.b.alive ? '+' : '-') : '') : ''));
  const v = player.vel;
  if (grap.phase === 'hook') {
    if (reason === 'jump') { v.y = Math.max(v.y, 0) + 6.5; v.x *= 1.08; v.z *= 1.08; sound.jump(); }
    else if (reason === 'reach') v.y = Math.max(v.y, 5.5);
    else if (reason === 'key') { v.x *= 1.06; v.z *= 1.06; v.y += 2.5; }
    else if (reason === 'vault') { v.y = 11.5; v.x *= 1.15; v.z *= 1.15; invuln = 1.1; }
    fling = true; sound.grappleRelease();
  }
  grap = null;
}
function updateGrapple(dt, wx, wz) {
  const p = player.pos, v = player.vel;
  const spk = Math.min(2, party.filter(c => c.kind === 'sparkit').length), cdk = 1 / (1 - .2 * spk);
  grapCd = grapCd.map(c => Math.max(0, c - dt * cdk)); invuln = Math.max(0, invuln - dt);
  if (fling && player.ground) { fling = false; slideT = .45; } // land into a short slide instead of a dead stop
  slideT = Math.max(0, slideT - dt);
  if (missHook) { missHook.t += dt; if (missHook.t > .45) missHook = null; }
  if (extras) extras.birds.forEach(b => b.hooked = !!(grap && grap.ent && grap.ent.b === b && grap.phase === 'hook'));
  if (!grap) return false;
  if (grap.ent && grap.ent.kind === 'bird' && !grap.ent.b.alive) { releaseGrapple(false); return false; }
  const A = anchorOf(grap);
  if (grap.ent && grap.ent.kind === 'hunter' && (grap.ent.c.leaving || !chasers.includes(grap.ent.c))) { releaseGrapple(false); return false; }
  if (grap.phase === 'fly') {
    const to = A.clone().sub(grap.hook), d = to.length(), step = HOOK_SPEED * dt;
    if (d <= step) {
      grap.hook.copy(A); grap.phase = 'hook'; grap.t = 0;
      grap.L = A.distanceTo(new THREE.Vector3(p.x, p.y + 1, p.z));
      parts.burst(A.x, A.y, A.z, 22, { speed: 6, grav: 6, life: .6, size: .35, kind: 1, colors: [[1, .9, .55], [1, 1, .9]] });
      sound.grappleHit(); cam.shake = Math.max(cam.shake, .12);
      { const n0 = A.clone().sub(new THREE.Vector3(p.x, p.y + 1, p.z)).normalize(); v.addScaledVector(n0, 6); if (player.ground) { v.y = Math.max(v.y, 5); player.ground = false; } } // the yank
      if (grap.ent && grap.ent.kind === 'hunter') { grap.ent.c.paused = Math.max(grap.ent.c.paused, 1.8); grap.ent.c.abil = null; }
      if (!grapTold) { grapTold = true; toast('Swing with WASD, jump to let go and keep your speed!', 3000); }
    } else grap.hook.addScaledVector(to, step / d);
    return false;
  }
  // hooked: reel in, pull, and keep the rope from stretching
  grap.t += dt; grap.hook.copy(A);
  const c = new THREE.Vector3(p.x, p.y + 1, p.z), r = A.clone().sub(c), d = r.length(), n = r.divideScalar(Math.max(d, .001));
  grap.L = Math.max(1.4, Math.min(grap.L, d) - REEL * dt);
  if (d < 1.8) { v.multiplyScalar(Math.pow(.02, dt)); v.y = Math.max(v.y, -1); } // reached the hook: hang there
  v.addScaledVector(n, PULL * dt);
  const il = Math.hypot(wx, wz); if (il > .1) { v.x += wx / il * 9 * dt; v.z += wz / il * 9 * dt; } // steer the swing
  const next = c.clone().addScaledVector(v, dt);
  if (A.distanceTo(next) > grap.L) { const out = -v.dot(n); if (out > 0) v.addScaledVector(n, out); }
  const sp = v.length(); if (sp > SWING_CAP) v.multiplyScalar(SWING_CAP / sp);
  // the body faces where it's swinging
  if (Math.hypot(v.x, v.z) > 1) { const ty = Math.atan2(v.x, v.z); let dy = ty - player.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); player.yaw += dy * Math.min(1, dt * 10); }
  grap.stuck = sp < 1.2 ? grap.stuck + dt : 0;
  if (Math.random() < dt * 30) parts.emit(p.x, p.y + .8, p.z, { vy: 0, life: .5, size: .3, kind: 1, color: [1, .88, .55] });
  if (grap.ent && grap.ent.kind === 'hunter' && d < 4) { grap.ent.c.paused = Math.max(grap.ent.c.paused, 1.6); releaseGrapple('vault'); if (!firstPerk.vault) { firstPerk.vault = 1; toast('Vaulted over the hunter! It\u2019s stunned for a moment.', 2600); } }
  else if (grap.t > 12 || grap.stuck > 3) releaseGrapple(false); // holding on: you can hang at the hook point as long as you like (within reason)
  return !!grap;
}
function drawGrapple() {
  const from = handPos();
  let to = null;
  if (grap) to = grap.hook; else if (missHook) { const k = missHook.t < .22 ? missHook.t / .22 : 1 - (missHook.t - .22) / .23; to = missHook.from.clone().addScaledVector(missHook.dir, k * GRAP_RANGE * .6); }
  rope.visible = hookMesh.visible = !!to;
  if (!to) return;
  const mid = from.clone().add(to).multiplyScalar(.5), len = from.distanceTo(to);
  rope.position.copy(mid); rope.scale.set(1, len, 1); rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  hookMesh.position.copy(to); hookMesh.rotation.y += .3;
}
function updateGrapHUD() {
  const b = $('grapBtn'); if (!b) return;
  b.hidden = !grapUnlocked || state !== 'play';
  if (b.hidden) return;
  const pips = b.querySelectorAll('.pip');
  grapCd.forEach((c, i) => { pips[i].style.setProperty('--p', (1 - c / (impossible ? IMP.grapCd : GRAP_CD)).toFixed(3)); pips[i].classList.toggle('ready', c <= 0); });
  b.classList.toggle('ready', grapCd.some(c => c <= 0)); b.classList.toggle('on', !!grap);
}
$('grapBtn').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fireGrapple(); });
['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => $('grapBtn').addEventListener(ev, e => { e.preventDefault(); releaseGrapple('key'); }));

// ---------------------------------------------------------------- quick "how to play" card at the start of every run (clock waits for Go)
const CTRLS_PC = [['WASD', 'move'], ['Mouse', 'look around'], ['Space', 'jump (hold: glide)'], ['Shift', 'sprint'], ['Click / F', 'break blocks'], ['E', 'befriend, read boards & posters'], ['Right-click / G', 'place block'], ['R', 'wish light: scare hunters'], ['T', 'restart the run instantly'], ['Tab', 'party: see buffs, release friends'], ['Hold Q', 'grapple, let go to release (from 4 wishes)'], ['Esc', 'pause']];
const CTRLS_TOUCH = [['Left side', 'move'], ['Right side', 'look around'], ['JUMP', 'jump (hold: glide)'], ['\u2726', 'break, befriend, read'], ['\u25a3', 'place block'], ['\u2600', 'wish light: scare hunters'], ['Hold \u2934', 'grapple, let go to release (from 4 wishes)']];
function openIntro() {
  $('introMode').textContent = impossible ? 'Impossible mode \u00b7 survive all 12 wishes' : seed === OFFICIAL_SEED ? 'Wish Hunt \u00b7 your time counts' : 'Free play';
  $('introImp').hidden = !impossible;
  $('introCtrls').innerHTML = (isTouch ? CTRLS_TOUCH : CTRLS_PC).map(([k, v]) => `<li><b>${k}</b> ${v}</li>`).join('');
  infoReturn = 'play'; state = 'reading'; $('intro').hidden = false;
}
$('introGo').addEventListener('click', () => closeInfo());

// ---------------------------------------------------------------- actions
const ray = { o: new THREE.Vector3(), d: new THREE.Vector3() };
let target = null, nearCreature = null, nearBoard = null;
const hl = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.01, 1.01, 1.01)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .55, depthTest: true }));
hl.visible = false; scene.add(hl);
function eye() { return new THREE.Vector3(player.pos.x, player.pos.y + 1.55, player.pos.z); }
function updateTarget() {
  camera.getWorldDirection(ray.d); ray.o.copy(camera.position).addScaledVector(ray.d, Math.max(0, cam.cur - .6));
  // looking down: aim from your own eyes so the block at your feet is easy to pick
  const down = Math.max(0, Math.min(1, (cam.pitch - .75) / .45)); if (down > 0) ray.o.lerp(eye(), down);
  const hit = world.raycast(ray.o, ray.d, 7.5);
  target = hit && hit.b !== B.AIR && eye().distanceTo(new THREE.Vector3(hit.x + .5, hit.y + .5, hit.z + .5)) < 6.2 ? hit : null;
  hl.visible = !!target; if (target) hl.position.set(target.x + .5, target.y + .5, target.z + .5);
  nearBoard = null; let bb = 3.6;
  for (const b of boards) { const d = Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z); if (d < bb && Math.abs(b.pos.y - player.pos.y) < 3) { bb = d; nearBoard = b; } }
  nearCreature = null; let best = 3.4;
  for (const c of creatures) { if (c.party) continue; const d = c.pos.distanceTo(new THREE.Vector3(player.pos.x, player.pos.y + .6, player.pos.z)); if (d < best) { best = d; nearCreature = c; } }
  const pr = $('prompt');
  if (nearBoard && nearBoard.poster) { pr.textContent = (isTouch ? '✦' : 'E') + ' · View poster: ' + nearBoard.title; pr.hidden = false; }
  else if (nearBoard) { pr.textContent = (isTouch ? '✦' : 'E') + ' · Read: ' + nearBoard.title.replace('\n', ' ').toLowerCase().replace(/(^|\s)\S/g, s => s.toUpperCase()); pr.hidden = false; }
  else if (nearCreature) { pr.textContent = (isTouch ? '✦' : 'E') + ' · Befriend the ' + nearCreature.name; pr.hidden = false; }
  else pr.hidden = true;
}
function doAction(mode = 'any') { // 'any' = phone button (does everything), 'break' = click / F, 'interact' = E (computer)
  if (state !== 'play' || cooldown > 0) return;
  if (mode !== 'break') {
    if (nearBoard) { cooldown = .2; sound.init(); return nearBoard.poster ? openPoster(nearBoard.poster) : openInfo(nearBoard.tab); }
    if (nearCreature) { cooldown = .2; sound.init(); return befriend(nearCreature); }
    if (mode === 'interact') return;
  }
  cooldown = .2; sound.init();
  if (!target) return;
  if (trainer) trainer.swing = 1;
  const b = world.get(target.x, target.y, target.z);
  if (target.y < 1 || b === B.OBSIDIAN) { sound.fail(); return; }
  const def = BLOCKS[b];
  world.edit(target.x, target.y, target.z, B.AIR);
  flushDirty(Math.floor(target.z / CH) * NCH + Math.floor(target.x / CH));
  const drop = DROP[b]; if (drop !== undefined) inv[drop] = (inv[drop] || 0) + 1;
  if (b === B.GIFT) { inv[B.LANTERN] += 2; inv[B.CRYSTAL] += 1; toast('A gift! +2 lanterns, +1 wish crystal'); parts.burst(target.x + .5, target.y + .6, target.z + .5, 30, { speed: 6, grav: 9, life: 1.3, size: .35, kind: 1, colors: [[1, .3, .4], [1, .85, .4], [.6, .9, 1], [.8, .5, 1]] }); }
  else if (b === B.LEAVES && Math.random() < .4) inv[B.SNOW]++;
  debris.spawn(target.x, target.y, target.z, tileCols[def.tiles[1]], 16);
  sound.breakBlock(def.hard); stats.broken++; cam.shake = Math.max(cam.shake, .06);
  updateHotbar();
}
function doPlace() {
  if (state !== 'play' || cooldown > 0 || !target) return;
  cooldown = .2; sound.init();
  const id = HOTBAR[sel]; if (!inv[id]) { toast('No ' + BLOCKS[id].name.toLowerCase() + ' left. Break blocks to collect more.'); sound.fail(); return; }
  const x = target.x + target.nx, y = target.y + target.ny, z = target.z + target.nz;
  if (world.get(x, y, z) !== B.AIR) return;
  const p = player.pos;
  if (x + 1 > p.x - PW && x < p.x + PW && z + 1 > p.z - PW && z < p.z + PW && y + 1 > p.y && y < p.y + PH) {
    // the block would go where your feet are: pop up onto it (pillar up), if there's headroom
    const feet = Math.floor(p.y + .01);
    if (y !== feet && y !== feet - 1 || x !== Math.floor(p.x) || z !== Math.floor(p.z)) return;
    if ([y + 1, y + 2].some(yy => world.get(x, yy, z) !== B.AIR) || world.solid(p.x, y + 2.9, p.z)) return;
    p.y = y + 1.001; player.vel.y = Math.max(player.vel.y, 0);
  }
  if (!world.edit(x, y, z, id)) return;
  flushDirty(Math.floor(z / CH) * NCH + Math.floor(x / CH));
  if (trainer) trainer.swing = 1;
  inv[id]--; stats.placed++; sound.place(); updateHotbar();
  parts.burst(x + .5, y + .5, z + .5, 6, { speed: 1.5, life: .5, size: .25, color: [1, 1, 1] });
}
function befriend(c) {
  const fast = Math.hypot(player.vel.x, player.vel.z) > 3.2;
  if (c.kind === 'frostfox' && (player.still < .5 || fast) && c.state !== 'curious') {
    c.state = 'flee'; c.timer = 2; sound.fail();
    toast('The Frostfox is shy. Stand still and let it come to you.'); return;
  }
  if (party.length >= 8) { toast('Your party is full (8 friends).'); return; }
  c.party = true; c.slot = party.length; party.push(c);
  sound.befriend(); sound.chirp(c.kind);
  for (let i = 0; i < 9; i++) partsN.emit(c.pos.x + (Math.random() - .5), c.pos.y + 1 + Math.random() * .5, c.pos.z + (Math.random() - .5), { vy: 1.5 + Math.random(), vx: (Math.random() - .5) * .8, vz: (Math.random() - .5) * .8, life: 1.4, size: .55, kind: 2, color: [1, .45, .6], drag: .97 });
  if (!firstPerk[c.kind]) { firstPerk[c.kind] = 1; toast(`${c.name} joined you! ${SPECIES[c.kind].perk}.`, 4200); }
  else toast(`${c.name} joined your party.`);
  updatePartyHUD();
}

// ---------------------------------------------------------------- stars & finale
function nearestStar(from) {
  let best = null, bd = 1e9;
  for (const o of starObjs) { const s = o.userData.s; if (s.found) continue; const d = Math.hypot(s.x - from.x, s.z - from.z) + Math.abs(s.y - from.y) * .5; if (d < bd) { bd = d; best = s; } }
  return best;
}
function collectStar(o) {
  const s = o.userData.s; s.found = true; found++; srSplit(found); route.wish(s.x, s.z, runSplits[found - 1]);
  o.userData.collectT = 0; sound.star(found);
  parts.burst(s.x, s.y, s.z, 60, { speed: 7, life: 1.4, size: .5, kind: 1, colors: [[1, .85, .4], [1, .95, .8], [.8, .6, 1]] });
  parts.burst(s.x, s.y, s.z, 24, { speed: 3, life: 1.8, size: .9, kind: 3, color: [1, .8, .35], up: 2 });
  world.removeLight(s.id); flushDirty();
  cam.shake = .12;
  updateStarsHUD();
  if (found === 12) { starObjs.forEach(x => { x.visible = false; }); startFinale(); }
  else if (found === 1 && state === 'play') { const D = CHASERS[hunter]; nextSpawn = 7; sound.roar(); toast(`Wish 1 of 12! Something woke up\u2026 ${D.title} is hunting you, slowly for now. It gets faster with every wish you hold.`, 4400); showFact(0); }
  else if (found === 3 && state === 'play') { const D = CHASERS[hunter]; toast(`Wish 3 of 12! ${D.title} learned its ${D.ability}: ${D.abilityHint}`, 4800); showFact(2); }
  else if (found === 4 && state === 'play') { grapUnlocked = true; sound.finale(); showGrapHint(); toast(`Wish 4! You unlocked the WISH GRAPPLE. ${isTouch ? 'Hold \u2934' : 'Aim with the crosshair and hold Q'} to swing from the ground, trees, ruins, the dragon or a hunter. Let go to fly off. 2 charges, 20s each.`, 5600); showFact(3); }
  else if (found === 8 && state === 'play') { toast('Wish 8 of 12! The hunt gets serious now. Sprint, and sidestep sharply when it lunges.', 4200); sound.roar(); showFact(7); }
  else { toast(`Wish ${found} of 12 · ${fmtCs(Math.round(runTime * 100))}`, 2200); showFact(found - 1); }
}
const jirachiTex = new THREE.TextureLoader().load('img/jirachi.webp', t => { t.colorSpace = THREE.SRGBColorSpace; });
let finaleObjs = [];
function startFinale() {
  clearHunters(); $('vignette').style.opacity = 0; $('dangerArrow').hidden = true;
  state = 'finale'; finaleT = 0; sound.finale(); setTimeout(() => sound.roar(), 1800);
  $('hud').classList.add('cine');
  const v = world.village, top = world.topAt(v.x, v.z);
  const center = new THREE.Vector3(v.x + .5, top + 18, v.z + .5);
  for (let i = 0; i < 12; i++) {
    const o = makeWishStar(halo); o.userData.beam.visible = false; o.scale.setScalar(1.4);
    o.userData.from = player.pos.clone().add(new THREE.Vector3(0, 1.5, 0)); o.userData.to = center.clone().add(new THREE.Vector3(Math.cos(i / 12 * Math.PI * 2) * 7, Math.sin(i / 12 * Math.PI * 2) * 7, 0));
    o.position.copy(o.userData.from); scene.add(o); finaleObjs.push(o);
  }
  const jir = new THREE.Sprite(new THREE.SpriteMaterial({ map: jirachiTex, transparent: true, opacity: 0, depthWrite: false }));
  jir.position.copy(center); jir.scale.set(9, 9.1, 1); scene.add(jir); finaleObjs.push(jir); jir.userData.jirachi = true;
  const big = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: 0xffe0a0, blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false }));
  big.position.copy(center); big.scale.set(30, 30, 1); scene.add(big); finaleObjs.push(big); big.userData.big = true;
  finaleObjs.center = center;
}
function updateFinale(dt) {
  finaleT += dt;
  const c = finaleObjs.center, ft = finaleT;
  finaleObjs.forEach((o, i) => {
    if (o.userData.jirachi) { o.material.opacity = Math.min(1, Math.max(0, (ft - 3) / 1.5)); o.position.y = c.y + Math.sin(ft * 1.4) * .4; return; }
    if (o.userData.big) { o.material.opacity = Math.min(.9, Math.max(0, (ft - 2.6) / 1.2)); return; }
    const k = Math.min(1, Math.max(0, (ft - i * .08) / 2.4)), e = 1 - Math.pow(1 - k, 3);
    const rot = ft * .4, to = o.userData.to.clone().sub(c).applyAxisAngle(new THREE.Vector3(0, 0, 1), rot).add(c);
    o.position.lerpVectors(o.userData.from, to, e); o.position.y += Math.sin(k * Math.PI) * 6;
    o.userData.star.rotation.y = ft * 3 + i;
  });
  if (ft > 3 && Math.random() < dt * 6) { const p = c.clone().add(new THREE.Vector3((Math.random() - .5) * 30, Math.random() * 10 - 2, (Math.random() - .5) * 30)); const col = [[1, .4, .5], [.5, .9, 1], [1, .85, .35], [.75, .5, 1]][(Math.random() * 4) | 0]; parts.burst(p.x, p.y, p.z, 50, { speed: 9, life: 1.6, size: .45, kind: 1, color: col, grav: 4, drag: .95 }); sound.noise(.5, { vol: .12, f: 900 }); }
  // camera orbit
  const a = ft * .25 + cam.yaw, r = 30;
  camera.position.set(c.x + Math.sin(a) * r, c.y - 6 + Math.sin(ft * .3) * 3, c.z + Math.cos(a) * r);
  camera.lookAt(c.x, c.y - 2, c.z);
  if (ft > 10.5 && state === 'finale') endRun(true);
}

// ---------------------------------------------------------------- HUD
function toast(msg, ms = 2600) {
  const el = document.createElement('div'); el.className = 'toast'; el.textContent = msg; $('toasts').appendChild(el);
  while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms);
}
const starSVG = on => `<svg viewBox="0 0 24 24" class="${on ? 'on' : ''}"><path d="M12 2l2.9 6.6 7.1.7-5.4 4.8 1.6 7L12 17.4 5.8 21.1l1.6-7L2 9.3l7.1-.7z"/></svg>`;
function updateStarsHUD() { $('stars').innerHTML = Array.from({ length: 12 }, (_, i) => starSVG(i < found)).join(''); $('starCount').textContent = `${found}/12`; }
let portraits = {};
function updatePartyHUD() {
  $('party').innerHTML = party.map(c => `<img src="${portraits[c.kind + c.colors[1]] || ''}" alt="${c.name}" title="${c.name}">`).join('');
  $('party').classList.toggle('has', party.length > 0);
  if (partyOpen) renderPartyPanel();
}
// ---- party panel: Tab (or tap your friends) opens a small list; click a friend to release it. The game keeps running.
let partyOpen = false;
const PERK_SHORT = { puffling: '+10% jump', sparkit: '\u221220% cooldowns', frostfox: 'sniffs out wishes', glowmoth: 'light + wishes on map' };
function partyBuffs() {
  const n = k => party.filter(c => c.kind === k).length, out = [];
  const pu = Math.min(3, n('puffling')), sp = Math.min(2, n('sparkit'));
  if (pu) out.push(`Jump +${pu * 10}%${n('puffling') > 3 ? ' (max)' : ''}`);
  if (sp) out.push(`Light & grapple cooldowns \u2212${sp * 20}%${n('sparkit') > 2 ? ' (max)' : ''}`);
  if (n('frostfox')) out.push('Wish scent every 8 s');
  if (n('glowmoth')) out.push('Lantern light + wishes on map');
  return out;
}
function renderPartyPanel() {
  const el = $('partyPanel'), b = partyBuffs();
  el.innerHTML = `<div class="ph">Party ${party.length}/8 <span>${isTouch ? 'tap' : 'click'} a friend to release \u00b7 ${isTouch ? 'tap here' : 'Tab'} to close</span></div>`
    + `<div class="pb">${b.length ? b.join(' \u00b7 ') : 'No buffs yet: befriend creatures with F.'}</div>`
    + party.map((c, i) => `<button class="pr" data-i="${i}"><img src="${portraits[c.kind + c.colors[1]] || ''}" alt=""><b>${c.name}</b><i>${PERK_SHORT[c.kind] || ''}</i><em>release</em></button>`).join('');
  el.querySelectorAll('.pr').forEach(btn => btn.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); releaseFriend(+btn.dataset.i); }));
  el.querySelector('.ph').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); togglePartyPanel(false); });
}
function togglePartyPanel(open = !partyOpen) {
  if (open && !['play', 'countdown'].includes(state)) return;
  partyOpen = open; $('partyPanel').hidden = !open;
  if (open) { renderPartyPanel(); if (locked()) { partyUnlock = true; document.exitPointerLock(); } }
  else { partyUnlock = false; lockMouse(); }
}
let partyUnlock = false;
function releaseFriend(i) {
  const c = party[i]; if (!c) return;
  party.splice(i, 1); party.forEach((f, k) => f.slot = k);
  c.party = false; c.state = 'wander'; c.timer = 3; c.releasedAt = time;
  for (let k = 0; k < 8; k++) partsN.emit(c.pos.x + (Math.random() - .5), c.pos.y + .8 + Math.random() * .5, c.pos.z + (Math.random() - .5), { vy: 1.2 + Math.random(), life: 1, size: .3, kind: 1, color: [1, .9, .6] });
  sound.chirp(c.kind); toast(`${c.name} released.`, 1600);
  updatePartyHUD();
}
const icons = {};
function updateHotbar() {
  $('hotbar').innerHTML = HOTBAR.map((id, i) => {
    if (!icons[id]) icons[id] = blockIcon(atlasCanvas, [BLOCKS[id].tiles[0], BLOCKS[id].tiles[1]], 48).toDataURL();
    return `<button class="slot${i === sel ? ' sel' : ''}" data-i="${i}" aria-label="${BLOCKS[id].name}"><img src="${icons[id]}" alt=""><span>${inv[id] || 0}</span></button>`;
  }).join('');
  $('hotbar').querySelectorAll('.slot').forEach(b => b.addEventListener('pointerdown', e => { e.stopPropagation(); sel = +b.dataset.i; updateHotbar(); }));
  $('selName').textContent = BLOCKS[HOTBAR[sel]].name;
}
// minimap
let mapBase = null;
const MAPC = { [B.GRASS]: [222, 230, 250], [B.SNOW]: [240, 244, 255], [B.STONE]: [128, 133, 150], [B.COBBLE]: [150, 150, 165], [B.LOG]: [90, 62, 44], [B.LEAVES]: [40, 96, 79], [B.ICE]: [150, 196, 232], [B.PLANKS]: [166, 117, 75], [B.ROOF]: [150, 45, 60], [B.LANTERN]: [255, 210, 122], [B.CRYSTAL]: [155, 107, 255], [B.GRAVEL]: [110, 113, 132], [B.GIFT]: [196, 42, 54] };
function buildMinimapBase() {
  const c = document.createElement('canvas'); c.width = c.height = W; const g = c.getContext('2d'), img = g.createImageData(W, W);
  for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
    const h = world.top[z * W + x], b = world.get(x, h, z), col = MAPC[b] || [200, 200, 210];
    const shade = .72 + (h - SEA) / 60 + (world.topAt(x - 1, z - 1) < h ? .08 : world.topAt(x - 1, z - 1) > h ? -.1 : 0);
    const i = (z * W + x) * 4; img.data[i] = col[0] * shade; img.data[i + 1] = col[1] * shade; img.data[i + 2] = col[2] * shade; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); mapBase = c;
}
function drawMinimap() {
  const cv = $('minimap'), g = cv.getContext('2d'), S = cv.width, k = S / W;
  g.clearRect(0, 0, S, S); g.save(); g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, 7); g.clip();
  g.drawImage(mapBase, 0, 0, S, S);
  const reveal = party.some(c => c.kind === 'glowmoth') ? 70 : 0;
  for (const o of starObjs) {
    const s = o.userData.s, ex = explored[Math.floor(s.z) * W + Math.floor(s.x)];
    const near = Math.hypot(s.x - player.pos.x, s.z - player.pos.z) < reveal;
    if (!s.found && !ex && !near) continue;
    g.fillStyle = s.found ? 'rgba(255,211,106,.45)' : '#ffd36a'; g.strokeStyle = '#2a1846'; g.lineWidth = 1.5;
    g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 2.4 : 5.5; g.lineTo(s.x * k + Math.cos(a) * r, s.z * k + Math.sin(a) * r); } g.closePath(); g.fill(); g.stroke();
  }
  if (logoImg.complete) g.drawImage(logoImg, world.village.x * k - 11, world.village.z * k - 11, 22, 22);
  const dp = dragon.headPos; g.fillStyle = '#9b6bff'; g.beginPath(); g.arc(dp.x * k, dp.z * k, 3, 0, 7); g.fill();
  g.restore();
  // player arrow
  g.save(); g.translate(player.pos.x * k, player.pos.z * k); g.rotate(-cam.yaw + Math.PI);
  g.fillStyle = '#ff5a66'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 5); g.lineTo(0, 2); g.lineTo(-5, 5); g.closePath(); g.fill(); g.stroke(); g.restore();
  g.strokeStyle = 'rgba(255,217,120,.7)'; g.lineWidth = 2; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, 7); g.stroke();
  g.fillStyle = '#ffe9a8'; g.font = '800 11px Nunito'; g.textAlign = 'center'; g.fillText('N', S / 2, 13);
}
function fmtCs(cs) { cs = Math.max(0, cs | 0); const s = Math.floor(cs / 100); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + '.' + String(cs % 100).padStart(2, '0'); }
function fmtTime(s) { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

// ---------------------------------------------------------------- creature portraits (rendered from the 3D models)
function makePortraits() {
  const rt = new THREE.WebGLRenderTarget(96, 96), sc = new THREE.Scene(), cm = new THREE.PerspectiveCamera(30, 1, .1, 50);
  sc.add(new THREE.HemisphereLight(0xffffff, 0x554477, 2.2)); const dl = new THREE.DirectionalLight(0xffffff, 1.5); dl.position.set(2, 3, 4); sc.add(dl);
  const buf = new Uint8Array(96 * 96 * 4), c2 = document.createElement('canvas'); c2.width = c2.height = 96; const g2 = c2.getContext('2d');
  const oldTM = renderer.toneMapping;
  for (const c of creatures) {
    const key = c.kind + c.colors[1]; if (portraits[key]) continue;
    const clone = new Creature(c.kind, 1, world, new THREE.Vector3()); clone.colors = c.colors; clone.group.clear(); clone.build();
    clone.group.rotation.y = .5; sc.add(clone.group);
    const box = new THREE.Box3().setFromObject(clone.group), ctr = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()).length();
    cm.position.set(ctr.x, ctr.y + sz * .15, ctr.z + sz * 2.1); cm.lookAt(ctr);
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cm);
    renderer.readRenderTargetPixels(rt, 0, 0, 96, 96, buf);
    const id = g2.createImageData(96, 96);
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) { const s = ((95 - y) * 96 + x) * 4, d = (y * 96 + x) * 4; for (let k = 0; k < 4; k++) id.data[d + k] = buf[s + k]; }
    g2.clearRect(0, 0, 96, 96); g2.putImageData(id, 0, 0); portraits[key] = c2.toDataURL();
    sc.remove(clone.group);
  }
  renderer.setRenderTarget(null); renderer.toneMapping = oldTM;
}

// ---------------------------------------------------------------- wish card + verification
function fnv(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function wishCode(name, stars, cs, rider = false, imp = false) {
  let h = fnv(`${name.trim().toLowerCase()}|${stars}|${cs}|${rider ? 'D' : '-'}|${OFFICIAL_SEED}|bakumon-jww-2026${imp ? '|IMPOSSIBLE' : ''}`), s = '';
  for (let i = 0; i < 6; i++) { s += B32[h & 31]; h = (h >>> 5) | ((fnv(s + h) & 31) << 27); }
  return s.slice(0, 3) + '-' + s.slice(3);
}
let lastResult = null;
function endRun(won) {
  state = 'end'; $('hud').classList.remove('cine'); $('hud').hidden = true; $('touch').hidden = true;
  const cs = Math.round(runTime * 100), secs = Math.round(runTime);
  clearHunters(); $('vignette').style.opacity = 0; $('dangerArrow').hidden = true;
  const score = found * 1000 + party.length * 150 + (won ? Math.round(nightLeft) * 2 : 0);
  lastResult = { won, secs, cs, score, found, friends: party.length, official, imp: impossible, rider: dragonRider, code: official && won && !DEV ? wishCode(ign || 'Trainer', found, cs, dragonRider, impossible) : null };
  let pb = false; const pbKey = impossible ? 'bestImpCs' : 'bestCs'; if (official && won) { const best = store.get(pbKey, null); if (!best || cs < best) { store.set(pbKey, cs); pb = true; } }
  $('endTitle').textContent = won ? (impossible ? 'IMPOSSIBLE MODE CLEARED!' : pb ? 'New personal best!' : 'All 12 wishes found!') : 'Dawn has broken';
  $('endSub').textContent = won && impossible ? `You beat Impossible mode! Save your Impossible Card and send it in a ticket on the Bakumon Discord for your special reward.` : won ? `All 12 wishes found! Post your Wish Card before ${DEADLINE} to enter.` : `You found ${found} of 12 wishes. Try again before ${DEADLINE}!`;
  $('endStats').innerHTML = `<div><b>${found}/12</b><span>wishes</span></div><div><b>${fmtCs(cs)}</b><span>time</span></div><div><b>${party.length}</b><span>friends</span></div><div><b>${stats.broken + stats.placed}</b><span>blocks</span></div>`;
  $('endCode').innerHTML = lastResult.code ? `${impossible ? 'Impossible Card' : 'Wish Card'} code: <b>${lastResult.code}</b>` : official ? 'Find all 12 wishes to earn a Wish Card code.' : 'Free play island: runs here don\u2019t earn a Wish Card code.';
  $('cardBtn').textContent = impossible && won ? 'Save Impossible Card' : 'Save Wish Card';
  if (DEV) $('endCode').innerHTML = 'Developer mode run: no Wish Card code.';
  srEnd(won);
  $('routeBtn').hidden = !route.pts.length;
  $('end').hidden = false; $('cardImg').style.display = 'none'; $('cardMsg').textContent = '';
  finaleObjs.forEach(o => scene.remove(o)); finaleObjs = [];
}
let dl = null; (async () => { try { dl = await window.claude?.use?.('downloads'); } catch (e) { dl = null; } })();
async function wishCard() {
  const r = lastResult; if (!r) return;
  // render a fresh frame of the world, then compose the card
  camera.position.set(player.pos.x + 7, player.pos.y + 4, player.pos.z + 7); camera.lookAt(player.pos.x, player.pos.y + 1.2, player.pos.z);
  composer.render(); const shot = renderer.domElement.toDataURL('image/jpeg', .9);
  const im = new Image(); im.src = shot; await im.decode();
  const c = document.createElement('canvas'); c.width = 1200; c.height = 675; const g = c.getContext('2d');
  const s = Math.max(1200 / im.width, 675 / im.height); g.drawImage(im, (1200 - im.width * s) / 2, (675 - im.height * s) / 2, im.width * s, im.height * s);
  const gr = g.createLinearGradient(0, 0, 700, 0); gr.addColorStop(0, 'rgba(12,7,28,.92)'); gr.addColorStop(1, 'rgba(12,7,28,0)'); g.fillStyle = gr; g.fillRect(0, 0, 1200, 675);
  g.strokeStyle = '#ffd978'; g.lineWidth = 6; g.strokeRect(18, 18, 1164, 639);
  if (logoImg.complete) g.drawImage(logoImg, 50, 44, 120, 120);
  if (logoImg.complete) { g.globalAlpha = .9; g.drawImage(logoImg, 1010, 470, 150, 150); g.globalAlpha = 1; }
  g.fillStyle = '#d9c9ff'; g.font = '800 26px Nunito'; g.fillText("JIRACHI'S LOST WISHES · WISH CARD", 190, 92);
  g.font = '900 62px Nunito, sans-serif'; const gg = g.createLinearGradient(0, 110, 0, 170); gg.addColorStop(0, '#fff4c8'); gg.addColorStop(1, '#e8ad3c'); g.fillStyle = gg; g.fillText((ign || 'Trainer').slice(0, 18), 190, 160);
  g.fillStyle = '#fff'; g.font = '900 92px Nunito'; g.fillText(`${r.found}/12`, 60, 300); g.font = '800 26px Nunito'; g.fillStyle = '#c3b3e6'; g.fillText('wishes found', 64, 336);
  g.fillStyle = '#fff'; g.font = '900 92px Nunito'; g.fillText(fmtCs(r.cs), 60, 450); g.font = '800 26px Nunito'; g.fillStyle = '#c3b3e6'; g.fillText(`time · ${r.friends} friends`, 64, 486);
  if (r.rider) { g.fillStyle = 'rgba(123,76,255,.85)'; g.beginPath(); g.roundRect(548, 270, 392, 54, 27); g.fill(); g.fillStyle = '#fff'; g.font = '900 26px Nunito'; g.fillText('\u2726 MIDNIGHT BLESSING \u2726', 568, 306); }
  g.font = '800 30px Nunito'; g.fillStyle = r.code ? '#ffe9a8' : '#c3b3e6'; g.fillText(r.code ? `Code ${r.code}` : r.official ? 'Practice run' : 'Free play island', 60, 560);
  g.font = '700 22px Nunito'; g.fillStyle = '#d9c9ff'; g.fillText(`Bakumon Winter Speedrun · open until ${DEADLINE} · bakumon.net`, 60, 606);
  g.font = '900 24px Nunito'; g.fillStyle = '#ffe9a8'; g.fillText('bakumon.net · discord.gg/bakumon', 60, 638);
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  const fname = `Wish Card - ${(ign || 'Trainer').replace(/[^A-Za-z0-9_ -]/g, '')}.png`;
  if (dl) { try { await dl.save({ filename: fname, data: blob }); $('cardMsg').textContent = 'Wish Card saved. Post it in Discord!'; return; } catch (e) { if (e && e.code === 'declined') { $('cardMsg').textContent = 'Save cancelled.'; return; } } }
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname; document.body.append(a); a.click(); a.remove(); } catch (e) { }
  const img = $('cardImg'); img.src = URL.createObjectURL(blob); img.alt = 'Your card: press and hold or right-click to save'; img.style.display = 'block';
  $('cardMsg').textContent = 'If it didn\u2019t download: press and hold (or right-click) the card and save the image.';
}

// the route map: drawn only when the button is pressed, after a finished run or after being caught
async function routeCard(end, msg, img) {
  const cs = end === 'caught' ? Math.round(runTime * 100) : lastResult.cs, mode = !official ? 'Free play island' : impossible ? 'Impossible mode' : 'Wish Hunt';
  const c = drawRoute(route, { base: mapBase, size: W, name: (ign || 'Trainer').slice(0, 18), title: `${mode}${DEV ? ' (developer run)' : ''} \u00b7 ${found}/12 wishes`, cs, end, logo: logoImg.complete ? logoImg : null, footer: 'bakumon.net \u00b7 discord.gg/bakumon' });
  const blob = await new Promise(res => c.toBlob(res, 'image/png')), fname = `Route Map - ${(ign || 'Trainer').replace(/[^A-Za-z0-9_ -]/g, '')}.png`;
  if (img.src) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(blob); img.alt = 'Your route map: press and hold or right-click to save'; img.style.display = 'block';
  if (dl) { try { await dl.save({ filename: fname, data: blob }); msg.textContent = 'Route map saved.'; return; } catch (e) { if (e && e.code === 'declined') { msg.textContent = 'Save cancelled.'; return; } } }
  try { const a = document.createElement('a'); a.href = img.src; a.download = fname; document.body.append(a); a.click(); a.remove(); } catch (e) { }
  msg.textContent = 'If it didn\u2019t download: press and hold (or right-click) the map below and save the image.';
}

// Impossible mode: a special completion card, red and gold
async function impossibleCard() {
  const r = lastResult; if (!r) return;
  camera.position.set(player.pos.x + 6, player.pos.y + 3.5, player.pos.z + 6); camera.lookAt(player.pos.x, player.pos.y + 1.2, player.pos.z);
  composer.render(); const shot = renderer.domElement.toDataURL('image/jpeg', .9);
  const im = new Image(); im.src = shot; await im.decode();
  const c = document.createElement('canvas'); c.width = 1200; c.height = 675; const g = c.getContext('2d');
  const s = Math.max(1200 / im.width, 675 / im.height); g.drawImage(im, (1200 - im.width * s) / 2, (675 - im.height * s) / 2, im.width * s, im.height * s);
  g.globalCompositeOperation = 'multiply'; g.fillStyle = '#c23040'; g.fillRect(0, 0, 1200, 675); g.globalCompositeOperation = 'source-over';
  const gr = g.createLinearGradient(0, 0, 760, 0); gr.addColorStop(0, 'rgba(14,2,6,.95)'); gr.addColorStop(1, 'rgba(14,2,6,.1)'); g.fillStyle = gr; g.fillRect(0, 0, 1200, 675);
  const vg = g.createRadialGradient(600, 338, 200, 600, 338, 760); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(60,0,10,.7)'); g.fillStyle = vg; g.fillRect(0, 0, 1200, 675);
  g.strokeStyle = '#ff3b4f'; g.lineWidth = 10; g.strokeRect(14, 14, 1172, 647); g.strokeStyle = '#ffd978'; g.lineWidth = 3; g.strokeRect(30, 30, 1140, 615);
  if (logoImg.complete) g.drawImage(logoImg, 56, 52, 104, 104);
  g.fillStyle = '#ffb3b3'; g.font = '800 24px Nunito'; g.fillText("JIRACHI'S LOST WISHES \u00b7 COMPLETION CARD", 176, 92);
  g.font = '900 54px Nunito, sans-serif'; const ng = g.createLinearGradient(0, 105, 0, 160); ng.addColorStop(0, '#fff4c8'); ng.addColorStop(1, '#e8ad3c'); g.fillStyle = ng; g.fillText((ign || 'Trainer').slice(0, 18), 176, 150);
  g.save(); g.shadowColor = 'rgba(255,40,60,.9)'; g.shadowBlur = 28; g.font = '900 118px Nunito, sans-serif';
  const tg = g.createLinearGradient(0, 210, 0, 320); tg.addColorStop(0, '#ffffff'); tg.addColorStop(.5, '#ff6b7a'); tg.addColorStop(1, '#b0102a'); g.fillStyle = tg; g.fillText('IMPOSSIBLE', 56, 300); g.restore();
  g.fillStyle = '#ffd978'; g.font = '900 46px Nunito'; g.fillText('MODE CLEARED \u00b7 12/12 WISHES', 62, 358);
  g.fillStyle = '#fff'; g.font = '900 84px Nunito'; g.fillText(fmtCs(r.cs), 60, 462); g.font = '800 24px Nunito'; g.fillStyle = '#ffb3b3'; g.fillText('final time', 64, 494);
  if (r.rider) { g.fillStyle = 'rgba(123,76,255,.85)'; g.beginPath(); g.roundRect(420, 420, 392, 54, 27); g.fill(); g.fillStyle = '#fff'; g.font = '900 26px Nunito'; g.fillText('\u2726 MIDNIGHT BLESSING \u2726', 440, 456); }
  g.fillStyle = '#ffe9a8'; g.font = '900 32px Nunito'; g.fillText(`Code ${r.code}`, 60, 556);
  g.font = '700 22px Nunito'; g.fillStyle = '#ffd0d0'; g.fillText('Send this card in a ticket on the Bakumon Discord to claim your special reward.', 60, 598);
  g.font = '900 22px Nunito'; g.fillStyle = '#ffe9a8'; g.fillText('bakumon.net \u00b7 discord.gg/bakumon', 60, 630);
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  const fname = `Impossible Card - ${(ign || 'Trainer').replace(/[^A-Za-z0-9_ -]/g, '')}.png`;
  if (dl) { try { await dl.save({ filename: fname, data: blob }); $('cardMsg').textContent = 'Impossible Card saved. Send it in a ticket!'; return; } catch (e) { if (e && e.code === 'declined') { $('cardMsg').textContent = 'Save cancelled.'; return; } } }
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname; document.body.append(a); a.click(); a.remove(); } catch (e) { }
  const img = $('cardImg'); img.src = URL.createObjectURL(blob); img.alt = 'Your card: press and hold or right-click to save'; img.style.display = 'block';
  $('cardMsg').textContent = 'If it didn\u2019t download: press and hold (or right-click) the card and save the image.';
}

// ---------------------------------------------------------------- Bakumon info
let infoReturn = null;
function openInfo(tab = 'join') {
  if (state === 'play') { infoReturn = 'play'; state = 'reading'; } else infoReturn = null;
  $('info').hidden = false; setTab(tab); sound.ui();
}
function closeInfo() { const fromIntro = !$('intro').hidden; $('info').hidden = true; $('posterView').hidden = true; $('intro').hidden = true; if (infoReturn === 'play') { state = 'play'; last = performance.now(); lockMouse(); if (fromIntro && runTime === 0 && settings.countdown) startCountdown(); } infoReturn = null; }
$('hazeNames').innerHTML = HAZE.map(h => `<span>${h.name}</span>`).join('') + '<span>cerealACE</span>';
function setTab(tab) { document.querySelectorAll('#info [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab)); document.querySelectorAll('#info .pane').forEach(p => p.hidden = p.id !== 'pane-' + tab); }
document.querySelectorAll('#info [data-tab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
$('creditsLink').addEventListener('click', e => { e.preventDefault(); openInfo('credits'); });
$('infoClose').addEventListener('click', closeInfo); $('posterClose').addEventListener('click', closeInfo);
['joinBtn', 'joinBtn2', 'joinBtn3'].forEach(id => $(id) && $(id).addEventListener('click', () => openInfo('join')));
let factTimer = 0;
function showFact(i) {
  const el = $('fact'); el.querySelector('p').textContent = BAKU_FACTS[i % BAKU_FACTS.length];
  el.hidden = false; el.classList.remove('out'); clearTimeout(factTimer);
  factTimer = setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.hidden = true; }, 450); }, 6500);
}

// ---------------------------------------------------------------- UI flow
function startGame(s) {
  sound.init(); sound.setMuted(sound.muted);
  ign = $('ign').value.trim().slice(0, 16); store.set('ign', ign);
  newWorld(s); // every run starts on a fresh copy of the island: all 12 wishes back, every dug block restored
  resetRun(); makePortraits(); updatePartyHUD(); srStart();
  state = 'play'; openIntro(); $('title').hidden = true; $('end').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch; $('speedo').hidden = !settings.speedo;
  $('impTag').hidden = !impossible; document.body.classList.toggle('imp', impossible);
  toast(impossible ? 'IMPOSSIBLE MODE. Every hunter wakes at your first wish. Good luck.' : official ? 'Wish Hunt! Find all 12 wishes as fast as you can.' : 'Free play: explore a brand-new island.', 3600);
  if (!impossible) setTimeout(() => state === 'play' && toast(`Tonight\u2019s hunter: ${CHASERS[hunter].title}. It wakes when you find your first wish, so explore! ${isTouch ? 'Tap \u2600' : 'Press R'} for a burst of wish light.`, 5200), 3800);
  setTimeout(() => state === 'play' && toast(isTouch ? 'Tip: follow the golden beams. Push the stick all the way to run.' : 'Tip: follow the golden beams. Hold Shift to run.', 3600), 8000);
}
function pause() { if (partyOpen) { partyOpen = false; partyUnlock = false; $('partyPanel').hidden = true; } state = 'paused'; $('paused').hidden = false; $('statsLive').innerHTML = liveStats(); }
function resume() { state = 'play'; $('paused').hidden = true; $('made').hidden = true; $('staff').hidden = true; last = performance.now(); lockMouse(); }
function liveStats() {
  const info = renderer.info;
  return `<li><b>${(W * W * H).toLocaleString()}</b> voxels generated from seed ${seed}</li>
    <li><b>${chunks.reduce((s, c) => s + c.geometry.index.count / 3, 0).toLocaleString()}</b> triangles in ${chunks.length} chunk meshes</li>
    <li><b>${info.render.calls}</b> draw calls · <b>${fps}</b> fps</li>
    <li><b>${creatures.length}</b> creatures with their own AI · dragon of <b>${dragon.n}</b> segments</li>
    <li><b>${world.stars.length}</b> wish stars lighting the world</li>`;
}
let setupMode = 'hunt';
function openSetup(mode) { setupMode = mode; sound.init(); $('setup').hidden = false; $('title').hidden = true; $('setupMode').textContent = mode === 'hunt' ? 'Wish Hunt: your time counts' : mode === 'impossible' ? 'Impossible mode: beat it for a special card' : 'Free play: a brand-new island'; renderSkinCards(); setTimeout(() => { if (!$('ign').value) $('ign').focus(); }, 50); }
function renderSkinCards() {
  $('skins').innerHTML = SKIN_CHOICES.map((c, k) => `<button class="skin${k === skinChoice ? ' on' : ''}" data-k="${k}" aria-pressed="${k === skinChoice}"><img src="${skinPortraits[k] || ''}" alt=""><span>${c.name}</span></button>`).join('');
  $('skins').querySelectorAll('.skin').forEach(b => b.addEventListener('click', () => { skinChoice = +b.dataset.k; store.set('skin', skinChoice); sound.ui(); renderSkinCards(); }));
}
$('playBtn').addEventListener('click', () => openSetup('hunt'));
$('freeBtn').addEventListener('click', () => openSetup('free'));
$('impBtn').addEventListener('click', () => openSetup('impossible'));
$('setupBack').addEventListener('click', () => { $('setup').hidden = true; $('title').hidden = false; });
$('setupGo').addEventListener('click', () => {
  const name = $('ign').value.trim();
  if (!name) { $('ign').classList.remove('shake'); void $('ign').offsetWidth; $('ign').classList.add('shake'); $('ignMsg').textContent = 'Type your name first (use your Bakumon IGN for the Wish Card).'; $('ign').focus(); return; }
  $('ignMsg').textContent = ''; $('setup').hidden = true;
  impossible = setupMode === 'impossible';
  startGame(setupMode === 'free' || SEASON_OVER ? 1000 + Math.floor(Math.random() * 900000) : OFFICIAL_SEED);
});
$('ign').addEventListener('keydown', e => { if (e.key === 'Enter') $('setupGo').click(); });
$('ign').addEventListener('input', () => { $('ignMsg').textContent = ''; });
// skin portraits rendered from the real 3D skin models
let skinPortraits = [];
async function makeSkinPortraits() {
  const rt = new THREE.WebGLRenderTarget(120, 160), sc = new THREE.Scene(), cm = new THREE.PerspectiveCamera(28, 120 / 160, .1, 50);
  sc.add(new THREE.HemisphereLight(0xffffff, 0x665588, 2.4)); const dl2 = new THREE.DirectionalLight(0xffffff, 1.6); dl2.position.set(2, 3, 4); sc.add(dl2);
  const buf = new Uint8Array(120 * 160 * 4), c2 = document.createElement('canvas'); c2.width = 120; c2.height = 160; const g2 = c2.getContext('2d');
  for (const [k, ch] of SKIN_CHOICES.entries()) {
    const sd = SKINDEF[ch.id], tex = await loadSkinP(sd.file);
    const m = new SkinChar(sc, tex, sd.slim); m.root.rotation.y = .45; m.armR.rotation.x = -.35; m.armL.rotation.x = .25; m.legR.rotation.x = .25; m.legL.rotation.x = -.25; m.head.rotation.y = -.25;
    cm.position.set(1.3, 1.25, 3.4); cm.lookAt(0, .92, 0);
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cm);
    renderer.readRenderTargetPixels(rt, 0, 0, 120, 160, buf);
    const id = g2.createImageData(120, 160);
    for (let y = 0; y < 160; y++) for (let x = 0; x < 120; x++) { const s = ((159 - y) * 120 + x) * 4, d = (y * 120 + x) * 4; for (let q = 0; q < 4; q++) id.data[d + q] = buf[s + q]; }
    g2.clearRect(0, 0, 120, 160); g2.putImageData(id, 0, 0); skinPortraits[k] = c2.toDataURL();
    sc.remove(m.root);
  }
  renderer.setRenderTarget(null);
}
$('resumeBtn').addEventListener('click', resume);
$('pauseBtn').addEventListener('click', () => state === 'play' ? pause() : state === 'paused' && resume());
$('madeBtn').addEventListener('click', () => { $('made').hidden = false; $('statsLive').innerHTML = liveStats(); });
$('madeClose').addEventListener('click', () => { $('made').hidden = true; });
$('quitBtn').addEventListener('click', () => { $('paused').hidden = true; endRun(false); });
$('qualityBtn').addEventListener('click', () => { quality = quality === 'high' ? 'medium' : quality === 'medium' ? 'low' : 'high'; setQuality(quality); });
const setMuteBtn = () => { $('muteBtn').textContent = sound.muted ? '🔇' : '🔊'; };
$('muteBtn').addEventListener('click', () => { sound.init(); sound.setMuted(!sound.muted); store.set('muted', sound.muted); setMuteBtn(); });
$('againBtn').addEventListener('click', () => startGame(seed));
$('menuBtn').addEventListener('click', () => { clearHunters(); $('end').hidden = true; $('title').hidden = false; $('hud').hidden = true; $('touch').hidden = true; state = 'title'; if (trainer) trainer.setVisible(false); });
$('cardBtn').addEventListener('click', () => lastResult && lastResult.imp && lastResult.code ? impossibleCard() : wishCard());
$('routeBtn').addEventListener('click', () => routeCard(lastResult.won ? 'won' : 'dawn', $('cardMsg'), $('cardImg')));
$('overRouteBtn').addEventListener('click', () => routeCard('caught', $('overMsg'), $('overImg')));
$('tryBtn').addEventListener('click', () => { $('over').hidden = true; startGame(seed); });
$('overMenuBtn').addEventListener('click', () => { $('over').hidden = true; $('title').hidden = false; $('hud').hidden = true; state = 'title'; clearHunters(); trainer.setVisible(false); });
$('staffLink').addEventListener('click', e => { e.preventDefault(); $('staff').hidden = false; });
$('staffClose').addEventListener('click', () => { $('staff').hidden = true; });
$('staffCheck').addEventListener('click', () => {
  const n = $('sName').value, st = +$('sStars').value || 12, tm = $('sTime').value.trim(), code = $('sCode').value.trim().toUpperCase();
  const m = tm.match(/^(\d+):(\d{1,2})\.(\d{2})$/); const cs = m ? (+m[1] * 60 + +m[2]) * 100 + +m[3] : NaN;
  const ok = !isNaN(cs) && wishCode(n, st, cs, $('sDragon').checked, $('sImp').checked) === code;
  $('sResult').textContent = ok ? ($('sImp').checked ? '✓ Valid Impossible Card: Impossible mode cleared' : '✓ Valid Wish Card') : '✗ Doesn\u2019t match. Check the IGN (as typed in the game), the full time with hundredths (e.g. 7:42.18), the code, and both boxes.';
  $('sResult').className = ok ? 'ok' : 'bad';
});
$('ign').value = ign;
addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') pause(); });
setMuteBtn();

// ---------------------------------------------------------------- main loop
let last = performance.now(), fps = 60, fpsAcc = 0, fpsN = 0, slowFrames = 0, scheduled = [];
const tmpV = new THREE.Vector3();
function dust(x, y, z, n) { for (let i = 0; i < n; i++) partsN.emit(x + (Math.random() - .5) * .8, y + .1, z + (Math.random() - .5) * .8, { vx: (Math.random() - .5) * 2.5, vy: Math.random() * 1.2, vz: (Math.random() - .5) * 2.5, life: .7, size: .35, kind: 0, color: [.85, .88, 1], drag: .93 }); }

function update(dt) {
  time += dt;
  const p = player.pos, v = player.vel;
  cooldown = Math.max(0, cooldown - dt);
  updateLight(dt);
  if (riding > 0) {
    riding -= dt; const sg = dragon.segs[4].position;
    p.set(sg.x, sg.y + .9, sg.z); v.set(0, 0, 0); player.ground = false;
    if (riding <= 0) { riding = 0; v.y = 2; $('boost').hidden = false; toast('Hold jump to glide down. You keep the Midnight Blessing: +30% speed!', 4200); }
  }
  // input → desired velocity (camera-relative)
  let ix = moveIn.x, iy = moveIn.y;
  if (keys.KeyW || keys.ArrowUp) iy = 1; if (keys.KeyS || keys.ArrowDown) iy = -1; if (keys.KeyA || keys.ArrowLeft) ix = -1; if (keys.KeyD || keys.ArrowRight) ix = 1;
  const il = Math.hypot(ix, iy); if (il > 1) { ix /= il; iy /= il; }
  if (lightCharge > 0) { ix = 0; iy = 0; }
  const running = keys.ShiftLeft || keys.ShiftRight || sprint;
  const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
  const spd = (player.glide ? 8.5 : running ? 7.6 : 4.7) * (dragonRider ? 1.3 : 1) * (frostT > 0 ? .6 : 1);
  const wx = (fx * iy + rx * ix) * spd, wz = (fz * iy + rz * ix) * spd;
  const hooked = updateGrapple(dt, wx, wz);
  if (hooked) { /* the rope drives the velocity */ }
  else if (fling && !player.ground) {
    // after letting go: keep the momentum, steer a little, never speed up beyond what you carried
    const h0 = Math.hypot(v.x, v.z), il2 = Math.hypot(wx, wz);
    if (il2 > .1) { v.x += wx / il2 * 7 * dt; v.z += wz / il2 * 7 * dt; }
    const h1 = Math.hypot(v.x, v.z), cap = Math.max(h0, spd) * (1 - .25 * dt); if (h1 > cap) { v.x *= cap / h1; v.z *= cap / h1; }
  } else {
    const acc = player.ground ? (slideT > 0 ? 3.5 : 14) : player.glide ? 3 : 4;
    v.x += (wx - v.x) * Math.min(1, acc * dt); v.z += (wz - v.z) * Math.min(1, acc * dt);
  }
  if (!hooked && Math.hypot(wx, wz) > .3) { const ty = Math.atan2(v.x, v.z); let d = ty - player.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); player.yaw += d * Math.min(1, dt * 12); }
  const moving = Math.hypot(v.x, v.z);
  player.still = moving < .4 && player.ground ? player.still + dt : 0;
  // jump / glide
  const puffs = Math.min(3, party.filter(c => c.kind === 'puffling').length);
  if (jumpPressed && grap && grap.phase === 'hook') { releaseGrapple('jump'); jumpPressed = false; }
  if (jumpPressed && player.ground) { v.y = 8.4 * (1 + puffs * .1); player.ground = false; sound.jump(); dust(p.x, p.y, p.z, 6); }
  jumpPressed = false;
  player.glide = !player.ground && jumpHeld && v.y < 0 && !(grap && grap.phase === 'hook');
  if (player.glide) { v.y = Math.max(v.y, -2.4); if (Math.random() < .5) parts.emit(p.x + (Math.random() - .5) * .6, p.y + 1.2, p.z + (Math.random() - .5) * .6, { vy: -.4, life: .9, size: .3, kind: 1, color: [.75, .6, 1] }); }
  if (devFly) v.y = keys['Space'] ? 10 : keys['KeyC'] ? -10 : 0; else
  v.y -= (grap && grap.phase === 'hook' ? 13 : 24) * dt; v.y = Math.max(v.y, -40); // lighter gravity on the rope = floatier swings
  if (!riding) movePlayer(dt);
  player.stepOff *= Math.pow(.0005, dt);
  // footsteps
  if (player.ground && moving > 1) { player.lastStep += dt * moving; if (player.lastStep > 2.2) { player.lastStep = 0; const b = world.get(Math.floor(p.x), Math.floor(p.y - .5), Math.floor(p.z)); sound.step_(b === B.SNOW || b === B.GRASS ? 'snow' : 'hard'); if (running) dust(p.x, p.y, p.z, 2); } }
  // explored grid (reveals found-able stars on the map)
  const ex = Math.floor(p.x), ez = Math.floor(p.z);
  for (let dz = -24; dz <= 24; dz += 4) for (let dx = -24; dx <= 24; dx += 4) { const x = ex + dx, z = ez + dz; if (x >= 0 && z >= 0 && x < W && z < W && dx * dx + dz * dz < 600) explored[z * W + x] = 1; }
  for (const o of starObjs) { const s = o.userData.s; if (!s.found && Math.hypot(s.x - p.x, s.z - p.z) < 24) explored[Math.floor(s.z) * W + Math.floor(s.x)] = 1; }
  // creatures
  const G = { player: p, playerSpeed: moving, stillTime: player.still, playerYaw: player.yaw, partySize: party.length };
  for (const c of creatures) { if (!c.party && c.pos.distanceToSquared(p) > 90 * 90) continue; c.update(dt, time, G); }
  // creature perks
  const moth = party.find(c => c.kind === 'glowmoth');
  mothLight.k += ((moth ? 4.5 : 0) - mothLight.k) * Math.min(1, dt * 2);
  mothLight.pos.set(p.x, p.y + 3, p.z);
  if (party.some(c => c.kind === 'frostfox')) {
    sniffT -= dt;
    if (sniffT < 0) {
      sniffT = 8; const s = nearestStar(p);
      if (s) {
        const dx = s.x - p.x, dz = s.z - p.z, d = Math.hypot(dx, dz), n = Math.min(20, Math.floor(d / 1.2));
        for (let i = 1; i <= n; i++) scheduled.push({ t: i * .07, fn: () => { const x = p.x + dx / d * i * 1.2, z = p.z + dz / d * i * 1.2, y = world.groundBelow(x, Math.max(p.y, world.topAt(x, z)) + 2, z) + .25; parts.emit(x, y, z, { vy: .3, life: 2.4, size: .45, kind: 1, color: [.55, .95, 1] }); } });
        if (!firstPerk.sniff) { firstPerk.sniff = 1; toast('Your Frostfox caught a scent. Follow the sparkles!'); }
        party.filter(c => c.kind === 'frostfox').forEach(c => sound.chirp('frostfox'));
      }
    }
  }
  scheduled = scheduled.filter(e => { e.t -= dt; if (e.t <= 0) { e.fn(); return false; } return true; });
  // stars
  for (const o of starObjs) {
    const s = o.userData.s, u = o.userData;
    if (u.collectT !== undefined) {
      u.collectT += dt; const k = Math.min(1, u.collectT / .6);
      o.position.lerp(tmpV.set(p.x, p.y + 1.2, p.z), k * .35); o.scale.setScalar(1 + Math.sin(k * Math.PI) * .8 - k);
      u.beam.material.uniforms.uA.value = 1 - k;
      if (k >= 1) { o.visible = false; delete u.collectT; }
      continue;
    }
    if (s.found) continue;
    u.star.rotation.y = time * 1.6 + s.id; o.position.y = s.y + Math.sin(time * 2 + s.id) * .15;
    u.beam.material.uniforms.uTime.value = time;
    const d = Math.hypot(s.x - p.x, s.y - (p.y + .9), s.z - p.z);
    u.sp.material.opacity = .65 + .25 * Math.sin(time * 3 + s.id);
    if (d < 1.5 && state === 'play') collectStar(o);
  }
  // dragon: first close pass triggers a roar
  dragon.update(dt); checkSecret(dt);
  for (const n of npcs) if (n.pos.distanceToSquared(p) < 48 * 48) n.update(dt, time, p);
  if (state !== 'play' && locked()) document.exitPointerLock();
  if (state === 'play' && !window.__g?.freeze) updateHunters(dt); else if (window.__g?.freeze) chasers.forEach(c => { c.yaw = Math.atan2(camera.position.x - c.pos.x, camera.position.z - c.pos.z); c.animate(dt, 3); c.t += dt; });
  if (dragonRider && Math.hypot(v.x, v.z) > 3 && Math.random() < .4) parts.emit(p.x + (Math.random() - .5) * .5, p.y + .3, p.z + (Math.random() - .5) * .5, { vy: .3, life: .7, size: .3, kind: 1, color: [.75, .5, 1] });
  if (!dragonMet && dragon.headPos.distanceTo(p) < 30) { dragonMet = true; sound.roar(); cam.shake = .35; toast('The Bakumon dragon guards the mountain\u2026 it seems friendly.', 3400); }
  // timer
  runTime += dt; nightLeft -= dt; srTick(dt);
  if (nightLeft <= 0 && state === 'play') endRun(false);
  updateTarget();
}

function updateCamera(dt) {
  const p = player.pos;
  const pivot = tmpV.set(p.x, p.y + 1.55 + player.stepOff, p.z);
  // Looking up: the camera only orbits down to just below head height (so it never digs into the ground or gets
  // squeezed against it); past that the view itself tilts up, so you can look almost straight up anywhere.
  const orbit = Math.max(cam.pitch, -.28), tilt = Math.max(0, -.28 - cam.pitch);
  const cp = Math.cos(orbit), dir = new THREE.Vector3(Math.sin(cam.yaw) * cp, Math.sin(orbit), Math.cos(cam.yaw) * cp);
  const right = new THREE.Vector3(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  const origin = pivot.clone().addScaledVector(right, .45 * Math.max(0, Math.min(1, (1.2 - cam.pitch) / .45)));
  // spring arm: snap in on hits, ease back out
  const armLen = cam.dist * (1 - tilt * .22);
  const hit = world.raycast(origin, dir, armLen + .4);
  const want = hit ? Math.max(.8, hit.t - .35) : armLen;
  cam.cur += (want - cam.cur) * Math.min(1, dt * (want < cam.cur ? 30 : 2.5));
  camera.position.copy(origin).addScaledVector(dir, cam.cur);
  cam.shake = Math.max(0, cam.shake - dt);
  if (cam.shake > 0 && !reduceMotion && settings.shake) camera.position.add(new THREE.Vector3((Math.random() - .5), (Math.random() - .5), (Math.random() - .5)).multiplyScalar(cam.shake * 1.2));
  if (tilt > 0) { const f = origin.clone().sub(camera.position).normalize().applyAxisAngle(right, tilt); camera.lookAt(camera.position.clone().add(f)); }
  else camera.lookAt(origin.x, origin.y, origin.z);
  if (trainer) trainer.root.visible = cam.cur > .95 || state !== 'play'; // don't show the inside of your own head when the camera is squeezed in
  { const sp = player.vel.length(); camera.fov += ((player.glide ? settings.fov + 10 : sp > 6.5 ? settings.fov + 5 : settings.fov) + Math.max(0, Math.min(14, (sp - 9) * .9)) - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix(); }
}
function titleCamera(t) {
  const c = W / 2, a = t * .06;
  const pk = world.peak;
  camera.position.set(c + Math.sin(a) * 70, 40 + Math.sin(t * .1) * 4, c + Math.cos(a) * 70);
  camera.lookAt(pk.x * .6 + c * .4, SEA + 16, pk.z * .6 + c * .4);
}

// Small things far away aren't drawn: each one is many separate parts, and at that distance they are a few pixels in the fog.
// Hunters, wishes, the dragon, birds, party friends and the floating logo are never hidden.
const DRAW = { creature: 40, sparkit: 70, npc: 40, small: 45, banner: 75 };
function hideFar() {
  const c = camera.position, wide = state === 'title' ? 2.2 : 1;
  const near = (p, far) => (p.x - c.x) ** 2 + (p.y - c.y) ** 2 + (p.z - c.z) ** 2 < (far * wide) ** 2;
  for (const k of creatures) k.group.visible = k.party || near(k.pos, k.kind === 'sparkit' ? DRAW.sparkit : DRAW.creature);
  for (const n of npcs) n.char.root.visible = near(n.pos, DRAW.npc);
  for (const list of [signs, posterObjs]) for (const o of list) o.visible = near(o.position, DRAW.small);
  for (const o of dressing) if (o !== emblem) o.visible = near(o.position, DRAW.banner); // banners and boards help players find their way
  if (extras) for (const o of extras.small) o.visible = near(o.position, o.userData.flag ? DRAW.banner : DRAW.small);
}

// block light on everyone nearby, contact shadows, footprints and frosty breath
let stepAcc = 0, stepSide = 1, breathT = 2;
function updateLook(dt) {
  if (window.__studio || !world) return;
  hideFar(); shareLight();
  const c = state === 'title' ? camera.position : player.pos; marks.begin();
  const see = (o, group, pos, size, far) => { if (!group.visible || pos.distanceToSquared(c) > far * far) return; lightAt(o.lit || (o.lit = makeLit(group)), world, pos, dt); if (size) marks.blob(world, pos, size); };
  if (trainer && state !== 'title') see(trainer, trainer.root, player.pos, 1.1, 99);
  for (const h of chasers) see(h, h.group, h.pos, h.type === 'wraith' ? 1.3 : 2, 60);
  for (const n of npcs) see(n, n.char.root, n.pos, 1.1, 40);
  for (const k of creatures) see(k, k.group, k.pos, k.kind === 'puffling' || k.kind === 'frostfox' ? .9 : .5, 32);
  if (state === 'play') {
    const v = Math.hypot(player.vel.x, player.vel.z);
    if (player.ground && v > 1) { stepAcc += dt * v; if (stepAcc > .85) { stepAcc = 0; stepSide = -stepSide; marks.print(world, player.pos, player.yaw, stepSide); } }
    breathT -= dt; if (breathT < 0 && !reduceMotion) { breathT = v > 6 ? 1.1 : 2.8; const s = Math.sin(player.yaw), k = Math.cos(player.yaw); for (let i = 0; i < 3; i++) partsN.emit(player.pos.x + s * .36, player.pos.y + 1.5, player.pos.z + k * .36, { vx: s * .5 + player.vel.x * .8, vy: .22 + i * .06, vz: k * .5 + player.vel.z * .8, life: .9, size: .16 + i * .05, kind: 0, color: [.36, .4, .52] }); }
  }
  marks.end(dt);
}

function updateWorldFX(dt) {
  sky.position.copy(camera.position);
  const dawn = state === 'title' ? 0 : Math.max(0, 1 - nightLeft / 90);
  sky.material.uniforms.uTime.value = time; sky.material.uniforms.uDawn.value = dawn;
  snow.material.uniforms.uTime.value = time; snow.material.uniforms.uCam.value.copy(camera.position);
  if (scene.fog) horizonColor(scene.fog.color, dawn); horizonColor(fx.uHorizon.value, dawn); fx.uTime.value = time;
  updateLook(dt);
  if (!window.__studio) hemi.intensity = 1.15 + dawn * 1.4; if (!window.__studio) hemi.color.setRGB(.5 + dawn * .5, .56 + dawn * .3, 1);
  moon.color.setRGB(.7 + dawn * .3, .76 + dawn * .1, 1 - dawn * .3); if (!window.__studio) moon.intensity = 2 + dawn;
  // shadow camera follows the player (snapped to texels to avoid shimmer)
  const focus = state === 'play' || state === 'paused' ? player.pos : new THREE.Vector3(W / 2, SEA, W / 2);
  const step = 84 / moon.shadow.mapSize.x;
  const fxp = Math.round(focus.x / step) * step, fzp = Math.round(focus.z / step) * step;
  moon.target.position.set(fxp, focus.y, fzp); moon.position.set(fxp, focus.y, fzp).addScaledVector(MOON_DIR, 100);
  parts.update(dt); partsN.update(dt); debris.update(dt);
  sound.chase(state === 'play' ? chaseI : 0, dt);
  if (state !== 'title') sound.wind(Math.min(1, (player.pos.y - SEA) / 40 + (player.glide ? .5 : 0)));
  sound.tick(found / 12);
  // stream remesh queue: one chunk per frame
  if (world.dirty.size) flushDirty();
  if (remeshQueue.length) { const id = remeshQueue.shift(); buildChunk(id % NCH, Math.floor(id / NCH)); }
}

function updateHUD() {
  if (state !== 'play') return;
  const p = player.pos, s = nearestStar(p);
  if (s) {
    const ang = Math.atan2(s.x - p.x, s.z - p.z), rel = ang - (cam.yaw + Math.PI);
    $('arrow').style.transform = `rotate(${-rel}rad)`;
    const d = Math.round(Math.hypot(s.x - p.x, s.z - p.z)), dy = s.y - p.y;
    $('hint').textContent = s.hint; $('dist').textContent = `${d} m${dy < -4 ? ' · below you' : dy > 6 ? ' · above you' : ''}`;
  }
  $('dawn').textContent = 'Dawn in ' + fmtTime(nightLeft); $('dawn').classList.toggle('warn', nightLeft < 90);
  $('runTime').textContent = fmtTime(runTime);
  drawMinimap();
  if (!$('debug').hidden) $('debug').textContent = `fps ${fps}  calls ${renderer.info.render.calls}  tris ${renderer.info.render.triangles}\npos ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}  seed ${seed}\nparticles ${parts.n + partsN.n}  debris ${debris.items.length}  quality ${quality}`;
}

let hudT = 0, camOverride = null;
// ---------------------------------------------------------------- speedrun: splits, personal bests, gold splits, ghost, countdown, restart
// Splits, PBs and the ghost are kept per mode and per island (seed), so a new season's map starts fresh.
let countdownEnd = 0, runSplits = [], ghostRec = [], ghostAcc = 0, ghostChar = null, ghostData = null, pbRun = null, golds = null, countdownT = 0, deltaT = 0, runId = null, attempt = 0, apiMsg = '';
const fixedIsland = () => seed === OFFICIAL_SEED && !SEASON_OVER;
const runKey = () => (impossible ? 'imp' : 'hunt') + '-' + seed;
const short = cs => cs < 6000 ? (cs / 100).toFixed(2) : fmtCs(cs), sgn = cs => (cs < 0 ? '\u2212' : '+') + short(Math.abs(cs));
const route = new Route();
function srReset() {
  route.clear();
  runSplits = []; ghostRec = []; ghostAcc = 0; $('delta').textContent = ''; $('delta').className = ''; $('splitPop').hidden = true; hideGrapHint();
  pbRun = fixedIsland() ? store.get('pb:' + runKey(), null) : null; golds = fixedIsland() ? store.get('gold:' + runKey(), null) : null;
  if (ghostChar) { scene.remove(ghostChar.root); ghostChar = null; }
  ghostData = settings.ghost && pbRun && pbRun.ghost && pbRun.ghost.length > 10 ? pbRun.ghost : null;
  if (ghostData && trainer) {
    ghostChar = new SkinChar(scene, trainer.skin, SKINDEF[SKIN_CHOICES[skinChoice].id].slim);
    ghostChar.root.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = .32; o.material.depthWrite = false; if (o.material.color) o.material.color.multiplyScalar(.75).add(new THREE.Color(.2, .25, .5)); o.castShadow = false; } });
  }
}
function srStart() {
  if (fixedIsland()) { attempt = store.get('attempts:' + runKey(), 0) + 1; store.set('attempts:' + runKey(), attempt); setTimeout(() => state === 'play' && toast(`Attempt #${attempt}${pbRun ? ' \u00b7 best ' + fmtCs(pbRun.cs) : ''}${ghostData ? ' \u00b7 race your ghost!' : ''}`, 3000), 600); }
  runId = null; apiMsg = '';
  if (API.apiOn() && fixedIsland() && !DEV) API.startRun({ ign: ign || 'Trainer', mode: impossible ? 'impossible' : 'hunt', seed, version: 2 }).then(r => { runId = r && r.runId; }).catch(e => { apiMsg = 'Offline: this run won\u2019t be saved online (' + e.message + ').'; });
}
function srSplit(n) {
  const cs = Math.round(runTime * 100); runSplits.push(cs);
  if (runId) API.sendSplit({ runId, wish: n, cs });
  if (!fixedIsland() || !settings.splits) return;
  const pb = pbRun && pbRun.splits && pbRun.splits[n - 1], seg = cs - (runSplits[n - 2] || 0), gold = !golds || golds[n - 1] == null || seg < golds[n - 1];
  const d = pb != null ? cs - pb : null, cls = gold && golds ? 'gold' : d == null ? '' : d <= 0 ? 'ahead' : 'behind';
  const el = $('splitPop'); el.innerHTML = `Wish ${n} \u00b7 ${fmtCs(cs)}<span class="d ${cls}">${d == null ? (gold && golds ? 'best segment!' : 'first split') : sgn(d) + (gold && golds ? ' \u00b7 best segment!' : '')}</span>`;
  el.hidden = false; el.style.opacity = 1; deltaT = 3;
  if (d != null) { $('delta').textContent = 'PB ' + sgn(d); $('delta').className = cls; }
}
function srTick(dt) {
  if (deltaT > 0) { deltaT -= dt; if (deltaT <= .4) $('splitPop').style.opacity = Math.max(0, deltaT / .4); if (deltaT <= 0) $('splitPop').hidden = true; }
  route.tick(dt, player.pos.x, player.pos.z, riding > 0);
  if (fixedIsland()) { ghostAcc += dt; while (ghostAcc >= .1) { ghostAcc -= .1; const p = player.pos; ghostRec.push([+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +player.yaw.toFixed(2)]); } }
  if (ghostChar && ghostData) {
    const f = runTime * 10, i = Math.floor(f), a = ghostData[i], b = ghostData[i + 1];
    if (!a || !b) ghostChar.root.visible = false;
    else { const k = f - i, pos = new THREE.Vector3(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k), sp = Math.hypot(b[0] - a[0], b[2] - a[2]) * 10;
      ghostChar.root.visible = true; ghostChar.update(dt, { pos, yaw: b[3], speed: sp, ground: Math.abs(b[1] - a[1]) < .05, vy: (b[1] - a[1]) * 10, glide: false, lookYaw: b[3], t: time }); }
  }
  updateGrapHint(dt);
  if (settings.speedo) $('speedo').textContent = Math.hypot(player.vel.x, player.vel.z).toFixed(1) + ' b/s';
}
function srEnd(won) {
  if (ghostChar) ghostChar.root.visible = false;
  let html = '';
  if (fixedIsland() && runSplits.length) {
    const pb = pbRun, newGold = (golds || []).slice();
    const rows = runSplits.map((cs, i) => {
      const seg = cs - (runSplits[i - 1] || 0), g = golds && golds[i] != null ? golds[i] : null, isGold = g == null || seg < g;
      if (isGold) newGold[i] = seg;
      const d = pb && pb.splits && pb.splits[i] != null ? cs - pb.splits[i] : null;
      return `<tr><td>Wish ${i + 1}</td><td>${fmtCs(cs)}</td><td class="${isGold && g != null ? 'gold' : d == null ? '' : d <= 0 ? 'ahead' : 'behind'}">${d == null ? '\u2013' : sgn(d)}</td><td>${fmtCs(seg)}</td></tr>`;
    }).join('');
    store.set('gold:' + runKey(), newGold);
    const sob = newGold.length === 12 && newGold.every(v => v != null) ? newGold.reduce((a, b) => a + b, 0) : null;
    const cs = Math.round(runTime * 100), isPB = won && (!pb || cs < pb.cs);
    if (isPB) store.set('pb:' + runKey(), { cs, splits: runSplits.slice(), ghost: ghostRec, at: Date.now() });
    html = `<table><tr><td></td><td>time</td><td>vs best</td><td>segment</td></tr>${rows}</table><div class="sob">Attempt #${attempt}${pb ? ' \u00b7 best ' + fmtCs(isPB ? cs : pb.cs) : ''}${sob ? ' \u00b7 sum of best ' + fmtCs(sob) : ''}${isPB && pb ? ' \u00b7 <b class="gold">new PB by ' + short(pb.cs - cs) + 's</b>' : ''}</div>`;
  }
  $('endSplits').innerHTML = html + (apiMsg ? `<div class="sob">${apiMsg}</div>` : '');
  if (won && runId && lastResult) {
    $('endSplits').insertAdjacentHTML('beforeend', '<div class="sob" id="apiRes">Saving your run online\u2026</div>');
    API.finishRun({ runId, ign: ign || 'Trainer', mode: impossible ? 'impossible' : 'hunt', seed, cs: runSplits.length === 12 ? runSplits[11] : lastResult.cs, splits: runSplits, rider: dragonRider, code: lastResult.code, version: 2 })
      .then(r => { const el = $('apiRes'); if (el) el.textContent = r && r.ok ? `Saved online \u00b7 rank #${r.rank}${r.flagged ? ' (sent to staff for review)' : ''}` : 'Saved locally only.'; })
      .catch(e => { const el = $('apiRes'); if (el) el.textContent = 'Couldn\u2019t save online: ' + e.message + '. Keep your Wish Card as proof.'; });
  }
}
function restartRun() { if (state === 'countdown' || state === 'play' || state === 'paused' || state === 'caught' || state === 'end') { $('paused').hidden = true; $('over').hidden = true; $('countdown').hidden = true; startGame(seed); } }
function startCountdown() { state = 'countdown'; countdownT = 3; countdownEnd = performance.now() + 3000; $('countdown').hidden = false; $('countdown').textContent = '3'; sound.ui(); }
function updateCountdown(dt) {
  const before = Math.ceil(countdownT); countdownT = (countdownEnd - performance.now()) / 1000; const now = Math.ceil(countdownT); // real time, so a slow device doesn't stretch it
  if (now !== before && now > 0) { $('countdown').textContent = now; sound.ui(); }
  if (countdownT <= 0) { state = 'play'; last = performance.now(); $('countdown').textContent = 'GO!'; sound.tone && sound.tone(880, .35, { type: 'triangle', vol: .12 }); setTimeout(() => { if ($('countdown').textContent === 'GO!') $('countdown').hidden = true; }, 600); }
}
// ---- the grapple prompt at wish 4: find something tall in view and mark it with a pulsing gold ring
let grapHintObj = null, grapHintT = 0;
function showGrapHint() {
  hideGrapHint(); const p = player.pos, eyeP = eye(); let best = null;
  for (let r = 10; r <= 36; r += 2) for (let k = 0; k < 28; k++) {
    const a = k / 28 * Math.PI * 2, x = Math.floor(p.x + Math.cos(a) * r), z = Math.floor(p.z + Math.sin(a) * r), h = world.topAt(x, z);
    if (h < p.y + 5) continue;
    const pt = new THREE.Vector3(x + .5, h + .5, z + .5), dir = pt.clone().sub(eyeP), L = dir.length(); dir.normalize();
    const hit = world.raycast(eyeP, dir, L + 1); if (!hit || Math.hypot(hit.x - x, hit.y - h, hit.z - z) > 2.5) continue;
    const score = (h - p.y) - r * .25; if (!best || score > best.score) best = { score, pt };
  }
  const el = $('grapHint'); el.hidden = false; grapHintT = 22;
  el.textContent = best ? `NEW: Wish Grapple! Aim at the gold ring and ${isTouch ? 'HOLD \u2934' : 'HOLD Q'} to swing up. Let go to fly off.` : `NEW: Wish Grapple! Aim at something tall and ${isTouch ? 'HOLD \u2934' : 'HOLD Q'} to swing. Let go to fly off.`;
  if (best) { grapHintObj = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: 0xffd978, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, fog: false })); grapHintObj.position.copy(best.pt); grapHintObj.scale.setScalar(3); scene.add(grapHintObj); }
}
function hideGrapHint() { $('grapHint').hidden = true; if (grapHintObj) { scene.remove(grapHintObj); grapHintObj = null; } grapHintT = 0; }
function updateGrapHint(dt) { if (grapHintT <= 0) return; grapHintT -= dt; if (grapHintObj) { const s = 2.6 + Math.sin(time * 6) * .8; grapHintObj.scale.set(s, s, 1); } if (grapHintT <= 0) hideGrapHint(); }

// ---------------------------------------------------------------- settings menu
function openSettings() {
  const prev = state; if (state === 'play') pause();
  $('sSens').value = settings.sens; $('sInvert').checked = settings.invert; $('sFov').value = settings.fov; $('sVol').value = settings.vol; $('sMusic').checked = settings.music;
  $('sShake').checked = settings.shake; $('sSplits').checked = settings.splits; $('sGhost').checked = settings.ghost; $('sCount').checked = settings.countdown; $('sSpeedo').checked = settings.speedo;
  showSetVals(); $('resetMsg').textContent = ''; $('settings').hidden = false; sound.ui();
}
function showSetVals() { $('vSens').textContent = (+settings.sens).toFixed(2) + '\u00d7'; $('vFov').textContent = settings.fov + '\u00b0'; $('vVol').textContent = Math.round(settings.vol * 100) + '%'; }
function applySettings() {
  lookSens = +settings.sens; sound.setVolume(+settings.vol); sound.setMusic(!!settings.music); $('speedo').hidden = !settings.speedo || $('hud').hidden;
  store.set('settings', settings); store.set('sens', settings.sens);
}
[['sSens', 'sens', 'value', Number], ['sFov', 'fov', 'value', Number], ['sVol', 'vol', 'value', Number], ['sInvert', 'invert', 'checked'], ['sMusic', 'music', 'checked'], ['sShake', 'shake', 'checked'], ['sSplits', 'splits', 'checked'], ['sGhost', 'ghost', 'checked'], ['sCount', 'countdown', 'checked'], ['sSpeedo', 'speedo', 'checked']]
  .forEach(([id, key, prop, conv]) => $(id).addEventListener('input', () => { settings[key] = conv ? conv($(id)[prop]) : $(id)[prop]; showSetVals(); applySettings(); }));
$('settingsBtn').addEventListener('click', openSettings); $('settingsBtn2').addEventListener('click', openSettings);
$('settingsClose').addEventListener('click', () => { $('settings').hidden = true; sound.ui(); });
$('restartBtn').addEventListener('click', restartRun);
$('party').addEventListener('pointerdown', e => { if (!party.length) return; e.preventDefault(); e.stopPropagation(); togglePartyPanel(); });
let resetArm = 0;
$('resetPB').addEventListener('click', () => {
  if (Date.now() - resetArm > 4000) { resetArm = Date.now(); $('resetMsg').textContent = 'Click again to delete your best times, splits and ghosts on this device.'; return; }
  try { Object.keys(localStorage).filter(k => /^bkm-wishes:(pb|gold|attempts|bestCs|bestImpCs)/.test(k)).forEach(k => localStorage.removeItem(k)); } catch (e) { }
  $('resetMsg').textContent = 'Best times reset.'; resetArm = 0;
});
document.querySelectorAll('#gfxSeg button, #gfxSeg2 button').forEach(b => b.addEventListener('click', () => { setQuality(b.dataset.q); sound.ui(); }));
// leaderboard (only when the game is connected to the Bakumon backend)
let boardMode = 'hunt';
function loadBoard() {
  $('boardRows').textContent = 'Loading\u2026';
  document.querySelectorAll('#boardSeg button').forEach(b => b.classList.toggle('on', b.dataset.m === boardMode));
  API.leaderboard(boardMode).then(r => { const rows = (r && r.rows) || []; $('boardRows').innerHTML = rows.length ? rows.map(x => `<div><span>#${x.rank} ${String(x.ign).replace(/[<>&]/g, '')}${x.rider ? ' \u2726' : ''}</span><span>${fmtCs(x.cs)}</span></div>`).join('') : 'No runs yet. Be the first!'; })
    .catch(e => { $('boardRows').textContent = 'Couldn\u2019t load the leaderboard: ' + e.message; });
}
$('boardBtn').hidden = !API.apiOn();
$('boardBtn').addEventListener('click', () => { $('board').hidden = false; loadBoard(); });
document.querySelectorAll('#boardSeg button').forEach(b => b.addEventListener('click', () => { boardMode = b.dataset.m; loadBoard(); }));
$('boardClose').addEventListener('click', () => { $('board').hidden = true; });


function frame(now) {
  requestAnimationFrame(frame); renderer.info.reset();
  if (window.__bot) { last = now; return; }
  let dt = Math.min(.05, (now - last) / 1000); last = now;
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; if (state === 'play' && fps < 26 && quality !== 'low') { if (++slowFrames > 3) { quality = quality === 'high' ? 'medium' : 'low'; applyQuality(); slowFrames = 0; toast('Graphics lowered for smoother play.'); } } else slowFrames = 0; }
  if (state === 'paused' || state === 'reading') { composer.render(); return; }
  const ph = window.__g && window.__g.photo;
  if (state === 'play' && ph) { time += dt; if (ph.phase != null) trainer.phase = ph.phase; chasers.forEach(c => { if (ph.cphase != null) c.phase = ph.cphase; }); trainer.update(dt, { pos: player.pos, yaw: player.yaw, speed: ph.speed ?? 7.5, ground: !ph.air, vy: ph.vy || 0, glide: !!ph.glide, lookYaw: player.yaw + (ph.look || 0), t: time }); chasers.forEach(c => { c.t += dt; c.phase += dt * (ph.cspeed ?? 9); c.vel.set(Math.sin(c.yaw) * 4, 0, Math.cos(c.yaw) * 4); c.animate(dt, ph.cdist ?? 3); }); creatures.forEach(c => c.kind === 'glowmoth' && c.update(dt, time, { player: player.pos, playerSpeed: 0, stillTime: 0, playerYaw: 0, partySize: 0 })); if (!ph.holdDragon) dragon.update(dt); if (camOverride) { camera.position.copy(camOverride.pos); camera.lookAt(camOverride.look); } }
  else if (state === 'play') { update(dt); updateCamera(dt); if (camOverride) { camera.position.copy(camOverride.pos); camera.lookAt(camOverride.look); } if (trainer) trainer.update(dt, { pos: player.pos.clone().add(new THREE.Vector3(0, player.stepOff, 0)), yaw: player.yaw, speed: Math.hypot(player.vel.x, player.vel.z), ground: player.ground, vy: player.vel.y, glide: player.glide || riding > 0, lookYaw: cam.yaw + Math.PI, t: time, clutch: lightCharge > 0, grapple: !!(grap && grap.phase === 'hook'), aim: !!(grap && grap.phase === 'fly') || !!missHook }); drawGrapple(); updateGrapHUD(); }
  else if (state === 'countdown') { updateCountdown(dt); updateCamera(dt); if (trainer) trainer.update(dt, { pos: player.pos.clone().add(new THREE.Vector3(0, player.stepOff, 0)), yaw: player.yaw, speed: 0, ground: true, vy: 0, glide: false, lookYaw: cam.yaw + Math.PI, t: time }); }
  else if (state === 'caught') { time += dt; updateCaught(dt); dragon.update(dt); }
  else if (state === 'finale') { time += dt; updateFinale(dt); dragon.update(dt); for (const c of party) c.update(dt, time, { player: player.pos, playerSpeed: 0, stillTime: 1, playerYaw: player.yaw, partySize: party.length }); }
  else { time += dt; dragon.update(dt); if (state === 'title') titleCamera(time); for (const c of creatures) if (c.kind === 'glowmoth' || c.pos.distanceToSquared(camera.position) < 120 * 120) c.update(dt, time, { player: new THREE.Vector3(-999, 0, -999), playerSpeed: 0, stillTime: 0, playerYaw: 0, partySize: 0 }); }
  for (const o of starObjs) if (!o.userData.s.found) { o.userData.star.rotation.y = time * 1.6 + o.userData.s.id; o.userData.beam.material.uniforms.uTime.value = time; }
  updateWorldFX(dt); animateDressing(time); updateBubbles(); if (extras) extras.update(dt, time, player.pos, state === 'play');
  if (state === 'play') { $('timer').textContent = fmtCs(Math.round(runTime * 100)); }
  hudT -= dt; if (hudT < 0) { hudT = .1; updateHUD(); }
  composer.render();
}

// ---------------------------------------------------------------- boot
(async function boot() {
  $('loadMsg').textContent = 'Generating the island\u2026';
  await new Promise(r => setTimeout(r, 30));
  newWorld(OFFICIAL_SEED);
  applyQuality();
  addEventListener('resize', resize);
  $('madeAtlas').appendChild(Object.assign(atlasCanvas.cloneNode(), {})).getContext('2d').drawImage(atlasCanvas, 0, 0);
  $('madeSprites').src = sprites.canvas.toDataURL();
  const best = store.get('bestCs', null); if (best) $('bestLabel').textContent = `Your best Wish Hunt: ${fmtCs(best)}`;
  if (SEASON_OVER) { const el = document.querySelector('.eventline'); if (el) el.textContent = 'Winter season over \u00b7 every run is a new random island \u00b7 bakumon.net'; $('playBtn').textContent = 'Speedrun: random island'; }
  await makeSkinPortraits();
  $('loading').hidden = true; $('title').hidden = false;
  requestAnimationFrame(frame);
applySettings();
// ---------------------------------------------------------------- developer mode (open the game with ?dev=1)
// For Kyo and anyone working on the game. Dev runs never get a Wish Card code, so it can't be used to cheat.
if (DEV) {
  const box = document.createElement('div'); box.id = 'devPanel';
  box.style.cssText = 'position:fixed;right:10px;top:70px;z-index:99;background:rgba(10,6,24,.88);border:1px solid #8b6bff;border-radius:10px;padding:8px;font:700 12px Nunito,sans-serif;color:#e9dcff;display:flex;flex-direction:column;gap:5px;max-width:190px';
  const info = document.createElement('div'); box.append(info);
  const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.style.cssText = 'font:800 12px Nunito,sans-serif;padding:5px 8px;border-radius:7px;border:1px solid #6b4fd1;background:#24164a;color:#fff;cursor:pointer'; b.addEventListener('click', e => { e.stopPropagation(); fn(b); b.blur(); }); box.append(b); return b; };
  btn('+1 wish (go to nearest)', () => { const p = player.pos, s = world.stars.filter(s => !s.found).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]; if (s) { p.set(s.x, s.y - .9, s.z); player.vel.set(0, 0, 0); } });
  btn('Hunters: on', b => { devNoHunt = !devNoHunt; b.textContent = 'Hunters: ' + (devNoHunt ? 'off' : 'on'); });
  btn('Unlock grapple', () => { grapUnlocked = true; grapCd = [0, 0]; toast('Dev: grapple unlocked'); });
  btn('Fly: off (Space up, C down)', b => { devFly = !devFly; b.textContent = 'Fly: ' + (devFly ? 'on' : 'off') + ' (Space up, C down)'; });
  btn('Next landmark', () => { const L = (world.landmarks || []).filter(l => !l.sub); if (!L.length) return; const l = L[devLm++ % L.length]; player.pos.set(l.x + 6.5, world.topAt(l.x + 6, l.z) + 1.2, l.z + .5); player.vel.set(0, 0, 0); toast('Dev: ' + l.kind); });
  btn('Spawn bird nearby', () => { if (extras) extras.spawnBird(player.pos); });
  btn('Reset cooldowns', () => { lightCd = 0; grapCd = [0, 0]; });
  document.body.append(box);
  setInterval(() => { if (!player) return; const p = player.pos; info.innerHTML = `DEV MODE · ${fps} fps<br>x ${p.x.toFixed(1)} y ${p.y.toFixed(1)} z ${p.z.toFixed(1)}<br>wishes ${found}/12 · hunters ${chasers.length} · birds ${extras ? extras.birds.length : 0}`; }, 250);
}

  if (navigator.webdriver || /[?&]devtest=1/.test(location.search)) window.__g = { look: updateLook, route: () => route, gameOver, setRiding(v) { riding = v; }, light: () => ({ pt: lightPt, wish: wishGlow, danger: dangerLight, moth: mothLight }), camera, scene, emblem: () => emblem, hideWorld(on) {
    const vis = !on; sky.visible = vis; snow.visible = vis; seaPlane.visible = vis; chunks.forEach(c => c.visible = vis); dressing.forEach(o => o.visible = vis);
    npcs.forEach(n => n.char.root.visible = vis); creatures.forEach(c => c.group.visible = vis); starObjs.forEach(o => o.visible = vis); signs.forEach(o => o.visible = vis); hl.visible = false; parts.points.visible = vis; partsN.points.visible = vis; debris.mesh.visible = vis;
    scene.fog = on ? null : new THREE.FogExp2(0x1d1a44, .0105); scene.background = on ? new THREE.Color(0, 1, 0) : null; hemi.intensity = on ? 2.6 : 1.15; moon.intensity = on ? 2.4 : 2; hemi.color.set(on ? 0xd8dcff : 0x8090ff); hemi.groundColor.set(on ? 0x6a5a90 : 0x2a2244); window.__studio = on; bloom.enabled = !on && quality !== 'low';
  }, showOnly(list) { trainer.root.visible = list.includes('player'); chasers.forEach(c => c.group.visible = list.includes(c.type)); dragon.root.visible = list.includes('dragon'); }, input: { moveIn, keys, jump(v) { if (v && !jumpHeld) jumpPressed = true; jumpHeld = v; } }, flushDirty, spawnChaser, chasers: () => chasers, npcs: () => npcs, bannerPos: () => banners.map(b => { const p = b.cloth.parent; return [p.position.x, p.position.y, p.position.z, p.rotation.y]; }), posters: () => boards.filter(b => b.poster).map(b => [b.title, b.pos.x, b.pos.y, b.pos.z]), get hunter() { return hunter; }, set hunter(v) { hunter = v; }, get found() { return found; }, get runTime() { return runTime; }, get riding() { return riding; }, get dragonRider() { return dragonRider; }, get grap() { return grap; }, rope: () => rope, hookMesh: () => hookMesh, updateCamera, snap(p, l) { camera.position.set(...p); camera.lookAt(new THREE.Vector3(...l)); camera.updateMatrixWorld(); composer.render(); return renderer.domElement.toDataURL('image/jpeg', .85); }, befriend, grappleAim, extras: () => extras, get target() { return target; }, doPlace, setHunter(t) { hunter = t; }, impossibleCard, setImp(v) { impossible = v; }, get impossible() { return impossible; }, get lastResult() { return lastResult; }, endRun, fireGrapple, hunterFx, releaseGrapple,  get grapCd() { return grapCd; }, freeze: false, skipFinale(t) { finaleT = t; }, setCam(p, l) { camOverride = p ? { pos: new THREE.Vector3(...p), look: new THREE.Vector3(...l) } : null; }, dragon: () => dragon, get state() { return state; }, set state(v) { state = v; }, player, cam, world: () => world, startGame, collectStar, starObjs: () => starObjs, creatures: () => creatures, party: () => party, befriend, endRun, wishCode, doAction, doPlace, update, renderer, updateHUD, keys, OFFICIAL_SEED, pause, makePortraits };
})();
