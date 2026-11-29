// Renders docs/readme/architecture.svg (from architecture.py) to docs/readme/architecture.webp
// and copies it to docs/site/assets/img/. Needs Playwright, ImageMagick (convert) and the Inter font installed.
//   python3 docs/readme/architecture.py && node docs/readme/render-architecture.js <repo>
const path = require('path'), fs = require('fs'), {execFileSync} = require('child_process');
const {chromium} = require('playwright');
const repo = path.resolve(process.argv[2] || '.');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({viewport: {width: 1600, height: 1100}, deviceScaleFactor: 2});
  await p.goto('file://' + path.join(repo, 'docs/readme/architecture.svg'));
  await p.waitForTimeout(300);
  const png = path.join(require('os').tmpdir(), 'repoio-architecture.png');
  await p.screenshot({path: png});
  await b.close();
  const out = path.join(repo, 'docs/readme/architecture.webp');
  execFileSync('convert', [png, '-resize', '2000x', '-quality', '90', out]);
  fs.copyFileSync(out, path.join(repo, 'docs/site/assets/img/architecture.webp'));
  console.log(out);
})();
