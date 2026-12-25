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
// openspec/changes/opaque-console-links §3: no name, phone or e-mail in an address the servers log
const PERSONAL = /[?&](q|eq|like)=[^&]/;
const inAddress = [];
const ok = (m) => console.log("   ok: " + m);
const fail = (m) => { throw new Error(m); };
// Pages stay in the DOM after navigation (UI5 NavContainer), so every check looks at visible text only
const seen = (page, re) => page.locator(`text=${re} >> visible=true`).first();

const PENDING = ["connections", "workflows", "workflows/new",
  "analytics/reports", "analytics/broadcasts", "integration/api",
  "data-quality/alerts"];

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
  page.on("request", (r) => { if (/\/(api|ingest)\//.test(r.url()) && PERSONAL.test(r.url())) { inAddress.push(new URL(r.url()).pathname); } });
  page.on("pageerror", (e) => errors.push(`[${lang}] ${page.url()} pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|401|Failed to load resource/.test(m.text())) { errors.push(`[${lang}] ${page.url()} console: ${m.text()}`); } });
  const shot = async (name) => { if (SHOTS) { await page.screenshot({ path: `${SHOTS}/${lang}-${name}.png`, fullPage: false }); } };
  const go = async (hash) => { await page.goto(`${BASE}/index.html#/${hash}`); await page.waitForTimeout(1500); };

  console.log(`== ${lang}`);
  await page.goto(`${BASE}/index.html`);
  await page.locator("input[id$='siUser-inner']").first().waitFor({ timeout: 60000 });
  // The sign-in language list opens (trial feedback: it did not)
  await page.locator("[id$='siLang']").first().click();
  await page.locator(".sapMSelectList li >> visible=true").first().waitFor({ timeout: 10000 });
  await page.keyboard.press("Escape");
  ok("sign-in language list opens");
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
  await seen(page, /GR-C-\d{6,}/).waitFor({ timeout: 30000 });
  ok("golden customers listed from the API (prototype list layout)");
  await page.locator(".repoioRtCell .sapMRI >> visible=true").first().waitFor({ timeout: 20000 });
  ok("the listed records carry their stars");
  await shot("golden-customers");
  const mid = (await seen(page, /GR-C-\d{6,}/).textContent()).match(/GR-C-\d{6,}/)[0];
  await go(`golden-records/customer-master/${mid}`);
  await seen(page, lang === "ar" ? /سجلات المصادر/ : /Source records/).waitFor({ timeout: 30000 });
  ok(`record ${mid} opened with its source records`);
  await shot("golden-record");
  // ADR-0032: the address bar shows the page and a key, never the record; the link opens it for another session
  await page.waitForTimeout(1000);
  const link = page.url();
  if (/GR-C-|customer-master/.test(decodeURIComponent(link.split("#")[1] || ""))) { fail(`the address bar shows the record: ${link}`); }
  if (!/\?s=[A-Z2-7]{26}$/.test(link)) { fail(`the record's link has no key: ${link}`); }
  const second = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: await ctx.storageState() });
  // the other pages are built in the background, slowly here, so the record page's own copy is always built after the
  // record is on screen: it used to clear it (2026-12-22)
  await second.addInitScript(() => { window.requestIdleCallback = (fn) => setTimeout(fn, 900); });
  const other = await second.newPage();
  await other.goto(link);
  await seen(other, new RegExp(mid)).waitFor({ timeout: 60000 });
  await other.waitForFunction(() => {
    const E = sap.ui.require("sap/ui/core/Element");
    return !!(E && E.registry.filter((e) => /---goldenRecord$/.test(e.getId())).length);
  }, null, { timeout: 60000 });
  await other.waitForTimeout(500);
  if (!(await seen(other, new RegExp(mid)).isVisible())) { fail(`record ${mid} went blank once the other pages were built`); }
  await second.close();
  ok(`record link is opaque (${link.split("#")[1]}) and opens ${mid} in another session`);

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

  // the list and template scripts/e2e-trial.sh published (step 27): nothing ships with the platform
  const word = (en, ar) => (lang === "ar" ? ar : en);
  await go("requests/reference-data");
  await seen(page, word(/Governorates/, /المحافظات/)).waitFor({ timeout: 20000 });
  if (!(await page.getByRole("button", { name: word(/New list/, /قائمة جديدة/) }).first().isEnabled())) { fail("New list is not offered to a steward"); }
  await go("requests/templates");
  await seen(page, word(/New customer/, /عميل جديد/)).first().click();
  await seen(page, word(/Values from|Compare on/, /القيم من|المقارنة على|قارن/)).waitFor({ timeout: 20000 }).catch(() => fail("the studio did not open the template"));
  ok("reference list, template list and studio show what was published");
  await shot("template-studio");
  await go("requests/new/TPL_CUSTOMER_CREATE");
  await seen(page, word(/Governorate/, /المحافظة/)).waitFor({ timeout: 20000 });
  ok("the request form is built from the published template");
  await shot("request-form");

  await go("admin/users");
  await seen(page, /admin/).waitFor({ timeout: 20000 });
  if (await page.getByText("Repo.io", { exact: true }).locator("visible=true").count()) { fail("the platform's own account is listed as a user"); }
  ok("users listed");
  // the cycle of a user (openspec/changes/user-lifecycle): created with a role, found with it after a reload, in the quick view
  const mail = `cycle.${Date.now()}@example.com`;
  await page.getByRole("button", { name: word(/^Create user$/, /^إنشاء مستخدم$/) }).first().click();
  const form = page.getByRole("dialog").last(), boxes = form.locator("input >> visible=true");
  // open means UI5 says so: until then the dialog gives its first field the focus, and a list opened before that closes again
  await page.waitForFunction(() => sap.ui.require("sap/m/InstanceManager")?.getOpenDialogs().some((d) => d.oPopup?.getOpenState() === "OPEN"), null, { timeout: 20000 });
  await page.waitForTimeout(500);
  await boxes.nth(1).fill("Cycle Test");
  await boxes.nth(2).fill(mail.slice(0, 19));
  await boxes.nth(3).fill(mail);
  await form.locator(".sapMMultiComboBox .sapUiIcon").last().click();
  await page.locator(".sapMPopover li >> visible=true").filter({ hasText: word(/Requester/, /مقدم طلبات/) }).first().click();
  await boxes.nth(1).click();
  await form.getByRole("button", { name: word(/^Create$/, /^إنشاء$/) }).click();
  await seen(page, word(/Temporary password/, /كلمة مرور مؤقتة/)).first().waitFor({ timeout: 20000 });
  await page.reload();
  await page.locator("[id$='toolPage']").first().waitFor({ state: "visible", timeout: 30000 });
  await go("admin/users");
  await seen(page, mail).first().waitFor({ timeout: 20000 });
  await page.locator(".repoioUmName >> visible=true").filter({ hasText: "Cycle Test" }).first().click();
  const card = page.locator(".repoioUq >> visible=true");
  await card.filter({ hasText: word(/Requester/, /مقدم طلبات/) }).waitFor({ timeout: 10000 });
  ok("a user is created with a role, and the quick view shows it");
  await shot("user-quick-view");
  await page.keyboard.press("Escape");
  // the same quick view wherever a person is named (openspec/changes/person-quick-view)
  for (const h of ["domains/repository/customer-master", "admin/audit"]) {
    await go(h);
    await page.locator(".repoioPerson:not(.repoioPersonUnknown):visible").first().click({ timeout: 20000 });
    await card.first().waitFor({ timeout: 10000 });
    await page.keyboard.press("Escape");
    await card.first().waitFor({ state: "hidden", timeout: 10000 });
    // the pointer still rests on the name: the card stays closed
    await page.waitForTimeout(1200);
    if (await card.count()) throw new Error(`the quick view opened again on its own on ${h}`);
  }
  ok("an owner and an actor of the audit log open the same quick view");
  await go("jobs/runs");
  // The Run now of the trial fails in CI (no C4C tenant): the failed pull is listed all the same
  // (openspec/changes/raw-before-repository)
  await seen(page, /C4C/).waitFor({ timeout: 20000 });
  ok("the failed C4C pull run is listed");
  await shot("jobs");
  // the vendors' own folder: the list draws the rows on screen, and newer runs of other domains come first
  await page.locator(".repoioJrFolders li >> visible=true").filter({ hasText: word(/Vendor/, /مورد/) }).first().click({ timeout: 20000 });
  await seen(page, /Excel/).waitFor({ timeout: 20000 });
  ok("uploads listed as runs, found in their domain's folder");
  await go("connections");
  await seen(page, /CSV \/ Excel/).waitFor({ timeout: 20000 });
  ok("upload channel listed in Connections");
  // The journey the trial built through the APIs (openspec/changes/model-driven-mastering)
  await go("domains/repository/customer-master");
  await seen(page, /Customers( rules)? v\d/).waitFor({ timeout: 20000 });  // the trial ends on the rules model (step 21)
  ok("repository page shows its published model");
  await shot("repository");
  await go("stewardship/models/customer-master");
  await seen(page, lang === "ar" ? /السمات/ : /Attributes/).waitFor({ timeout: 20000 });
  ok("Models & rules lists the model with its attributes tab");
  await page.getByRole("tab", { name: lang === "ar" ? /السمات/ : /Attributes/ }).first().click();
  await seen(page, /governorate/).waitFor({ timeout: 20000 });
  await seen(page, lang === "ar" ? /مقيدة/ : /Restricted/).waitFor({ timeout: 20000 });
  ok("the repository's own attribute and an attribute's sensitivity are listed (ADR-0028)");
  await shot("models");
  await go("integration/sync");
  await seen(page, /customer-master/).waitFor({ timeout: 20000 });
  ok("Data sync lists the deployed flow");
  await shot("data-sync");
  // System configuration saves on the platform and reads back (openspec/changes/system-settings)
  await go("admin/system/backup");
  const keep = page.locator("[id$='scCopies'] input").first();
  await keep.waitFor({ state: "visible", timeout: 20000 });
  const want = lang === "ar" ? "7" : "9";
  await keep.fill(want);
  await keep.press("Tab");
  await page.getByRole("button", { name: lang === "ar" ? /^حفظ/ : /^Save/ }).first().click();
  await page.waitForTimeout(2000);
  await go("admin/audit");
  await go("admin/system/backup");
  await keep.waitFor({ state: "visible", timeout: 20000 });
  if (await keep.inputValue() !== want) { fail(`System configuration kept ${await keep.inputValue()} copies, not ${want}`); }
  ok("System configuration saves the backup setting");
  // a button whose backend is not built is never offered as if it worked (model/pages.json, later)
  await go("data-quality/alerts");
  const off = page.locator("[id$='---dqAlerts'] button >> visible=true", { hasText: word(/New/, /جديد/) }).first();
  await off.waitFor({ state: "visible", timeout: 20000 });
  if (await off.isEnabled()) { fail("Alerts offers a new rule before its backend exists"); }
  ok("a page waiting for its backend offers no action");
  // the announcement and the post of scripts/e2e-trial.sh step 28
  await go("admin/announcements");
  await seen(page, word(/E2E notice/, /إعلان تجربة/)).waitFor({ timeout: 20000 });
  await go("feeds");
  await seen(page, /E2E post/).waitFor({ timeout: 20000 });
  ok("the announcement is listed and the post is in Feeds");
  // "@" offers the people's names (openspec/changes/feed-mentions)
  const compose = page.locator(".repoioFdComposer textarea"), offered = page.locator(".repoioMention li:visible");
  await compose.click();
  await compose.pressSequentially("Hello @cyc");
  await offered.filter({ hasText: "Cycle Test" }).first().waitFor({ timeout: 20000 });
  await shot("feed-mention");
  await compose.press("Enter");
  await offered.first().waitFor({ state: "hidden", timeout: 10000 });
  if (!/^Hello @(Cycle Test|cycle\.\d+@example\.com) $/.test(await compose.inputValue())) { fail(`the name taken is not in the text: ${await compose.inputValue()}`); }
  await page.locator(".repoioFdComposer .sapMFeedInBtn button, .repoioFdComposer button[id$='-button']").first().click();
  await page.locator(".repoioFdMention:visible").filter({ hasText: "@Cycle Test" }).first().waitFor({ timeout: 20000 });
  ok("@ offers a name, takes it with Enter, and the post shows the mention");
  // the data quality test of step 29: listed with its result, and its page with the results and what it holds
  await go("data-quality/tests");
  await seen(page, word(/E2E mobile/, /موبايل مصري/)).click();
  await page.locator("[id$='---dqTest--dqtChart'] svg >> visible=true").first().waitFor({ timeout: 30000 });
  await seen(page, word(/Held now/, /محجوز الآن/)).waitFor({ timeout: 20000 });
  await shot("dq-test");
  await go("data-quality/tests/new/edit");
  await page.locator("[id$='---dqEdit--dqeCols'] li >> visible=true").nth(1).waitFor({ timeout: 30000 });
  ok("a data quality test is listed, opens with its results, and the builder shows the model's columns");
  // the top bar finds the record that step 30 of scripts/e2e-trial.sh renamed, by another spelling, and opens it
  const bar = page.locator("[id$='navSearch'] input >> visible=true").first();
  await bar.click();
  await bar.pressSequentially("اكاديميه النجوم");
  await seen(page, /أكاديمية النجوم الزاهرة/).waitFor({ timeout: 20000 });
  await shot("search");
  await bar.press("Enter");
  await page.locator("[id$='---goldenRecord'] >> visible=true").first().waitFor({ timeout: 30000 });
  ok("the top bar finds a golden record by another spelling and opens it");
  await shot("feeds");
  for (const h of ["", "domains", "stewardship/matches", "stewardship/quarantine", "admin/audit", "requests/new"]) { await go(h); }
  ok("home, domains, match detection, quarantine, audit and catalog open");

  // Pages stay still while they load: a list's table does not move once it is on screen (a strip or message that shows
  // before its value is known pushed it down, then went away), and no strip shows without its text
  for (const [h, view] of [["golden-records", "goldenRecords"], ["stewardship/quarantine", "quarantine"], ["stewardship/matches", "matches"], ["admin/users", "users"]]) {
    await page.goto(`${BASE}/index.html#/${h}`);
    // the table of the page being opened (the page leaving is still drawn for a moment), once it shows
    const grid = page.locator(`[id$='---${view}'] .sapUiTable >> visible=true`).first();
    await grid.waitFor({ timeout: 30000 });
    const top0 = (await grid.boundingBox()).y;
    await page.waitForTimeout(6000);
    const top1 = (await grid.boundingBox()).y;
    if (Math.abs(top1 - top0) > 2) { fail(`#/${h}: the table moved ${Math.round(top1 - top0)} px while the page loaded`); }
    const empty = await page.locator(".sapMMsgStrip >> visible=true").evaluateAll((els) => els.filter((e) => !(e.querySelector(".sapMMsgStripMessage") || e).innerText.trim()).length);
    if (empty) { fail(`#/${h}: ${empty} message strip(s) shown without text`); }
  }
  ok("list tables stay in place while their page loads, and no strip shows empty");

  // the streams as the mastering job reports them (openspec/changes/stream-status)
  await go("jobs/streams");
  await page.locator(".repoioStTable .repoioStName >> visible=true").first().waitFor({ timeout: 30000 }).catch(() => fail("streams: no stream listed"));
  ok("the streams are listed as the mastering job reports them");

  // the access preview of a role says what the menu of a person with it shows
  await go("admin/roles/REQUESTER");
  await page.locator(`button[title="Preview access"], button[title="معاينة الوصول"]`).first().click({ timeout: 20000 });
  await page.locator(".repoioPvList li .sapMSLITitleOnly >> visible=true").first().waitFor({ timeout: 20000 }).catch(() => fail("role preview: no page listed"));
  ok("the access preview of a role lists its pages");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  for (const h of PENDING) {
    await go(h);
    const t = await page.locator("[id$='pendingStrip']").first().isVisible().catch(() => false);
    if (!t && h !== "page/nothing-here") { fail(`milestone strip not shown for #/${h}`); }
  }
  ok(`${PENDING.length} pages without a backend yet keep their layout and name their milestone`);

  // the ontology page is one screen: a domain's records as a network (openspec/changes/ontology-helicopter-view §8)
  await go("ontology");
  await page.locator(".repoioRnet canvas >> visible=true").first().waitFor({ timeout: 30000 }).catch(() => fail("ontology: no network shown"));
  await page.waitForFunction(() => [...document.querySelectorAll(".repoioOntoHomePanel .repoioOntoKpiNum")].some((e) => e.offsetParent && /\d/.test(e.textContent)),
    null, { timeout: 30000 }).catch(() => fail("ontology: the network's figures did not come"));
  // one step at a time (§9): a domain gives way to its repositories, a repository to its records; Back returns
  const step = page.locator(".repoioOntoHomePanel li >> visible=true"), crumbs = page.locator(".repoioNetPath a >> visible=true");
  await step.first().click();
  await crumbs.nth(0).waitFor({ timeout: 15000 }).catch(() => fail("ontology: a domain pressed shows no path back"));
  await step.first().click();
  await page.locator('[id$="grpBy1"] >> visible=true').first().waitFor({ timeout: 30000 }).catch(() => fail("ontology: a repository pressed does not open"));
  await page.locator('[id$="netBack"] >> visible=true').first().click();
  await page.locator('[id$="grpBy1"]').first().waitFor({ state: "hidden", timeout: 15000 }).catch(() => fail("ontology: Back does not leave the repository"));
  ok("ontology opens on the domains, then a domain's repositories, then a repository's golden records, and back");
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
if (inAddress.length) { console.error("Search text in an address:", [...new Set(inAddress)].join(", ")); process.exit(1); }
if (errors.length) { console.error("Page errors:"); errors.forEach((x) => console.error(x)); process.exit(1); }
console.log("console e2e OK");
