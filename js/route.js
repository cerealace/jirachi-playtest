// Route map: remembers where the player went after their first wish and, only when they ask, draws it as an image to save.
// Recording is a few numbers four times a second. Nothing is drawn during the run and nothing is stored or sent anywhere.
const STEP = .25, MIN = .6, JUMP = 14; // seconds between points, smallest move worth keeping, a gap bigger than this breaks the line

export class Route {
  constructor() { this.clear(); }
  clear() { this.pts = []; this.wishes = []; this.t = 0; this.cut = true; }
  wish(x, z, cs) {
    if (this.wishes.length) this.pts.push({ x, z, leg: this.wishes.length, cut: this.cut }); // the line runs right up to the wish...
    this.wishes.push({ x, z, cs }); this.pts.push({ x, z, leg: this.wishes.length, cut: true }); this.cut = false; this.t = 0; // ...and the next colour starts there
  }
  // hidden = don't record (the secret ride): the line simply stops and starts again, so a shared map doesn't give it away
  tick(dt, x, z, hidden) {
    if (!this.wishes.length) return;
    if (hidden) { this.cut = true; return; }
    this.t -= dt; if (this.t > 0) return; this.t = STEP;
    const l = this.pts[this.pts.length - 1], leg = this.wishes.length, d = l ? Math.hypot(x - l.x, z - l.z) : 99;
    if (l && !this.cut && d < MIN && l.leg === leg) return;
    this.pts.push({ x: +x.toFixed(1), z: +z.toFixed(1), leg, cut: this.cut || d > JUMP }); this.cut = false;
  }
}

const legColor = i => `hsl(${195 + (i - 1) / 11 * 175}, 95%, ${64 - Math.sin((i - 1) / 11 * Math.PI) * 4}%)`; // blue, violet, pink, red
const time = cs => Math.floor(cs / 6000) + ':' + String(Math.floor(cs / 100) % 60).padStart(2, '0') + '.' + String(cs % 100).padStart(2, '0');

