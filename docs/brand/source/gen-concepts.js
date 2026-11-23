// Three "layer" concepts for the repo.io mark, with the master wordmark and a "Trusted Layer" tagline.
// node gen-concepts.js <outDir> (from a folder with opentype.js@1.3.4 and @fontsource/outfit@5.1.0)   (coordinates are the master logo's pixel space)
const opentype = require('opentype.js'), fs = require('fs'), path = require('path');
const OUT = process.argv[2]; fs.mkdirSync(OUT, { recursive: true });
const master = fs.readFileSync('/home/claude/repo.io/docs/brand/logo/logo.svg', 'utf8');
const word = master.match(/<path d="[^"]+" fill="#(061235|6122FB)"\/>/g).join('');
const tagFont = opentype.loadSync(path.join(__dirname, 'node_modules/@fontsource/outfit/files/outfit-latin-500-normal.woff'));
const INK = '#061235', TAG = '#3E4C7A';

/* "Trusted Layer" fitted to the wordmark's width (783..2044), cap height 70 */
function tagline(color) {
  const text = 'Trusted Layer', size = 64 / (tagFont.tables.os2.sCapHeight / tagFont.unitsPerEm), x0 = 790, x1 = 2036, base = 680;
  const glyphs = [...text].map(ch => tagFont.charToGlyph(ch));
  const adv = glyphs.map(g => g.advanceWidth * size / tagFont.unitsPerEm), natural = adv.reduce((a, b) => a + b, 0);
  const track = size * 0.06;                                    // light tracking, left-aligned with the wordmark
  let x = x0, out = '';
  glyphs.forEach((g, i) => { out += `<path d="${g.getPath(x, base, size).toPathData(1)}" fill="${color}"/>`; x += adv[i] + track; });
  return out;
}
const grad = id => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C24EFB"/><stop offset="0.5" stop-color="#5B3EFC"/><stop offset="1" stop-color="#2197FE"/></linearGradient>`;
function rrPath(pts, r) {   // rounded polygon
  const n = pts.length, toward = (a, b, d) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [a[0] + dx / l * d, a[1] + dy / l * d]; };
  let d = '';
  pts.forEach((p, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], s1 = toward(p, a, r), s2 = toward(p, b, r), k = 0.55,
      c1 = [s1[0] + (p[0] - s1[0]) * k, s1[1] + (p[1] - s1[1]) * k], c2 = [s2[0] + (p[0] - s2[0]) * k, s2[1] + (p[1] - s2[1]) * k];
    d += (i ? ' L' : 'M') + s1.map(v => v.toFixed(1)).join(' ') + ' C' + [c1, c2, s2].map(q => q.map(v => v.toFixed(1)).join(' ')).join(' ');
  });
  return d + ' Z';
}
const rhombus = (cx, cy, hw, hh) => [[cx, cy - hh], [cx + hw, cy], [cx, cy + hh], [cx - hw, cy]];

/* Each concept: mark(bg) returns SVG for the mark inside x 90..680, y 110..610; bg is the page colour (for the gaps) */
const C = {
  // A — isometric layers: two quiet source layers, one golden (gradient) layer on top
  A: (id, bg, dark) => {
    const lo = dark ? ['#2B3566', '#3D4A8A'] : ['#DCD8F3', '#B9B0EE'];
    return `<path d="${rrPath(rhombus(385, 455, 285, 150), 46)}" fill="${lo[0]}"/>` +
      `<path d="${rrPath(rhombus(385, 370, 285, 150), 46)}" fill="${lo[1]}" stroke="${bg}" stroke-width="18" paint-order="stroke"/>` +
      `<path d="${rrPath(rhombus(385, 265, 285, 150), 46)}" fill="url(#${id})" stroke="${bg}" stroke-width="18" paint-order="stroke"/>`;
  },
  // B — rising layers: the current pill shape, three deep; sources muted, the top one golden
  B: (id, bg, dark) => {
    const lo = dark ? ['#2B3566', '#3D4A8A'] : ['#DCD8F3', '#B9B0EE'];
    const a = -33 * Math.PI / 180, u = [Math.cos(a) * 250, Math.sin(a) * 250], v = [Math.cos(0.7767) * 64, Math.sin(0.7767) * 64];
    const pill = (cx, cy) => rrPath([[cx + u[0] - v[0], cy + u[1] - v[1]], [cx + u[0] + v[0], cy + u[1] + v[1]], [cx - u[0] + v[0], cy - u[1] + v[1]], [cx - u[0] - v[0], cy - u[1] - v[1]]], 52);
    return `<path d="${pill(390, 470)}" fill="${lo[0]}"/>` +
      `<path d="${pill(390, 365)}" fill="${lo[1]}" stroke="${bg}" stroke-width="16" paint-order="stroke"/>` +
      `<path d="${pill(390, 255)}" fill="url(#${id})" stroke="${bg}" stroke-width="16" paint-order="stroke"/>`;
  },
  // C — records settling into one: three bars, sources staggered and muted, the golden record on top with its dot
  C: (id, bg, dark) => {
    const lo = dark ? ['#2B3566', '#3D4A8A'] : ['#DCD8F3', '#B9B0EE'];
    const bar = (x, y, w, f, extra) => `<rect x="${x}" y="${y}" width="${w}" height="96" rx="48" fill="${f}"${extra || ''}/>`;
    return bar(210, 470, 460, lo[0]) + bar(150, 330, 500, lo[1]) + bar(90, 190, 540, `url(#${id})`) +
      `<circle cx="582" cy="238" r="22" fill="${bg}"/>`;
  }
};

function lockup(key, dark, tag) {
  const bg = dark ? '#061235' : '#FFFFFF', id = 'g' + key + (dark ? 'd' : 'l');
  let w = word; if (dark) { w = w.replace(/#061235/g, '#FFFFFF'); }
  const h = tag ? 730 : 640, y0 = tag ? 80 : 80;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="40 ${y0} 2040 ${h - 60}" role="img" aria-label="repo.io${tag ? ' — Trusted Layer' : ''}"><title>repo.io</title>` +
    `<defs>${grad(id)}</defs>${C[key](id, bg, dark)}${w}${tag ? tagline(dark ? '#AEB6D9' : TAG) : ''}</svg>`;
}
function markOnly(key, tile) {
  const id = 'gm' + key, bg = tile || '#FFFFFF';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="45 70 680 680" role="img" aria-label="repo.io"><title>repo.io</title><defs>${grad(id)}</defs>` +
    (tile ? `<rect x="45" y="70" width="680" height="680" rx="150" fill="${tile}"/>` : '') + C[key](id, bg, tile === '#061235') + `</svg>`;
}
for (const k of ['A', 'B', 'C']) {
  fs.writeFileSync(path.join(OUT, `concept-${k}-logo.svg`), lockup(k, false, false));
  fs.writeFileSync(path.join(OUT, `concept-${k}-logo-tagline.svg`), lockup(k, false, true));
  fs.writeFileSync(path.join(OUT, `concept-${k}-logo-on-dark.svg`), lockup(k, true, true));
  fs.writeFileSync(path.join(OUT, `concept-${k}-mark.svg`), markOnly(k));
  fs.writeFileSync(path.join(OUT, `concept-${k}-favicon.svg`), markOnly(k, '#F2F0F8'));
}
console.log('ok');
