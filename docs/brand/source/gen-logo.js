// Run from a folder with opentype.js@1.3.4 and @fontsource/outfit@5.1.0 installed: node gen-logo.js <outDir>
// Vector redraw of the repo.io master logo (docs/brand/reference/repoio-logo-master.png, 2172 x 724):
// the mark (two rounded parallelograms) and the wordmark (Outfit SemiBold, outlined to paths, tracked to the master),
// so the SVGs need no font at runtime. All coordinates are pixels of the master image.
const opentype = require('opentype.js'), fs = require('fs'), path = require('path');
const font = opentype.loadSync(path.join(__dirname, 'node_modules/@fontsource/outfit/files/outfit-latin-' + (process.env.W || '600') + '-normal.woff'));
const C = { ink: '#061235', dot: '#6122FB', white: '#FFFFFF', mist: '#F2F0F8' };
const OUT = process.argv[2] || path.join(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });

/* Rounded parallelogram: centre c, half long-axis vector u, half short-axis vector v, corner radius r */
function para(c, u, v, r, fill) {
  const P = [[c[0] + u[0] - v[0], c[1] + u[1] - v[1]], [c[0] + u[0] + v[0], c[1] + u[1] + v[1]], [c[0] - u[0] + v[0], c[1] - u[1] + v[1]], [c[0] - u[0] - v[0], c[1] - u[1] - v[1]]];
  const toward = (a, b, d) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [a[0] + dx / l * d, a[1] + dy / l * d]; };
  let d = '';
  P.forEach((p, i) => {
    const a = P[(i + 3) % 4], b = P[(i + 1) % 4], s1 = toward(p, a, r), s2 = toward(p, b, r);
    const k = 0.55, c1 = [s1[0] + (p[0] - s1[0]) * k, s1[1] + (p[1] - s1[1]) * k], c2 = [s2[0] + (p[0] - s2[0]) * k, s2[1] + (p[1] - s2[1]) * k];
    d += (i ? ' L' : 'M') + [s1, c1, c2, s2].map((q, j) => (j === 1 ? ' C' : ' ') + q.map(n => n.toFixed(1)).join(' ')).join('').trim();
  });
  return d + ' Z';
}
// Fitted to the master by maximising overlap (IoU 0.97 for both pills)
const pol = (len, deg) => [len * Math.cos(deg * Math.PI / 180), len * Math.sin(deg * Math.PI / 180)];
const TOP = [[301.1, 259.2], pol(190.4, -33.5), pol(89.1, 44.5), 70];
const BOT = [[431.3, 420.7], pol(242.8, -33.5), pol(102.7, 44.5), 72];
function defs(id) {
  return `<defs>
  <linearGradient id="${id}t" x1="0" y1="0.6" x2="1" y2="0.4"><stop offset="0" stop-color="#C24EFB"/><stop offset="0.5" stop-color="#9545FB"/><stop offset="1" stop-color="#6A2EF7"/></linearGradient>
  <linearGradient id="${id}b" x1="0.7" y1="0" x2="0.45" y2="1"><stop offset="0" stop-color="#2516FA"/><stop offset="0.55" stop-color="#2D5DFC"/><stop offset="1" stop-color="#2197FE"/></linearGradient>
  <linearGradient id="${id}l" x1="0" y1="0.5" x2="0.6" y2="0.5"><stop offset="0" stop-color="#5B3EFC" stop-opacity="0.95"/><stop offset="1" stop-color="#5B3EFC" stop-opacity="0"/></linearGradient>
</defs>`;
}
function mark(id) {
  const b = para(...BOT);
  return `<path d="${para(...TOP)}" fill="url(#${id}t)"/><path d="${b}" fill="url(#${id}b)"/><path d="${b}" fill="url(#${id}l)"/>`;
}

/* Each glyph is fitted to its box in the master (x1, x2, top, bottom), so spacing, size and weight follow the master */
const BOXES = [['r', 783, 916, 254, 461], ['e', 919, 1132, 250, 465], ['p', 1152, 1374, 250, 546], ['o', 1391, 1616, 248, 466],
  ['.', 1630, 1699, 399, 467], ['i', 1727, 1797, 162, 461], ['o', 1814, 2044, 248, 466]];
function wordmark(inkColor) {
  return BOXES.map(([ch, x1, x2, t, b]) => {
    const g = font.charToGlyph(ch), p = g.getPath(0, 0, 1000), bb = p.getBoundingBox();
    const sx = (x2 - x1) / (bb.x2 - bb.x1), sy = (b - t) / (bb.y2 - bb.y1), X = x => x1 + (x - bb.x1) * sx, Y = y => t + (y - bb.y1) * sy;
    const d = p.commands.map(c => c.type === 'Z' ? 'Z' : c.type + [c.x1 !== undefined ? X(c.x1).toFixed(1) + ' ' + Y(c.y1).toFixed(1) : '', c.x2 !== undefined ? X(c.x2).toFixed(1) + ' ' + Y(c.y2).toFixed(1) : '', X(c.x).toFixed(1) + ' ' + Y(c.y).toFixed(1)].filter(Boolean).join(' ')).join('');
    return `<path d="${d}" fill="${ch === '.' ? C.dot : inkColor}"/>`;
  }).join('');
}

function svgDoc(vb, w, h, body, bg) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" width="${w}" height="${h}" role="img" aria-label="repo.io">
<title>repo.io</title>${bg ? `<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" rx="${bg.rx || 0}" fill="${bg.fill}"/>` : ''}
${body}
</svg>`;
}
const write = (n, s) => fs.writeFileSync(path.join(OUT, n + '.svg'), s);
// Lockups: the master's own crop (mark 105..675, wordmark ..2042, i-dot 162, descender 545) with clear space
const LV = [60, 70, 2030, 560];   // y 70..630: the lower pill reaches y 602
write('logo', svgDoc(LV, 2030 / 4, 560 / 4, defs('l') + mark('l') + wordmark(C.ink)));
write('logo-on-dark', svgDoc(LV, 2030 / 4, 560 / 4, defs('d') + mark('d') + wordmark(C.white)));
// Mark only, app icon (rounded Ink tile), favicon (rounded Lavender Mist tile); the mark spans about 88..676 x 105..608
const sq = (pad) => { const cx = 382, cy = 356, s = 600 + 2 * pad; return [cx - s / 2, cy - s / 2, s, s]; };
write('mark', svgDoc(sq(10), 512, 512, defs('m') + mark('m')));
const ai = sq(170); write('app-icon', svgDoc(ai, 512, 512, defs('a') + mark('a'), { fill: C.ink, rx: ai[2] * 0.22 }));
const fv = sq(110); write('favicon', svgDoc(fv, 512, 512, defs('f') + mark('f'), { fill: C.mist, rx: fv[2] * 0.22 }));
console.log('written', fs.readdirSync(OUT).filter(f => f.endsWith('.svg')));
