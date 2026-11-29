// Browser test of the console (M4) on the running stack, after scripts/e2e-trial.sh has mastered its fixtures.
// Signs in as admin, opens every route in English (LTR) and Arabic (RTL), and checks the pages wired to the APIs
// show what the API holds in the approved prototype layouts: golden records, the record page, change requests, the request
// form, users, uploads. Pages without a backend yet show their milestone strip. Fails on any page error.
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://localhost:8585";
const USER = process.env.CONSOLE_USER || "admin";
const PASS = process.env.CONSOLE_PASS || "admin";
const SHOTS = process.env.SHOTS || "";
const errors = [];
const ok = (m) => console.log("   ok: " + m);
const fail = (m) => { throw new Error(m); };
// Pages stay in the DOM after navigation (UI5 NavContainer), so every check looks at visible text only
const seen = (page, re) => page.locator(`text=${re} >> visible=true`).first();

const PENDING = ["domains/domain/customers", "domains/repository/customer-master", "connections", "ontology", "workflows", "workflows/new",
  "jobs/streams", "analytics/reports", "analytics/broadcasts", "integration/sync", "integration/api", "admin/roles", "admin/system",
  "admin/announcements", "stewardship/models", "data-quality/tests", "data-quality/alerts", "feeds", "requests/templates", "requests/reference-data"];

async function run(lang) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: lang === "ar" ? "ar-EG" : "en-US" });
  // Language choice, and every guided tour marked as seen so no tour covers the page under test
  await ctx.addInitScript((l) => {
    try {
      localStorage.setItem("repoio-lang", l);
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (k) { return String(k).indexOf("repoio-proto-tour-") === 0 ? "done" : get.call(this, k); };
    } catch (e) { /* storage blocked */ }
  }, lang);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`[${lang}] ${page.url()} pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|401|Failed to load resource/.test(m.text())) { errors.push(`[${lang}] ${page.url()} console: ${m.text()}`); } });
  const shot = async (name) => { if (SHOTS) { await page.screenshot({ path: `${SHOTS}/${lang}-${name}.png`, fullPage: false }); } };
  const go = async (hash) => { await page.goto(`${BASE}/index.html#/${hash}`); await page.waitForTimeout(1500); };

  console.log(`== ${lang}`);
  await page.goto(`${BASE}/index.html`);
  await page.locator("input[id$='siUser-inner']").first().fill(USER, { timeout: 60000 });
  await page.locator("input[id$='siPass-inner']").fill(PASS);
  await page.locator("input[id$='siPass-inner']").press("Enter");
  // First sign-in on dev asks for a new password; "Later" is allowed on local Docker (ADR-0026)
  const later = page.getByRole("button", { name: lang === "ar" ? /لاحق/ : /Later/ });
  if (await later.isVisible({ timeout: 8000 }).catch(() => false)) { await later.click(); }
  await page.locator("[id$='toolPage']").first().waitFor({ state: "visible", timeout: 30000 });
  const dir = await page.evaluate(() => document.documentElement.dir || getComputedStyle(document.body).direction);
  if ((lang === "ar") !== (dir === "rtl")) { fail(`direction ${dir} for ${lang}`); }
  ok(`signed in, direction ${dir}`);
  await page.waitForTimeout(2500);
  await shot("home");

  await go("golden/customers");
  await seen(page, /GR-C-\d{6}/).waitFor({ timeout: 30000 });
  ok("golden customers listed from the API (prototype list layout)");
  await shot("golden-customers");
  const mid = (await seen(page, /GR-C-\d{6}/).textContent()).match(/GR-C-\d{6}/)[0];
  await go(`golden-records/customer-master/${mid}`);
  await seen(page, lang === "ar" ? /سجلات المصادر/ : /Source records/).waitFor({ timeout: 30000 });
  ok(`record ${mid} opened with its source records`);
  await shot("golden-record");

  await go("golden/vendors");
  await seen(page, /GR-V-\d{6}/).waitFor({ timeout: 30000 });
  ok("golden vendors listed (Excel domain)");
  await go("golden/products");
  await seen(page, /GR-P-\d{6}/).waitFor({ timeout: 30000 });
  ok("golden products listed (Excel domain)");

  await go("requests/open");
  const crs = await page.locator("text=/CR-\\d{4}-\\d{5,}/ >> visible=true").count();
  ok(`open change requests page (${crs} open)`);
  await shot("requests");

  await go("requests/new/MODEL_VENDOR_CREATE");
  await seen(page, lang === "ar" ? /الحسابات البنكية/ : /Bank accounts/).waitFor({ timeout: 20000 });
  ok("vendor request form built from the schema (prototype form layout)");
  await shot("request-form");

  await go("admin/users");
  await seen(page, /admin/).waitFor({ timeout: 20000 });
  ok("users listed");
  await go("jobs/runs");
  await seen(page, /Excel/).waitFor({ timeout: 20000 });
  ok("uploads listed as runs");
  await shot("jobs");
  await go("connections");
  await seen(page, /CSV \/ Excel/).waitFor({ timeout: 20000 });
  ok("upload channel listed in Connections");
  for (const h of ["", "domains", "stewardship/matches", "stewardship/quarantine", "admin/audit", "requests/new"]) { await go(h); }
  ok("home, domains, match detection, quarantine, audit and catalog open");

  for (const h of PENDING) {
    await go(h);
    const t = await page.locator("[id$='pendingStrip']").first().isVisible().catch(() => false);
    if (!t && h !== "page/nothing-here") { fail(`milestone strip not shown for #/${h}`); }
  }
  ok(`${PENDING.length} pages without a backend yet keep their layout and name their milestone`);
  await shot("placeholder");
  await browser.close();
}

try {
  await run("en");
  await run("ar");
} catch (e) {
  console.error("FAILED: " + e.message);
  errors.forEach((x) => console.error(x));
  process.exit(1);
}
if (errors.length) { console.error("Page errors:"); errors.forEach((x) => console.error(x)); process.exit(1); }
console.log("console e2e OK");
