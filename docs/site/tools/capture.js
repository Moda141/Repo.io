/* Capture annotated console screenshots for the docs (docs/site/screens.json).
 *
 *   node docs/site/tools/capture.js http://localhost:8097/repoio-console.html [slug ...]
 *
 * Serve a self-contained build of the console first (see the console README),
 * with JavaScript and JSON sent as UTF-8. Each screen opens in English at
 * 1600x1000; every highlight gets a numbered outline drawn in the page, then
 * the screenshot is saved to assets/img/screens/<slug>.png (2x). build.py
 * converts nothing: run tools/to-webp.py afterwards.
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const HERE = path.resolve(__dirname, "..");
const URL = process.argv[2];
const only = process.argv.slice(3);
const screens = JSON.parse(fs.readFileSync(path.join(HERE, "screens.json"), "utf8")).filter(s => !only.length || only.includes(s.slug));
const OUT = path.join(HERE, "assets", "img", "screens");
const CLS = { btn: ".sapMBtn,.sapMMenuBtn", seg: ".sapMSegBBtn", tab: ".sapMITBFilter", sf: ".sapMSF", slt: ".sapMSlt", sw: ".sapMSwt", lnk: ".sapMLnk", menu: ".sapMMenuBtn", vf: ".repoioAlpVf", tag: ".sapMGenericTag" };

async function locate(page, hl) {
  return page.evaluate(({ hl, sel }) => {
    const norm = s => (s || "").trim().replace(/\s+/g, " ");
    const vis = e => { const b = e.getBoundingClientRect(); return b.width > 4 && b.height > 4 && b.top < 1000 && b.bottom > 0 && b.left < 1600 && getComputedStyle(e).visibility !== "hidden"; };
    const all = Array.from(document.querySelectorAll(sel)).filter(e => vis(e) && !e.closest(".sapTntToolHeader") && !e.closest(".sapTntSideNavigation") && !e.closest(".repoioDocsMark"));
    const hit = all.filter(e => !hl.t || norm(e.innerText).slice(0, 40) === hl.t || norm(e.innerText) === hl.t || (hl.p && norm(e.innerText).startsWith(hl.t)) || e.getAttribute("title") === hl.t || e.getAttribute("aria-label") === hl.t);
    const e = hit[hl.i || 0];
    if (!e) { return null; }
    const b = e.getBoundingClientRect();
    return { x: b.left, y: b.top, w: b.width, h: b.height };
  }, { hl, sel: CLS[hl.c || "btn"] });
}

/* Hide the prototype's own labels ("Prototype · sample data", planned-status badges) so the docs show the product. */
async function clean(page) {
  await page.evaluate(() => {
    const rx = /prototype|sample data|sample statistics|^planned\b|\bplanned\s*·?\s*M\d/i;
    document.querySelectorAll(".sapMObjStatus,.sapMText,.sapMLabel,.sapMObjectStatus,.sapMTB *,.sapTntToolHeader *,.sapMMsgStrip").forEach(e => {
      if (e.children.length > 3) { return; }
      const t = (e.innerText || "").trim();
      if (t && t.length < 160 && rx.test(t)) {
        const box = e.closest(".sapMMsgStrip") || e.closest(".sapMObjStatus") || e;
        box.style.visibility = "hidden";
      }
    });
  });
}

async function mark(page, boxes) {
  await page.evaluate(boxes => {
    document.querySelectorAll(".repoioDocsMark").forEach(e => e.remove());
    boxes.forEach((b, i) => {
      if (!b) { return; }
      const pad = 4, o = document.createElement("div");
      o.className = "repoioDocsMark";
      o.style.cssText = `position:fixed;z-index:2147483646;left:${b.x - pad}px;top:${b.y - pad}px;width:${b.w + pad * 2}px;height:${b.h + pad * 2}px;border:2.5px solid #7C3AED;border-radius:9px;box-shadow:0 0 0 4px rgba(124,58,237,.18);pointer-events:none`;
      const n = document.createElement("div");
      n.className = "repoioDocsMark";
      const nx = Math.max(2, b.x - pad - 13), ny = Math.max(2, b.y - pad - 13);
      n.style.cssText = `position:fixed;z-index:2147483647;left:${nx}px;top:${ny}px;width:24px;height:24px;border-radius:50%;background:#7C3AED;color:#fff;font:700 13px/24px Arial,sans-serif;text-align:center;box-shadow:0 2px 6px rgba(6,18,53,.35);pointer-events:none`;
      n.textContent = String(i + 1);
      document.body.appendChild(o); document.body.appendChild(n);
    });
  }, boxes);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => { try { localStorage.setItem("repoio-lang", "en"); localStorage.setItem("repoio-tour-platform", "1"); } catch (e) { /* ignore */ } });
  const page = await ctx.newPage();
  await page.goto(URL + "#/"); await page.waitForTimeout(7000); await page.keyboard.press("Escape");
  const report = {};
  for (const s of screens) {
    await page.evaluate(h => { location.hash = h; }, s.route); await page.waitForTimeout(3200);
    await page.keyboard.press("Escape"); await page.waitForTimeout(400);
    for (const a of s.pre || []) {
      if (a.seg) { await page.locator(".sapMSegBBtn").filter({ hasText: a.seg }).first().click(); }
      if (a.card) { await page.locator(".rfCard").filter({ hasText: a.card }).first().click(); }
      await page.waitForTimeout(1200);
    }
    await clean(page);
    const boxes = [];
    for (const hl of s.highlights) { boxes.push(await locate(page, hl)); }
    await mark(page, boxes);
    await page.screenshot({ path: path.join(OUT, s.slug + ".png") });
    await page.evaluate(() => document.querySelectorAll(".repoioDocsMark").forEach(e => e.remove()));
    report[s.slug] = s.highlights.map((h, i) => boxes[i] ? "ok" : "MISSING " + h.n);
    console.log(s.slug, report[s.slug].filter(x => x !== "ok").join(", ") || "ok");
  }
  await browser.close();
})();
