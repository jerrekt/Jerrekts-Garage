// Diagnostics fold-out for a car card. app.js leaves <div data-diag="<chassis>"></div>
// placeholders and calls GarageDiag.mount(root) after every render. Data comes from
// data/diagnostics/<chassis>.json; a missing file or any error shows nothing.
(() => {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const FIRST = 12, RETRY_MS = 60000;
  const cache = {}, pending = {}, failed = {}, state = {};
  const st = ch => state[ch] || (state[ch] = {open: {codes: true}, q: "", all: false});
  const isObj = v => v && typeof v === "object" && !Array.isArray(v);
  const arr = v => Array.isArray(v) ? v.filter(x => x !== null && x !== undefined && x !== "") : [];
  const scalar = v => typeof v === "string" || typeof v === "number" || typeof v === "boolean";
  const has = v => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length) && !(isObj(v) && !Object.keys(v).length);
  const label = k => { const s = String(k).replace(/_c$/, " (°C)").replace(/_bar$/, " (bar)").replace(/_/g, " ").trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
  const text = v => typeof v === "boolean" ? (v ? "yes" : "no") : String(v);
  const link = (u, t) => /^https:\/\/[^\s]+$/i.test(String(u)) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t || u)}</a>` : esc(u);
  const prose = v => typeof v === "string" && /\s/.test(v) && /[a-z]{3}/.test(v);   // sentences stay out of code boxes
  const chips = a => `<span class="dg-chips">${a.map(x => `<code>${esc(scalar(x) ? text(x) : JSON.stringify(x))}</code>`).join(" ")}</span>`;

  // any value -> html. Strings as is, lists of strings joined, objects as label/value pairs.
  function val(v, mono) {
    if (scalar(v)) return mono && !prose(v) ? `<code>${esc(text(v))}</code>` : esc(text(v));
    if (Array.isArray(v)) { const a = arr(v); return a.every(scalar) ? (mono ? chips(a) : esc(a.map(text).join("; "))) : a.map(x => isObj(x) ? item(x) : val(x, mono)).join(""); }
    if (isObj(v)) return kv(v, mono);
    return "";
  }
  function kv(o, mono, skip) {
    const rows = Object.keys(o).filter(k => has(o[k]) && k[0] !== "_" && !(skip || []).includes(k))
      .map(k => { const w = isObj(o[k]) || (Array.isArray(o[k]) && arr(o[k]).length > 3) ? " wide" : ""; return `<div class="dg-k${w}">${esc(label(k))}</div><div class="dg-v${w}">${val(o[k], mono)}</div>`; }).join("");
    return rows ? `<div class="dg-kv">${rows}</div>` : "";
  }
  // one entry of a list: its first naming field in bold, the other fields after it.
  function item(o) {
    if (!isObj(o)) return has(o) ? `<div class="dg-i">${val(o)}</div>` : "";
    const tk = ["name", "part", "nhtsa", "job", "title"].find(k => scalar(o[k])) || Object.keys(o).find(k => scalar(o[k]));
    const rest = Object.keys(o).filter(k => k !== tk && k[0] !== "_" && has(o[k])).map(k => {
      const v = o[k], src = k === "source" || k === "link" || k === "url";
      const body = src && typeof v === "string" ? link(v, "Source") : val(v, /file|job|address|request/.test(k));
      const long = !src && (isObj(v) || JSON.stringify(v).length > 34);
      return `<span class="dg-f${long ? " blk" : ""}">${src ? "" : `<i>${esc(label(k))}</i> `}${body}</span>`;
    }).join("");
    return `<div class="dg-i">${tk ? `<b>${esc(text(o[tk]))}</b>` : ""}${rest ? `<div class="dg-m">${rest}</div>` : ""}</div>`;
  }
  const list = a => arr(a).map(item).join("");
  const sub = (s, key, title, n, body) => body ? `<details class="dg-s" data-k="${key}"${s.open[key] ? " open" : ""}><summary><span>${title}</span>${n === "" ? "" : `<span class="dg-n">${esc(n)}</span>`}</summary><div class="dg-b">${body}</div></details>` : "";

  const codeFields = c => ["code", "hex", "bmw_code", "meaning", "check_first", "system"].map(k => scalar(c[k]) ? text(c[k]) : "").join(" ").toLowerCase();
  function codeRow(c) {
    if (!isObj(c)) return has(c) ? `<div class="dg-c"><div class="dg-cc"></div><div><b>${esc(text(c))}</b></div></div>` : "";
    const ids = [["code", ""], ["hex", ""], ["bmw_code", "BMW "]].filter(([k]) => scalar(c[k]) && c[k] !== "");
    const main = ids[0] ? esc(text(c[ids[0][0]])) : "";
    const alt = ids.slice(1).map(([k, p]) => `<span>${p}${esc(text(c[k]))}</span>`).join("");
    return `<div class="dg-c"><div class="dg-cc num"><b>${main}</b>${alt}</div><div><b>${esc(scalar(c.meaning) ? text(c.meaning) : "")}</b>${scalar(c.system) ? `<span class="dg-sys">${esc(text(c.system))}</span>` : ""}${scalar(c.check_first) ? `<div class="dg-cf"><i>Check first</i> ${esc(text(c.check_first))}</div>` : ""}</div></div>`;
  }
  function codesHtml(s, codes) {
    const q = s.q.trim().toLowerCase();
    const hit = q ? codes.filter(c => (isObj(c) ? codeFields(c) : String(c).toLowerCase()).includes(q)) : codes;
    const show = q || s.all ? hit : hit.slice(0, FIRST);
    const more = !q && codes.length > FIRST ? `<button type="button" class="link dg-more">${s.all ? "Show fewer" : `Show all ${codes.length}`}</button>` : "";
    const count = q ? `<div class="dg-cnt">${hit.length} of ${codes.length}</div>` : "";
    return count + (show.length ? show.map(codeRow).join("") : `<div class="dg-none">No match</div>`) + more;
  }

  function html(ch, d) {
    const s = st(ch), ec = isObj(d.engine_computer) ? d.engine_computer : null, codes = arr(d.codes);
    const note = typeof d._note === "string" && d._note ? d._note : d.tested_on_car === false ? "Not tested on a car." : "";
    const top = [note ? esc(note) : "", scalar(d.updated) ? `Updated ${esc(text(d.updated))}` : ""].filter(Boolean).join(" ");
    // cautions stay in view whenever the panel is open
    const warn = [
      ec && arr(ec.never_run).length ? `<div><b>Never run</b> ${val(ec.never_run, true)}</div>` : "",
      arr(d.do_not_code).length ? `<div><b>Do not code</b> ${val(d.do_not_code)}</div>` : "",
      d.cable_voltage_is_fake === true ? `<div><b>Cable voltage is fake</b></div>` : "",
    ].join("");
    const ecHtml = ec ? kv(ec, true, ["never_run"]) : "";
    const strip = isObj(d.strip) ? Object.keys(d.strip).filter(k => has(d.strip[k])).map(k => {
      const v = d.strip[k];
      return `<div class="dg-h">${esc(label(k))}</div>` + (Array.isArray(v) ? (arr(v).every(scalar) ? `<ul class="dg-ul">${arr(v).map(x => `<li>${esc(text(x))}</li>`).join("")}</ul>` : list(v)) : `<div class="dg-i">${val(v)}</div>`);
    }).join("") : "";
    const src = arr(d.sources).map(x => `<li>${typeof x === "string" ? link(x) : isObj(x) ? item(x) : esc(text(x))}</li>`).join("");
    const body = (top ? `<p class="dg-note">${top}</p>` : "") + (warn ? `<div class="dg-warn">${warn}</div>` : "")
      + sub(s, "ports", "How to connect", "", list(d.ports))
      + sub(s, "ecu", "Engine computer", "", ecHtml)
      + sub(s, "codes", "Fault codes", codes.length, codes.length ? `<input class="dg-q" type="search" placeholder="Filter by code or meaning" aria-label="Filter fault codes" autocomplete="off" spellcheck="false" value="${esc(s.q)}"><div class="dg-codes${s.all || s.q.trim() ? " all" : ""}">${codesHtml(s, codes)}</div>` : "")
      + sub(s, "scans", "Car reads", arr(d.scans).length, arr(d.scans).slice().reverse().map(x => isObj(x) ? `<div class="dg-i"><b>${esc(text(x.at || ""))}</b><div class="dg-m"><span class="dg-f">${esc(text(x.result || ""))}</span></div></div>` : "").join(""))
      + sub(s, "modules", "Modules", arr(d.modules).length, list(d.modules))
      + sub(s, "settings", "Normal for an N20", "", isObj(d.kaizen_settings) ? kv(d.kaizen_settings) : "")
      + sub(s, "strip", "Engine bay: what can come out", "", strip)
      + sub(s, "recalls", "Recalls to check by VIN", arr(d.recalls_to_check_by_vin).length, list(d.recalls_to_check_by_vin))
      + sub(s, "sources", "Sources", arr(d.sources).length, src ? `<ul class="dg-ul dg-src">${src}</ul>` : "");
    if (!body) return "";
    const n = codes.length ? `${codes.length} code${codes.length === 1 ? "" : "s"}` : "";
    return `<details class="hist diag" data-k="main"${s.open.main ? " open" : ""}><summary><span>Diagnostics</span><span class="small">${n}</span></summary><div class="dg">${body}</div></details>`;
  }

  function render(el, ch) {
    const d = cache[ch], s = st(ch);
    if (!d || el.firstChild) return;
    el.innerHTML = html(ch, d);
    el.querySelectorAll("details[data-k]").forEach(x => x.addEventListener("toggle", () => { s.open[x.dataset.k] = x.open; }));
    const box = el.querySelector(".dg-codes"), q = el.querySelector(".dg-q");
    if (!box) return;
    const redraw = () => { box.innerHTML = codesHtml(s, arr(d.codes)); box.classList.toggle("all", s.all || !!s.q.trim()); };
    if (q) q.addEventListener("input", () => { s.q = q.value; redraw(); });
    box.addEventListener("click", e => { if (e.target.closest(".dg-more")) { s.all = !s.all; redraw(); } });
  }

  const chassisOf = el => { const ch = String(el.getAttribute("data-diag") || "").toLowerCase(); return /^[a-z0-9][a-z0-9_-]{0,23}$/.test(ch) ? ch : ""; };
  function load(ch) {
    if (pending[ch] || (failed[ch] && Date.now() - failed[ch] < RETRY_MS)) return;
    pending[ch] = fetch(`data/diagnostics/${ch}.json`, {credentials: "omit"})
      .then(r => r.ok ? r.json() : r.status === 404 ? null : Promise.reject(new Error(String(r.status))))
      .then(d => {
        cache[ch] = isObj(d) ? d : null;   // null: this car has no file, never ask again
        if (cache[ch]) document.querySelectorAll("[data-diag]").forEach(el => { if (chassisOf(el) === ch) try { render(el, ch); } catch (e) { el.textContent = ""; } });
      })
      .catch(() => { failed[ch] = Date.now(); })
      .then(() => { delete pending[ch]; });
  }
  function mount(root) {
    root = root && root.querySelectorAll ? root : document;
    const els = Array.from(root.querySelectorAll("[data-diag]"));
    if (root.matches && root.matches("[data-diag]")) els.unshift(root);
    els.forEach(el => {
      if (el.firstChild) return;
      const ch = chassisOf(el);
      if (!ch) return;
      if (ch in cache) { try { render(el, ch); } catch (e) { el.textContent = ""; } }
      else load(ch);
    });
  }
  window.GarageDiag = {mount};
})();
