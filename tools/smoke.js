#!/usr/bin/env node
// Smoke test against a running preview (tools/preview_server.py).
//   node tools/smoke.js [--url http://127.0.0.1:8765/]
// Signed out or signed in is read from the server's /api/me; the "Your garage"
// checks run only when it says signed in. Exit 1 on any failed check.
"use strict";
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");

function arg(name, def) { const i = process.argv.indexOf("--" + name); return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : def; }
const url = arg("url", "http://127.0.0.1:8765/");
const origin = new URL(url).origin;
const LOGS = path.join(__dirname, "..", "data", "logs");

let failed = 0;
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
  return ok;
}
const diag404 = u => /\/data\/diagnostics\/[^/]+\.json(\?|$)/.test(u);

// Not "networkidle": a fetch whose 404 body is never read (a car with no diagnostics
// file) stays open in Chromium's eyes, so the network never looks idle.
async function ready(page) {
  await page.waitForFunction(() => document.querySelector("#cars article.card") && !/Checking who you are/.test(document.getElementById("me").textContent), null, { timeout: 10000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700); // diagnostics fetches and their render
}
async function open(browser, width, height, errors) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("console", m => {
    if (m.type() !== "error") return;
    // A car with no diagnostics file answers 404 by design; the browser still logs it.
    if (/Failed to load resource/.test(m.text()) && diag404(m.location().url || "")) return;
    errors.push(`${m.text()} (${m.location().url || "?"})`);
  });
  page.on("pageerror", e => errors.push(`page error: ${e.message}`));
  page.on("requestfailed", r => { if (r.url().startsWith(origin)) errors.push(`request failed: ${r.url()}`); });
  page.on("response", r => { if (r.url().startsWith(origin) && r.status() >= 400 && !(r.status() === 404 && diag404(r.url()))) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  await page.goto(url, { waitUntil: "load" });
  await ready(page);
  return { ctx, page };
}
const noScroll = page => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));

(async () => {
  const logs = fs.readdirSync(LOGS).filter(f => f.endsWith(".json")).map(f => JSON.parse(fs.readFileSync(path.join(LOGS, f), "utf8")));
  const names = logs.map(l => l.car.name);
  const me = await (await fetch(new URL("api/me", url))).json();
  const pub = await (await fetch(new URL("api/public", url))).json();
  console.log(`${url} · ${me.signed_in ? "signed in" : "signed out"} · ${names.length} log files`);

  // The fake API itself: one car per log, nothing private.
  check("api/public has one car per log file", (pub.cars || []).length === names.length, `${(pub.cars || []).length} cars, ${names.length} logs`);
  const raw = JSON.stringify(pub);
  check("api/public leaks no notes or source", !/"(notes|source)"\s*:/.test(raw));
  const logsRaw = await fetch(new URL("data/logs/" + fs.readdirSync(LOGS)[0], url));
  check("data/logs is not served", logsRaw.status === 404, `status ${logsRaw.status}`);

  const browser = await chromium.launch();
  try {
    // ---- desktop ----
    const errors = [];
    let { ctx, page } = await open(browser, 1280, 900, errors);
    check("page loads", /Garage/.test(await page.title()) && await page.locator("#cars").count() === 1);
    const cards = page.locator("#cars article.card");
    check("public bays: one card per log file", await cards.count() === names.length, `${await cards.count()} cards, ${names.length} logs`);
    const bays = await page.locator("#cars").innerText();
    for (const n of names) check(`public bays show "${n}"`, bays.includes(n));

    // Fold: the button minimizes the card and brings it back. Folding re-renders, so re-query each time.
    const first = () => page.locator("#cars article.card").first();
    const btn = () => first().locator("[data-fold]").first();
    if (check("first card has a fold button", await btn().count() === 1)) {
      const h0 = (await first().boundingBox()).height, e0 = await btn().getAttribute("aria-expanded");
      await btn().click();
      await page.waitForTimeout(150);
      const h1 = (await first().boundingBox()).height, e1 = await btn().getAttribute("aria-expanded");
      check("fold button minimizes the card", e0 === "true" && e1 === "false" && h1 < h0, `aria-expanded ${e0} -> ${e1}, height ${h0} -> ${h1}`);
      await btn().click();
      await page.waitForTimeout(150);
      const h2 = (await first().boundingBox()).height, e2 = await btn().getAttribute("aria-expanded");
      check("fold button expands it again", e2 === "true" && h2 > h1, `aria-expanded ${e2}, height ${h2}`);
    }

    // ---- your garage ----
    if (me.signed_in) {
      const mine = page.locator("#me article.card[id^='car-']");
      check("your garage: one card per car", await mine.count() === me.cars.length, `${await mine.count()} cards, ${me.cars.length} cars`);
      const meText = await page.locator("#me").innerText();
      for (const c of me.cars) check(`your garage shows "${c.name}"`, meText.includes(c.name));
      const logBtn = page.locator("#me [data-open='log']").first();
      if (check("your garage has a Log work button", await logBtn.count() === 1)) {
        await logBtn.click();
        const form = page.locator("#me form[data-act='log']");
        await form.first().waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
        check("Log work form opens", await form.count() === 1 && await form.first().isVisible() && await form.locator("[name='job']").count() === 1);
      }
    } else {
      check("signed out: sign-in link shown", await page.locator("#me a[href='auth/login']").count() === 1);
    }
    await page.waitForTimeout(300);
    check("desktop: no console errors or failed requests", errors.length === 0, [...new Set(errors)].join(" | "));
    await ctx.close();

    // ---- phone, 400 px ----
    const perr = [];
    ({ ctx, page } = await open(browser, 400, 800, perr));
    let w = await noScroll(page);
    check("400 px: no horizontal scroll", w.sw <= w.iw, `scrollWidth ${w.sw} > innerWidth ${w.iw}`);
    for (let pass = 0; pass < 3; pass++) { // open every fold-out on the page (late ones need a second pass)
      await page.evaluate(() => document.querySelectorAll("#cars details:not([open]) > summary, #me article details:not([open]) > summary").forEach(s => s.click()));
      await page.waitForTimeout(250);
    }
    w = await noScroll(page);
    check("400 px: no horizontal scroll with fold-outs open", w.sw <= w.iw, `scrollWidth ${w.sw} > innerWidth ${w.iw}`);
    check("400 px: no console errors or failed requests", perr.length === 0, [...new Set(perr)].join(" | "));
    await ctx.close();
  } finally { await browser.close(); }

  console.log(failed ? `${failed} check${failed === 1 ? "" : "s"} FAILED` : "all checks passed");
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