function star(g, x, y, r, n) {
  g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .62 : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.closePath();
  g.fillStyle = '#ffd35e'; g.strokeStyle = '#1a0f33'; g.lineWidth = 4; g.lineJoin = 'round'; g.stroke(); g.fill();
  g.fillStyle = '#1a0f33'; g.font = `900 ${n > 9 ? 17 : 20}px Nunito, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, x, y + 1.5);
}

// o: { base (the minimap picture), size (blocks across), name, title, cs, end: 'won' | 'caught' | 'dawn', logo, footer }
export function drawRoute(route, o) {
  const c = document.createElement('canvas'); c.width = 1480; c.height = 1080; const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 1480, 1080); bg.addColorStop(0, '#1b1038'); bg.addColorStop(1, '#0d0720'); g.fillStyle = bg; g.fillRect(0, 0, 1480, 1080);
  const M = 40, S = 1000, k = S / o.size, X = v => M + v * k, legs = route.pts;
  g.save(); g.beginPath(); g.roundRect(M, M, S, S, 24); g.clip();
  g.imageSmoothingEnabled = false; g.drawImage(o.base, M, M, S, S); g.fillStyle = 'rgba(20,10,48,.45)'; g.fillRect(M, M, S, S); // darker, so the route stands out
  g.lineJoin = g.lineCap = 'round';
  const line = (width, color) => { // one pass per leg, so each keeps its colour
    for (let leg = 1; leg <= 12; leg++) {
      g.beginPath(); let any = false;
      for (let i = 1; i < legs.length; i++) { const a = legs[i - 1], b = legs[i]; if (b.leg !== leg || b.cut) continue; g.moveTo(X(a.x), X(a.z)); g.lineTo(X(b.x), X(b.z)); any = true; }
      if (any) { g.lineWidth = width; g.strokeStyle = color || legColor(leg); g.stroke(); }
    }
  };
  line(11, 'rgba(14,6,34,.85)'); line(5.5);
  // small arrows show which way the run went
  let run = 0; g.fillStyle = '#fff'; g.strokeStyle = 'rgba(14,6,34,.9)'; g.lineWidth = 3;
  for (let i = 1; i < legs.length; i++) {
    const a = legs[i - 1], b = legs[i]; if (b.cut) { run = 0; continue; }
    run += Math.hypot(b.x - a.x, b.z - a.z) * k; if (run < 95) continue; run = 0;
    if (route.wishes.some(w => Math.hypot(w.x - b.x, w.z - b.z) * k < 34)) { run = 60; continue; }
    g.save(); g.translate(X(b.x), X(b.z)); g.rotate(Math.atan2(b.z - a.z, b.x - a.x)); g.beginPath(); g.moveTo(9, 0); g.lineTo(-6, -7); g.lineTo(-2, 0); g.lineTo(-6, 7); g.closePath(); g.stroke(); g.fill(); g.restore();
  }
  const last = legs[legs.length - 1];
  if (last && o.end !== 'won') { const x = X(last.x), y = X(last.z); g.lineCap = 'round'; for (const [w, col] of [[13, '#1a0f33'], [7, '#ff5566']]) { g.lineWidth = w; g.strokeStyle = col; g.beginPath(); g.moveTo(x - 10, y - 10); g.lineTo(x + 10, y + 10); g.moveTo(x + 10, y - 10); g.lineTo(x - 10, y + 10); g.stroke(); } }
  route.wishes.forEach((w, i) => star(g, X(w.x), X(w.z), 24, i + 1));
  g.restore();
  g.strokeStyle = '#ffd978'; g.lineWidth = 4; g.beginPath(); g.roundRect(M, M, S, S, 24); g.stroke();
  g.fillStyle = '#ffe9a8'; g.font = '900 24px Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText('N', M + S - 36, M + 62); g.beginPath(); g.moveTo(M + S - 36, M + 18); g.lineTo(M + S - 27, M + 36); g.lineTo(M + S - 45, M + 36); g.closePath(); g.fill();

  // side panel: who, how long, and the time of every wish in the colour of the leg that follows it
  const L = 1084, R = 1440; g.textAlign = 'left';
  if (o.logo) g.drawImage(o.logo, L - 6, 40, 92, 92);
  g.fillStyle = '#d9c9ff'; g.font = '800 21px Nunito, sans-serif'; g.fillText("JIRACHI'S LOST WISHES", L + 98, 80); g.fillStyle = '#ffe9a8'; g.font = '900 30px Nunito, sans-serif'; g.fillText('MY ROUTE', L + 98, 114);
  let fs = 42; g.fillStyle = '#fff'; do { g.font = `900 ${fs}px Nunito, sans-serif`; fs -= 2; } while (g.measureText(o.name).width > R - L && fs > 16); g.fillText(o.name, L, 196);
  g.fillStyle = '#ffd35e'; g.font = '900 60px Nunito, sans-serif'; g.fillText(time(o.cs), L, 262);
  g.fillStyle = '#c3b3e6'; g.font = '800 21px Nunito, sans-serif'; g.fillText(o.title, L, 298);
  route.wishes.forEach((w, i) => {
    const y = 350 + i * 49; star(g, L + 24, y, 21, i + 1); g.textBaseline = 'middle';
    if (i < 11 && i < route.wishes.length - (o.end === 'won' ? 1 : 0)) { g.strokeStyle = legColor(i + 1); g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(L + 62, y); g.lineTo(L + 112, y); g.stroke(); }
    g.textAlign = 'right'; g.fillStyle = '#fff'; g.font = '800 27px Nunito, sans-serif'; g.fillText(time(w.cs), R, y + 1);
    if (i) { g.fillStyle = '#a896d4'; g.font = '700 21px Nunito, sans-serif'; g.fillText('+' + time(w.cs - route.wishes[i - 1].cs), R - 130, y + 1); }
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  });
  g.fillStyle = '#c3b3e6'; g.font = '700 19px Nunito, sans-serif';
  if (o.end !== 'won') g.fillText(`\u2715 = ${o.end === 'caught' ? 'caught here' : 'where dawn came'}`, L, 940);
  g.fillText('The line starts at the first wish.', L, 968);
  g.fillText('To enter the event, post your Wish Card.', L, 996); g.fillStyle = '#ffe9a8'; g.font = '900 21px Nunito, sans-serif'; g.fillText(o.footer, L, 1032);
  return c;
}
