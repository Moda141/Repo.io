// Browser test of the console (M4) on the running stack, after scripts/e2e-trial.sh has mastered its fixtures.
// Signs in as admin, opens every route in English (LTR) and Arabic (RTL), and checks the pages wired to the APIs
// show what the API holds: golden records, the record page, change requests, users, uploads. Fails on any page error.
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://localhost:8585";
const USER = process.env.CONSOLE_USER || "admin";
const PASS = process.env.CONSOLE_PASS || "admin";
const SHOTS = process.env.SHOTS || "";
const errors = [];
const ok = (m) => console.log("   ok: " + m);
const fail = (m) => { throw new Error(m); };

const PENDING = ["domains/domain/customer", "domains/repository/customer-master", "connections", "ontology", "workflows", "workflows/new",
  "jobs/streams", "analytics/reports", "analytics/broadcasts", "integration/sync", "integration/api", "admin/roles", "admin/system",
  "admin/announcements", "admin/audit", "stewardship/models", "stewardship/matches", "stewardship/quarantine", "data-quality/tests",
  "data-quality/alerts", "feeds", "requests/templates", "requests/reference-data", "page/nothing-here"];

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
  await page.getByText(/GR-C-\d{6}/).first().waitFor({ timeout: 30000 });
  ok("golden customers listed from the API");
  await shot("golden-customers");
  await page.getByText(/GR-C-\d{6}/).first().click();
  await page.waitForURL(/golden-records\/customers\/GR-C-/, { timeout: 15000 });
  await page.getByText(lang === "ar" ? "المصادر" : "Sources").first().waitFor({ timeout: 20000 });
  ok("customer record page opened");
  await shot("golden-record");

  await go("golden/vendors");
  await page.getByText(/GR-V-\d{6}/).first().waitFor({ timeout: 30000 });
  ok("golden vendors listed (Excel domain)");
  await go("golden/products");
  await page.getByText(/GR-P-\d{6}/).first().waitFor({ timeout: 30000 });
  ok("golden products listed (Excel domain)");

  await go("requests/open");
  await page.getByText(/CR-\d{4}-\d{5,}/).first().waitFor({ timeout: 20000 });
  ok("change requests listed");
  await page.getByText(/CR-\d{4}-\d{5,}/).first().click();
  await page.waitForURL(/requests\/cr\//, { timeout: 15000 });
  await page.getByText(lang === "ar" ? "ما الذي سيتغير" : "What changes").first().waitFor({ timeout: 20000 });
  ok("request page opened");
  await shot("request");

  await go("requests/new/vendor?type=Create");
  await page.getByText(lang === "ar" ? "الحسابات البنكية" : "Bank accounts").first().waitFor({ timeout: 20000 });
  ok("vendor request form built from the schema");
  await shot("request-form");

  await go("admin/users");
  await page.getByText("admin", { exact: true }).first().waitFor({ timeout: 20000 });
  ok("users listed");
  await go("jobs/runs");
  await page.getByText("excel-vendors-trial.csv").first().waitFor({ timeout: 20000 });
  ok("uploads listed");
  await go("requests/new");
  await go("domains");
  await page.getByText("vendor-master").first().waitFor({ timeout: 20000 });
  ok("repositories listed");

  for (const h of PENDING) {
    await go(h);
    const t = await page.locator(".sapMIllustratedMessage").first().isVisible().catch(() => false);
    if (!t) { fail(`placeholder not shown for #/${h}`); }
  }
  ok(`${PENDING.length} pending routes show the milestone placeholder`);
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
