// Renders the plain block diagrams drawn by architecture.py and mcp_shield.py (SVG sources) to WebP
// for the README and copies them to docs/site/assets/img/. Needs Playwright, ImageMagick (convert)
// and the Inter font installed.
//   python3 docs/readme/architecture.py && python3 docs/readme/mcp_shield.py && node docs/readme/render-architecture.js <repo>
const path = require('path'), fs = require('fs'), os = require('os'), {execFileSync} = require('child_process');
const {chromium} = require('playwright');
const repo = path.resolve(process.argv[2] || '.');
(async () => {
  const b = await chromium.launch();
  for (const name of ['architecture', 'mcp-shield']) {
    const svg = path.join(repo, 'docs/readme', name + '.svg');
    const [, w, h] = fs.readFileSync(svg, 'utf8').match(/width="(\d+)" height="(\d+)"/);
    const p = await b.newPage({viewport: {width: +w, height: +h}, deviceScaleFactor: 2});
    await p.goto('file://' + svg);
    await p.waitForTimeout(300);
    const png = path.join(os.tmpdir(), 'repoio-' + name + '.png');
    await p.screenshot({path: png});
    await p.close();
    const out = path.join(repo, 'docs/readme', name + '.webp');
    execFileSync('convert', [png, '-resize', '2000x', '-quality', '90', out]);
    fs.copyFileSync(out, path.join(repo, 'docs/site/assets/img', name + '.webp'));
    console.log(out);
  }
  await b.close();
})();
