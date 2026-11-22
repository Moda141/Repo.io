// Run from a folder with opentype.js@1.3.4 and @fontsource/outfit@5.1.0 installed: node gen-logo.js <outDir>
// The wordmark is Outfit Bold (SIL OFL 1.1) outlined to paths, so the SVGs need no font at runtime.
// Vector redraw of the repo.io logo from the brand sheet: mark (two pills) + wordmark (Outfit, outlined to paths).
const opentype = require('opentype.js'), fs = require('fs'), path = require('path');
const FONT = process.env.FONT || 'outfit', W = process.env.W || '700';
const fontFile = FONT === 'outfit' ? `node_modules/@fontsource/outfit/files/outfit-latin-${W}-normal.woff` : `node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-${W}-normal.woff`;
const font = opentype.loadSync(path.join(__dirname, fontFile));
const C = { ink: '#0A1A33', violet: '#7C3AED', lavender: '#A855F7', blue: '#2E5BFF', mist: '#F2F0F8', white: '#FFFFFF' };
const OUT = process.argv[2] || path.join(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });

/* Rounded parallelogram: centre c, half long-axis vector u, half short-axis vector v, corner radius r (all in the
   6x-zoom coordinate space of the brand-sheet mark, where the mark spans about x 20..712, y 18..660). */
function para(c, u, v, r, fill) {
  const P = [[c[0] + u[0] - v[0], c[1] + u[1] - v[1]], [c[0] + u[0] + v[0], c[1] + u[1] + v[1]], [c[0] - u[0] + v[0], c[1] - u[1] + v[1]], [c[0] - u[0] - v[0], c[1] - u[1] - v[1]]];
  const toward = (a, b, d) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [a[0] + dx / l * d, a[1] + dy / l * d]; };
  let d = '';
  P.forEach((p, i) => {
    const a = P[(i + 3) % 4], b = P[(i + 1) % 4], s1 = toward(p, a, r), s2 = toward(p, b, r);
    d += (i ? ' L' : 'M') + s1.map(n => n.toFixed(1)).join(' ') + ' Q' + p.map(n => n.toFixed(1)).join(' ') + ' ' + s2.map(n => n.toFixed(1)).join(' ');
  });
  return `<path d="${d} Z" fill="${fill}"/>`;
}
function defs(id) {
  return `<defs>
  <linearGradient id="${id}a" x1="0" y1="0.3" x2="1" y2="0.7"><stop offset="0" stop-color="#A95FF7"/><stop offset="1" stop-color="${C.violet}"/></linearGradient>
  <linearGradient id="${id}b" x1="0.85" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="#4631E3"/><stop offset="0.5" stop-color="#4442EE"/><stop offset="1" stop-color="${C.blue}"/></linearGradient>
</defs>`;
}
const ang = a => [Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180)];
const LONG = ang(-37.5), SHORT = ang(40);
const sc = (v, k) => [v[0] * k, v[1] * k];
// Mark box: x 20..712, y 18..662
function mark(id) {
  return para([262, 222], sc(LONG, 212), sc(SHORT, 116), 50, `url(#${id}a)`) +
         para([412, 426], sc(LONG, 272), sc(SHORT, 118), 54, `url(#${id}b)`);
}
function wordmark(x, baseline, xh, inkColor) {
  const size = xh / (font.tables.os2.sxHeight / font.unitsPerEm);
  let out = '', cx = x;
  const parts = [['repo', inkColor], ['.', C.violet], ['io', inkColor]];
  for (const [t, col] of parts) {
    const p = font.getPath(t, cx, baseline, size, { kerning: true });
    out += `<path d="${p.toPathData(2)}" fill="${col}"/>`;
    cx += font.getAdvanceWidth(t, size, { kerning: true });
  }
  return { svg: out, end: cx };
}

function lockup(name, inkColor, bg) {
  const w = wordmark(880, 460, 250, inkColor);
  const x0 = 0, y0 = 0, x1 = Math.ceil(w.end + 40), y1 = 680;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" width="${x1 - x0}" height="${y1 - y0}" role="img" aria-label="repo.io">
<title>repo.io</title>${defs(name)}${bg ? `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="${bg}"/>` : ''}
${mark(name)}
${w.svg}
</svg>`;
  fs.writeFileSync(path.join(OUT, name + '.svg'), svg);
}
lockup('logo', C.ink);
lockup('logo-on-dark', C.white);
// Mark only (transparent), app icon (rounded dark tile), favicon (rounded mist tile)
const markOnly = (name, tile, tileFill) => {
  const pad = tile ? 150 : 20, cx = 366, cy = 340, s = 700 + 2 * pad, bx = cx - s / 2, by = cy - s / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bx} ${by} ${s} ${s}" width="512" height="512" role="img" aria-label="repo.io">
<title>repo.io</title>${defs(name)}${tile ? `<rect x="${bx}" y="${by}" width="${s}" height="${s}" rx="${s * 0.22}" fill="${tileFill}"/>` : ''}
${mark(name)}
</svg>`;
  fs.writeFileSync(path.join(OUT, name + '.svg'), svg);
};
markOnly('mark', false);
markOnly('app-icon', true, C.ink);
markOnly('favicon', true, C.mist);
console.log('written', fs.readdirSync(OUT));
