// Renders diagrams.html to docs/readme/{architecture,mastering,governed-change}.webp
// and copies them to docs/site/assets/img/.
// Run from a folder with @fontsource/outfit@5.1.0, @fontsource/inter@5.1.0 and
// lucide-static@0.460.0 installed:  node <repo>/docs/readme/render.js <repo>
// Needs Playwright and ImageMagick (convert) on the PATH.
const fs = require('fs'), path = require('path'), {execFileSync} = require('child_process');
const {chromium} = require('playwright');
const repo = path.resolve(process.argv[2] || '.');
const work = process.cwd();
const icons = {};
const dir = path.join(work, 'node_modules/lucide-static/icons');
for (const f of fs.readdirSync(dir)) icons[f.replace('.svg', '')] = fs.readFileSync(path.join(dir, f), 'utf8');
fs.mkdirSync(path.join(work, 'logo'), {recursive: true});
for (const f of ['mark.svg', 'app-icon.svg', 'logo-on-dark.svg']) fs.copyFileSync(path.join(repo, 'docs/brand/logo', f), path.join(work, 'logo', f));
const html = fs.readFileSync(path.join(repo, 'docs/readme/diagrams.html'), 'utf8')
  .replace('<script>', `<script>window.ICONS=${JSON.stringify(icons)};</script><script>`);
fs.mkdirSync(path.join(work, 'assets'), {recursive: true});
fs.cpSync(path.join(repo, 'docs/readme/assets'), path.join(work, 'assets'), {recursive: true});
fs.writeFileSync(path.join(work, 'diagrams.html'), html);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({viewport: {width: 1700, height: 1000}, deviceScaleFactor: 2});
  await p.goto('file://' + path.join(work, 'diagrams.html'));
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(400);
  // The architecture diagram is drawn by architecture.py (render-architecture.js); the #arch board is kept for reference only.
  for (const [id, name] of [['master', 'mastering-funnel'], ['change', 'governed-path'], ['collab', 'collaboration-orbit'], ['sap', 'sap-two-way'], ['iceberg', 'built-on-iceberg-v3'], ['icev3', 'iceberg-v3-speed'], ['conn', 'connections']]) {
    const png = path.join(work, name + '.png');
    await p.locator('#' + id).screenshot({path: png, omitBackground: true});
    const out = path.join(repo, 'docs/readme', name + '.webp');
    execFileSync('convert', [png, '-resize', '2000x', '-quality', '90', out]);
    fs.copyFileSync(out, path.join(repo, 'docs/site/assets/img', name + '.webp'));
    console.log(out);
  }
  await b.close();
})();
