// A new platform with nothing in it (openspec/changes/console-empty-system): signs in as admin and opens every route of the
// manifest, at once after sign-in. Fails on a page error, on an error a page caught and turned into a general message, on
// an error box, and on a page that shows the administrator without a role.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const BASE = process.env.BASE || "http://localhost:8585";
const SHOTS = process.env.SHOTS || "";
const manifest = JSON.parse(readFileSync(new URL("../../../repoio-ui/console/webapp/manifest.json", import.meta.url), "utf8"));
const FILL = { domain: "customer", repo: "none", source: "excel", schema: "raw", table: "customer", id: "new", runId: "none", key: "none" };
const ROUTES = manifest["sap.ui5"].routing.routes.map((r) => [r.name,
  r.pattern.replace(/:[^:]*:/g, "").replace(/\{(\w+)\}/g, (_, k) => FILL[k] || "none").replace(/\/$/, "")]);

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" })).newPage();
await page.addInitScript(() => {
  localStorage.setItem("repoio-lang", "en");
  const get = Storage.prototype.getItem;
  Storage.prototype.getItem = function (k) { return String(k).indexOf("repoio-proto-tour-") === 0 ? "done" : get.call(this, k); };
  // a TypeError a page catches reads as "the platform did not accept the request": kept here, so it is seen
  window.__caught = [];
  const own = Promise.prototype.catch;
  Promise.prototype.catch = function (fn) {
    return own.call(this, typeof fn !== "function" ? fn : function (e) {
      if (e instanceof TypeError || e instanceof ReferenceError) { window.__caught.push(String(e.stack).split("\n").slice(0, 3).join(" < ")); }
      return fn.call(this, e);
    });
  };
});
let errors = [];
page.on("pageerror", (e) => errors.push(`page error: ${e.stack || e.message}`));

await page.goto(`${BASE}/index.html`);
await page.locator("input[id$='siUser-inner']").first().fill(process.env.CONSOLE_USER || "admin", { timeout: 60000 });
await page.locator("input[id$='siPass-inner']").fill(process.env.CONSOLE_PASS || "admin");
await page.locator("input[id$='siPass-inner']").press("Enter");
const later = page.getByRole("button", { name: /Later/ });
if (await later.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
  await page.waitForTimeout(2500);  // the first page being placed must not close it
  if (!(await later.isVisible())) { console.log("FAILED: the first page closed the password dialog"); process.exit(1); }
  await later.click();
}
await page.locator("[id$='toolPage']").first().waitFor({ state: "visible", timeout: 30000 });

const failed = [];
const open = async (name, hash) => {
  await page.evaluate((h) => { window.location.hash = "#/" + h; }, hash);
  await page.waitForTimeout(2000);
  const caught = await page.evaluate(() => window.__caught.splice(0));
  const boxes = await page.locator(".sapMMessageBoxError >> visible=true").allInnerTexts();
  const found = errors.concat(caught.map((c) => `caught: ${c}`), boxes.map((b) => `error box: ${b.replace(/\s+/g, " ")}`));
  if (await page.locator("text=Needs the Data steward role >> visible=true").count()) { found.push("the administrator is shown without the steward role"); }
  errors = [];
  if (found.length) {
    failed.push(name);
    console.log(`FAILED ${name} (/${hash})\n   ${[...new Set(found)].join("\n   ")}`);
    if (SHOTS) { await page.screenshot({ path: `${SHOTS}/empty-${name}.png` }); }
    await page.keyboard.press("Escape");
  }
};
await open("dqTests", "data-quality/tests");  // first: it depends on the roles
for (const [name, hash] of ROUTES) { await open(name, hash); }
await browser.close();
if (failed.length) { process.exit(1); }
console.log(`   ok: ${ROUTES.length} pages open on an empty platform right after sign-in`);
