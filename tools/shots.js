#!/usr/bin/env node
// Full-page screenshots of a running preview (start tools/preview_server.py first).
//   node tools/shots.js --out /tmp/garage-shots [--url http://127.0.0.1:8765/]
// Saves desktop (1280 px) and phone (400 px) at 2x, each as loaded and with the first
// car card's History/Diagnostics fold-outs opened. Exit 1 on a console error or a
// failed same-origin request.
"use strict";
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");

function arg(name, def) { const i = process.argv.indexOf("--" + name); return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : def; }
const url = arg("url", "http://127.0.0.1:8765/"), out = arg("out", "");
if (!out) { console.error("usage: node tools/shots.js --out <dir> [--url http://127.0.0.1:8765/]"); process.exit(2); }
const SIZES = [["desktop", 1280, 900], ["phone", 400, 800]];

// Collects console errors and failed same-origin requests for one page.
function watch(page, origin, problems) {
  page.on("console", m => { if (m.type() === "error") problems.push(`console error: ${m.text()} (${m.location().url || "?"})`); });
  page.on("pageerror", e => problems.push(`page error: ${e.message}`));
  page.on("requestfailed", r => { if (r.url().startsWith(origin)) problems.push(`request failed: ${r.url()} ${r.failure() ? r.failure().errorText : ""}`); });
  page.on("response", r => {
    if (!r.url().startsWith(origin) || r.status() < 400) return;
    // Contract: a car with no diagnostics file answers 404 and the page shows nothing.
    if (r.status() === 404 && /\/data\/diagnostics\/[^/]+\.json(\?|$)/.test(r.url())) return;
    problems.push(`HTTP ${r.status()}: ${r.url()}`);
  });
}
// The browser logs its own "Failed to load resource" line for the allowed 404 above.
const real = list => list.filter(p => !(/^console error: Failed to load resource/.test(p) && /\/data\/diagnostics\/[^/]+\.json/.test(p)));

// Not "networkidle": a fetch whose 404 body is never read (a car with no diagnostics
// file) stays open in Chromium's eyes, so the network never looks idle.
async function ready(page) {
  await page.waitForFunction(() => document.querySelector("#cars article.card") && !/Checking who you are/.test(document.getElementById("me").textContent), null, { timeout: 10000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700); // diagnostics fetches and their render
}

(async () => {
  const origin = new URL(url).origin, problems = [];
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const [name, width, height] of SIZES) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, reducedMotion: "reduce" });
      const page = await ctx.newPage();
      watch(page, origin, problems);
      await page.goto(url, { waitUntil: "load" });
      await ready(page);
      if (!await page.locator("#cars article.card").count()) problems.push(`${name}: no car card appeared in #cars`);
      let file = path.join(out, `${name}.png`);
      await page.screenshot({ path: file, fullPage: true }); console.log(file);

      // Open every fold-out in the first car card. Summaries are clicked (not just
      // details.open = true) so page code that remembers open state sees it; late
      // ones (Diagnostics loads after a fetch) get a few passes.
      for (let pass = 0; pass < 4; pass++) {
        const n = await page.evaluate(() => {
          const closed = [...document.querySelectorAll("#cars article.card:first-of-type details:not([open]) > summary")];
          closed.forEach(s => s.click());
          return closed.length;
        });
        await page.waitForTimeout(250);
        if (!n && pass) break;
      }
      await page.waitForTimeout(400);
      file = path.join(out, `${name}-open.png`);
      await page.screenshot({ path: file, fullPage: true }); console.log(file);
      await ctx.close();
    }
  } finally { await browser.close(); }
  const bad = real(problems);
  if (bad.length) { console.error("FAILED:\n  " + [...new Set(bad)].join("\n  ")); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
