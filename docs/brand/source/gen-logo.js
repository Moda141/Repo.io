// Run from a folder with opentype.js@1.3.4 and @fontsource/outfit@5.1.0 installed: node gen-logo.js <outDir>
// The repo.io logo (adopted 2026-11-23): the "rising layers" mark, the wordmark and the "Trusted Layer" tagline.
// Mark: three rounded parallelograms rising at 33 degrees: two muted source layers and the golden layer on top in the brand
// gradient. Wordmark: Outfit SemiBold, each letter fitted to the 2026-11-22 master (reference/repoio-logo-master.png).
// Tagline: Outfit Medium, light tracking, left-aligned with the wordmark. Everything is outlined, so no font is needed.
const opentype = require('opentype.js'), fs = require('fs'), path = require('path');
const font = opentype.loadSync(path.join(__dirname, 'node_modules/@fontsource/outfit/files/outfit-latin-600-normal.woff'));
const tagFont = opentype.loadSync(path.join(__dirname, 'node_modules/@fontsource/outfit/files/outfit-latin-500-normal.woff'));
const C = { ink: '#061235', dot: '#6122FB', white: '#FFFFFF', mist: '#F2F0F8', tag: '#3E4C7A', tagDark: '#AEB6D9',
  layers: ['#DCD8F3', '#B9B0EE'], layersDark: ['#2B3566', '#3D4A8A'], layersImage: ['#BDB2F3', '#9585F0'] };
const OUT = process.argv[2] || path.join(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });

function rrPath(pts, r) {   // rounded polygon (cubic corners, k = 0.55)
  const n = pts.length, toward = (a, b, d) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [a[0] + dx / l * d, a[1] + dy / l * d]; };
  let d = '';
  pts.forEach((p, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], s1 = toward(p, a, r), s2 = toward(p, b, r), k = 0.55,
      c1 = [s1[0] + (p[0] - s1[0]) * k, s1[1] + (p[1] - s1[1]) * k], c2 = [s2[0] + (p[0] - s2[0]) * k, s2[1] + (p[1] - s2[1]) * k];
    d += (i ? ' L' : 'M') + s1.map(v => v.toFixed(1)).join(' ') + ' C' + [c1, c2, s2].map(q => q.map(v => v.toFixed(1)).join(' ')).join(' ');
  });
  return d + ' Z';
}
const grad = id => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C24EFB"/><stop offset="0.5" stop-color="#5B3EFC"/><stop offset="1" stop-color="#2197FE"/></linearGradient></defs>`;
/* The mark; bg is the colour behind it (the gaps between the layers are drawn in it). bg 'image': on a photograph there is
   no single background colour, so the source layers get stronger colours and no gaps. */
function mark(id, bg, dark) {
  const img = bg === 'image', lo = img ? C.layersImage : dark ? C.layersDark : C.layers, gap = img ? '' : ` stroke="${bg}" stroke-width="16" paint-order="stroke"`, a = -33 * Math.PI / 180, u = [Math.cos(a) * 250, Math.sin(a) * 250], v = [Math.cos(0.7767) * 64, Math.sin(0.7767) * 64];
  const pill = (cx, cy) => rrPath([[cx + u[0] - v[0], cy + u[1] - v[1]], [cx + u[0] + v[0], cy + u[1] + v[1]], [cx - u[0] + v[0], cy - u[1] + v[1]], [cx - u[0] - v[0], cy - u[1] - v[1]]], 52);
  return grad(id) + `<path d="${pill(390, 470)}" fill="${lo[0]}"/>` +
    `<path d="${pill(390, 365)}" fill="${lo[1]}"${gap}/>` +
    `<path d="${pill(390, 255)}" fill="url(#${id})"${gap}/>`;
}
function tagline(color) {
  const size = 64 / (tagFont.tables.os2.sCapHeight / tagFont.unitsPerEm), track = size * 0.06;
  let x = 790, out = '';
  for (const ch of 'Trusted Layer') { const g = tagFont.charToGlyph(ch); out += `<path d="${g.getPath(x, 680, size).toPathData(1)}" fill="${color}"/>`; x += g.advanceWidth * size / tagFont.unitsPerEm + track; }
  return out;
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

function svgDoc(vb, w, h, body, bg, label) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" width="${Math.round(w)}" height="${Math.round(h)}" role="img" aria-label="${label || 'repo.io'}">
<title>${label || 'repo.io'}</title>${bg ? `<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" rx="${bg.rx || 0}" fill="${bg.fill}"/>` : ''}
${body}
</svg>`;
}
const write = (n, s) => fs.writeFileSync(path.join(OUT, n + '.svg'), s);
// Lockups: mark x 130..650, y 70..655; wordmark x 783..2044; tagline baseline 680
const LV = [60, 55, 2020, 615], LT = [60, 55, 2020, 670], TL = 'repo.io — Trusted Layer';
write('logo', svgDoc(LV, LV[2] / 4, LV[3] / 4, mark('l', C.white) + wordmark(C.ink)));
write('logo-on-dark', svgDoc(LV, LV[2] / 4, LV[3] / 4, mark('d', C.ink, true) + wordmark(C.white)));
write('logo-tagline', svgDoc(LT, LT[2] / 4, LT[3] / 4, mark('t', C.white) + wordmark(C.ink) + tagline(C.tag), null, TL));
write('logo-tagline-on-image', svgDoc(LT, LT[2] / 4, LT[3] / 4, mark('ti', 'image') + wordmark(C.ink) + tagline(C.tag), null, TL));
write('logo-tagline-on-dark', svgDoc(LT, LT[2] / 4, LT[3] / 4, mark('td', C.ink, true) + wordmark(C.white) + tagline(C.tagDark), null, TL));
// Mark only, app icon (rounded Ink tile), favicon (rounded Lavender Mist tile)
const sq = (pad) => { const cx = 390, cy = 362, s = 600 + 2 * pad; return [cx - s / 2, cy - s / 2, s, s]; };
write('mark', svgDoc(sq(10), 512, 512, mark('m', C.white)));
const ai = sq(150); write('app-icon', svgDoc(ai, 512, 512, mark('a', C.ink, true), { fill: C.ink, rx: ai[2] * 0.22 }));
const fv = sq(90); write('favicon', svgDoc(fv, 512, 512, mark('f', C.mist), { fill: C.mist, rx: fv[2] * 0.22 }));
console.log('written', fs.readdirSync(OUT).filter(f => f.endsWith('.svg')));
