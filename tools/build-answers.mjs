#!/usr/bin/env node
// Builds Quarry On's worldwide answer lists from Wikidata and English dictionaries.
//
//   node tools/build-answers.mjs                 build every prompt in tools/sources.mjs
//   node tools/build-answers.mjs --only p036     just these prompts (comma-separated)
//   node tools/build-answers.mjs --refresh       ignore the download cache and fetch again
//   node tools/build-answers.mjs --offline       only use what's already cached (no network)
//   node tools/build-answers.mjs --raw file.json.gz   build from lists downloaded by tools/browser-build.js
//   node tools/build-answers.mjs --manifest      write tools/manifest.json, the job list for tools/browser-build.js
//
// Needs Node 18 or newer. No packages to install. Writes answers/<id>.json and answers/index.json.
// Downloads are cached in tools/.cache, so re-running is quick.

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import SOURCES from "./sources.mjs";
import FAMILIES from "./families.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, "tools", ".cache");
const OUT = path.join(ROOT, "answers");
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
const ONLY = opt("--only") ? new Set(opt("--only").split(",").map((s) => s.trim())) : null;
const REFRESH = flag("--refresh"), OFFLINE = flag("--offline"), RAW_FILE = opt("--raw");
const MAX_ALIASES = 16;
const MIN_ANSWERS = 20;   // generated prompts with fewer answers than this are dropped
const MAX_PROMPTS = 500;  // hand-written + generated; the generated ones with fewest answers go first
const UA = "QuarryOnAnswerBuilder/1.0 (personal trivia game; https://github.com/)";

// ---------------------------------------------------------------- load the game's own engine
globalThis.window = globalThis;
for (const f of ["js/config.js", "js/prompts.js", "js/prompts-fr.js", "js/engine.js", "tools/fetch-core.js"]) vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), "utf8"), { filename: f });
const E = globalThis.FathomEngine;
const PROMPTS = globalThis.FATHOM_PROMPTS;
const QF = globalThis.QuarryFetch;
// Lists downloaded in a browser by tools/browser-build.js, used instead of the network
const RAW = RAW_FILE ? JSON.parse((RAW_FILE.endsWith(".gz") ? zlib.gunzipSync : (b) => b)(fs.readFileSync(RAW_FILE)).toString("utf8")) : null;

// ---------------------------------------------------------------- downloads (cached)
fs.mkdirSync(CACHE, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function cached(key, fetcher) {
  const file = path.join(CACHE, crypto.createHash("sha1").update(key).digest("hex").slice(0, 16) + ".json");
  if (!REFRESH && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  if (OFFLINE) throw new Error("not in cache (offline): " + key.slice(0, 80));
  const data = await fetcher();
  fs.writeFileSync(file, JSON.stringify(data));
  return data;
}
async function httpText(url, init = {}, tries = 4) {
  for (let t = 1; ; t++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 90000);
    try {
      const r = await fetch(url, { ...init, signal: ctl.signal, headers: { "User-Agent": UA, ...(init.headers || {}) } });
      if (r.ok) return await r.text();
      const body = (await r.text()).slice(0, 2000);
      const isTimeout = body.includes("TimeoutException");
      if (!isTimeout && (r.status === 429 || r.status >= 500) && t < tries) { await sleep(t * 5000); continue; }
      const err = new Error(`HTTP ${r.status} ${isTimeout ? "(Wikidata query timed out)" : body.slice(0, 200)}`);
      err.status = r.status; err.timeout = isTimeout;
      throw err;
    } catch (e) {
      if (e.name === "AbortError") { if (t < tries) continue; const er = new Error("request timed out"); er.timeout = true; throw er; }
      if (e.status || t >= tries) throw e;
      await sleep(t * 3000);
    } finally { clearTimeout(timer); }
  }
}
let lastQuery = 0;
async function sparql(query) {
  return cached("sparql:" + query, async () => {
    const wait = (process.env.FATHOM_NO_WAIT ? 0 : 1200) - (Date.now() - lastQuery); if (wait > 0) await sleep(wait); // be polite to the free service
    lastQuery = Date.now();
    const text = await httpText("https://query.wikidata.org/sparql", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/sparql-results+json" },
      body: "query=" + encodeURIComponent(query),
    });
    return JSON.parse(text).results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
  });
}
const qid = (uri) => uri.replace("http://www.wikidata.org/entity/", "");

// ---------------------------------------------------------------- Wikidata and GBIF (tools/fetch-core.js)
const io = {
  sparql,
  getJSON: async (url) => cached("json:" + url, async () => JSON.parse(await httpText(url))),
};
// → { check, note, items: [{label, names, fam, desc}] }
async function sourceItems(id, src) {
  let res;
  if (RAW) {
    const r = RAW.sources[id];
    if (!r) throw new Error("not in the downloaded lists");
    if (r.error) throw new Error(r.error);
    res = { check: r.check, note: r.note, items: r.items.map(([label, sl, desc, names]) => ({ label, sl, desc, names: [label, ...(names || [])] })) };
  } else {
    let shown = false;
    res = await QF.fetchSource(src, io, (n, total) => { if (total > 1000) { shown = true; process.stdout.write(`\r    names ${n}/${total}`); } });
    if (shown) process.stdout.write("\n");
  }
  // Wikidata writes common nouns in lower case ("grey wolf"): show them capitalised
  const cap = (s) => /^\p{Ll}/u.test(s) ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  // Optional per-source filters, for classes on Wikidata that also hold things that don't fit the
  // question (federations under ball games, phones under appliances, book chapters…)
  const re = (x) => (x ? new RegExp(x, "i") : null);
  const exL = re(src.excludeLabel), exD = re(src.excludeDesc), inD = re(src.includeDesc);
  const keep = (it) => !(exL && exL.test(it.label)) && !(exD && exD.test(it.desc || "")) && !(inD && !inD.test(it.desc || ""));
  const items = res.items.filter(keep);
  const dropped = res.items.length - items.length;
  return { check: res.check, note: [res.note, dropped ? `${dropped} filtered out` : ""].filter(Boolean).join("; "),
    items: items.map((it) => ({ label: cap(it.label), names: it.names, fam: it.sl, desc: it.desc || "" })) };
}

// ---------------------------------------------------------------- dictionaries
const DICT = {
  words: "https://raw.githubusercontent.com/dwyl/english-words/master/words_alpha.txt",
  cmu: "https://raw.githubusercontent.com/cmusphinx/cmudict/master/cmudict.dict",
  freq: "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt",
};
let dictCache = null;
async function dictionaries() {
  if (dictCache) return dictCache;
  const get = async (name) => RAW ? RAW.dicts[name] : (await cached("dict:" + DICT[name], async () => ({ text: await httpText(DICT[name]) }))).text;
  const words = new Set((await get("words")).split(/\r?\n/).map((w) => w.trim().toLowerCase()).filter(Boolean));
  const cmu = new Map();
  for (const line of (await get("cmu")).split(/\r?\n/)) {
    const m = line.match(/^([a-z'.-]+)(?:\(\d\))?\s+([A-Z0-9 ]+?)(?:\s+#.*)?$/);
    if (m && !cmu.has(m[1])) cmu.set(m[1], m[2].trim());
  }
  const freq = new Map();
  for (const line of (await get("freq")).split(/\r?\n/)) { const [w, c] = line.trim().split(/\s+/); if (w) freq.set(w.toLowerCase(), Number(c) || 0); }
  return (dictCache = { words, cmu, freq });
}
async function wordItems(src) {
  const { words, cmu, freq } = await dictionaries();
  const out = [];
  const re = src.re ? new RegExp(src.re) : null;
  let rhyme = src.rhyme;
  if (src.rhymeWith) {
    // the sound from the word's last stressed vowel to its end, e.g. moon → "UW N"
    const ph = (cmu.get(src.rhymeWith) || "").split(" ");
    let i = ph.length - 1;
    while (i >= 0 && !/[12]$/.test(ph[i])) i--;
    if (i < 0) throw new Error(`"${src.rhymeWith}" isn't in the pronouncing dictionary`);
    rhyme = ph.slice(i).map((p) => p.replace(/\d$/, "")).join(" ");
  }
  // the rhyme's first vowel must be stressed in the word too ("going" doesn't rhyme with "ring")
  let firstVowel = true;
  const tail = rhyme ? new RegExp("(^| )" + rhyme.split(" ").map((p) => { if (!"AEIOU".includes(p[0])) return p; const s = firstVowel ? "[12]" : "[012]"; firstVowel = false; return p + s; }).join(" ") + "$") : null;
  for (const w of words) {
    if (w.length < 2) continue;
    const known = freq.has(w) || cmu.has(w);           // drops most junk in the big word list
    if (!known) continue;
    if (re && !re.test(w)) continue;
    if (src.palindrome && (w.length < 3 || w !== [...w].reverse().join(""))) continue;
    if (tail) { const ph = cmu.get(w); if (!ph || !tail.test(ph)) continue; }
    if ((src.exclude || []).includes(w)) continue;
    const label = w.charAt(0).toUpperCase() + w.slice(1);
    out.push({ label, names: [label], fam: freq.get(w) || 0, desc: "" });
  }
  return out;
}

// ---------------------------------------------------------------- merging & tiers
function handList(prompt) {
  const answers = [], byAlias = new Map();
  for (const chunk of prompt.a.split(";")) {
    const names = chunk.split("|").map((x) => x.trim()).filter(Boolean);
    if (!names.length) continue;
    const key = E.normalize(names[0]);
    if (!key || byAlias.has(key)) continue;
    const a = { label: names[0].replace(/\s*\([^)]*\)\s*/g, " ").trim(), names: [...names], keys: new Set(), fam: null, desc: "" };
    for (const n of names) { const k = E.normalize(n); if (k && !byAlias.has(k)) { byAlias.set(k, a); a.keys.add(k); } }
    answers.push(a);
  }
  for (const pair of ((globalThis.FATHOM_FR || {})[prompt.id] || "").split(";")) {
    const cut = pair.lastIndexOf("="), l = cut < 0 ? "" : pair.slice(0, cut), f = cut < 0 ? "" : pair.slice(cut + 1);
    if (!l || !f) continue;
    let a = byAlias.get(E.normalize(l));
    if (!a) { // a French-list extra that isn't on the English list: add it as an answer
      const k = E.normalize(l);
      if (!k) continue;
      a = { label: l, names: [l], keys: new Set([k]), fam: null, desc: "", extra: true };
      byAlias.set(k, a); answers.push(a);
    }
    for (const nm of f.split("|")) { const k = E.normalize(nm); if (k && !byAlias.has(k)) { byAlias.set(k, a); a.names.push(nm); } }
  }
  const n = answers.length, S = E.TIER_SPLIT;
  const nQ = Math.min(S.copper[2], Math.max(S.copper[1], Math.round(n * S.copper[0])));
  const nA = Math.round(n * S.sapphire), nE = Math.round(n * S.emerald);
  answers.forEach((a, r) => { a.tier = r < nQ ? "copper" : r < nQ + nA ? "sapphire" : r < nQ + nA + nE ? "emerald" : "ruby"; });
  return { answers, byAlias };
}
function shortNames(name, strip) {
  if (!strip || !strip.length) return [];
  const n = E.normalize(name);
  const words = strip.map((w) => E.normalize(w)).sort((a, b) => b.length - a.length);
  const out = [];
  for (const w of words) {
    let m = n;
    if (m.startsWith(w + " ")) m = m.slice(w.length + 1).replace(/^(of|de|du|des|la|le|del|di|da|von|of the) /, "");
    else if (m.endsWith(" " + w)) m = m.slice(0, -w.length - 1);
    else continue;
    if (m.length >= 3 && m !== n) out.push(m);
  }
  return out;
}
const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const quantile = (xs, q) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };

function merge(prompt, src, items) {
  const { answers, byAlias } = handList(prompt);
  const fresh = [];
  let matched = 0;
  for (const it of items) {
    const keys = new Set();
    for (const nm of it.names) { const k = E.normalize(nm); if (k && k.length <= 60) keys.add(k); }
    for (const k of shortNames(it.label, src.strip)) keys.add(k);
    let hit = null;
    for (const k of keys) if (byAlias.has(k)) { hit = byAlias.get(k); break; }
    if (hit) {
      matched++;
      hit.fam = Math.max(hit.fam || 0, it.fam);
      if (!hit.desc && src.desc) hit.desc = it.desc;
      for (const nm of it.names) { const k = E.normalize(nm); if (k && !byAlias.has(k) && hit.names.length < MAX_ALIASES + 4) { byAlias.set(k, hit); hit.names.push(nm); } }
      for (const k of shortNames(it.label, src.strip)) if (!byAlias.has(k)) { byAlias.set(k, hit); hit.names.push(k); }
      continue;
    }
    if (src.closed) continue;
    const mainKey = E.normalize(it.label);
    if (!mainKey || byAlias.has(mainKey)) continue;
    const a = { label: it.label, names: [], fam: it.fam, desc: src.desc ? it.desc : "", tier: null };
    for (const nm of [it.label, ...it.names]) { const k = E.normalize(nm); if (k && !byAlias.has(k) && a.names.length < MAX_ALIASES) { byAlias.set(k, a); a.names.push(nm); } }
    for (const k of shortNames(it.label, src.strip)) if (!byAlias.has(k)) { byAlias.set(k, a); a.names.push(k); }
    fresh.push(a);
  }
  if (!answers.length) {
    // Generated prompt (no hand-written list): tiers by familiarity rank, Krillion-like proportions,
    // and an automatic Diamond: a well-known answer from the uncommon band, satisfying to land.
    fresh.sort((x, y) => y.fam - x.fam);
    const N = fresh.length, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    // Harder than before, in line with Krillion: a few Copper, then Sapphire for the well known,
    // a short Emerald band, and everything past the first ~10–30% is Ruby.
    const nQ = clamp(Math.round(N * 0.02), 2, 10), nA = clamp(Math.round(N * 0.08), 8, 60), nE = clamp(Math.round(N * 0.15), 12, 200);
    fresh.forEach((a, r) => { a.tier = r < nQ ? "copper" : r < nQ + nA ? "sapphire" : r < nQ + nA + nE ? "emerald" : "ruby"; });
    const g = nQ + nA + Math.floor(nE * 0.3);
    if (N >= MIN_ANSWERS && fresh[g]) fresh[g].tier = "diamond";
    markRareDiamonds(fresh);
    return { answers: fresh, matched: 0, added: N, A: null, Em: null };
  }
  // Thresholds for new answers, calibrated on the hand-written ones Wikidata also knows:
  // as familiar as a typical Amethyst → Amethyst; as a typical Emerald → Emerald; otherwise Ruby.
  let A = median(answers.filter((a) => a.tier === "copper" || a.tier === "sapphire").map((a) => a.fam));
  let Em = median(answers.filter((a) => a.tier === "emerald").map((a) => a.fam));
  const famNew = fresh.map((a) => a.fam);
  if (A == null || matched < 4) A = quantile(famNew, 0.985);
  if (Em == null || Em >= A) Em = Math.min(A - 1, quantile(famNew, 0.85));
  for (const a of fresh) a.tier = a.fam >= A ? "sapphire" : a.fam >= Em ? "emerald" : "ruby";
  fresh.sort((x, y) => y.fam - x.fam);
  markRareDiamonds(fresh);
  return { answers: [...answers, ...fresh], matched, added: fresh.length, A, Em };
}

// On big lists the very rarest real answers are Diamonds too: the bottom ~2% by familiarity,
// only among answers that are already Ruby. More than one Diamond is fine; rarity decides.
function markRareDiamonds(list) {
  const rubies = list.filter((a) => a.tier === "ruby");
  if (list.length < 300 || rubies.length < 50) return;
  const n = Math.max(3, Math.round(list.length * 0.02));
  rubies.sort((x, y) => (x.fam ?? 0) - (y.fam ?? 0)).slice(0, n).forEach((a) => { a.tier = "diamond"; });
}

function writeFile(prompt, src, merged) {
  const data = {
    id: prompt.id, q: prompt.q, generated: !!prompt.generated, source: src.kind, built: new Date().toISOString(),
    answers: merged.answers.map((a) => {
      const names = [...new Set(a.names.map((x) => String(x).trim()).filter(Boolean))];
      const aliases = names.filter((x) => E.normalize(x) !== E.normalize(a.label));
      const o = { l: a.label, t: a.tier };
      if (aliases.length) o.a = aliases.slice(0, MAX_ALIASES);
      if (a.desc) o.d = a.desc.slice(0, 48);
      return o;
    }),
  };
  fs.writeFileSync(path.join(OUT, prompt.id + ".json"), JSON.stringify(data));
  return Buffer.byteLength(JSON.stringify(data));
}

// ---------------------------------------------------------------- main
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const handIds = new Set(PROMPTS.map((p) => p.id));
  const all = [
    ...PROMPTS.filter((p) => SOURCES[p.id]).map((p) => ({ p, src: SOURCES[p.id] })),
    ...FAMILIES.filter((f) => !handIds.has(f.id)).map((f) => ({ p: { id: f.id, q: f.q, a: "", generated: true }, src: f.src })),
  ];
  if (flag("--manifest")) { // the job list for tools/browser-build.js
    const jobs = all.filter(({ src }) => src.kind !== "words").map(({ p, src }) => ({ id: p.id, src }));
    fs.writeFileSync(path.join(ROOT, "tools", "manifest.json"), JSON.stringify({ jobs, dicts: DICT }));
    console.log(`tools/manifest.json: ${jobs.length} lists to fetch`);
    return;
  }
  const wanted = (id) => !ONLY || ONLY.has(id) || [...ONLY].some((o) => o.endsWith("*") && id.startsWith(o.slice(0, -1)));
  const todo = all.filter(({ p }) => wanted(p.id));
  if (!todo.length) { console.log("Nothing to build. Check --only ids against tools/sources.mjs and tools/families.mjs."); return; }
  console.log(`Building ${todo.length} prompt${todo.length > 1 ? "s" : ""}… (downloads are cached, so it's safe to stop and re-run)\n`);
  const report = [];
  let n = 0;
  for (const { p, src } of todo) {
    n++;
    process.stdout.write(`[${n}/${todo.length}] ${p.id}  ${p.q}\n`);
    try {
      let items;
      if (src.kind === "words") items = await wordItems(src);
      else {
        const r = await sourceItems(p.id, src);
        if (!r.check.ok) { console.log(`    SKIPPED: Wikidata ids don't match: ${r.check.msg}\n`); report.push([p.id, "skipped (id check)"]); dropFile(p); continue; }
        if (r.note) console.log("    " + r.note);
        items = r.items;
      }
      const merged = merge(p, src, items);
      if (p.generated && merged.answers.length < MIN_ANSWERS) {
        console.log(`    SKIPPED: only ${merged.answers.length} answers\n`); report.push([p.id, "skipped (too few answers)"]); dropFile(p); continue;
      }
      const bytes = writeFile(p, src, merged);
      const by = {};
      for (const a of merged.answers) by[a.tier] = (by[a.tier] || 0) + 1;
      const sample = merged.answers.filter((a) => !a.keys).slice(0, 8).map((a) => a.label).join(", ");
      console.log(`    ${merged.answers.length.toLocaleString()} answers (+${merged.added.toLocaleString()} new${p.generated ? "" : `, ${merged.matched} matched`}) · ` +
        `copper ${by.copper || 0} · sapphire ${by.sapphire || 0} · emerald ${by.emerald || 0} · ruby ${by.ruby || 0}${by.diamond ? ` · diamond ${by.diamond}` : ""} · ${(bytes / 1024).toFixed(0)} KB`);
      if (sample) console.log(`    most familiar${p.generated ? "" : " new"}: ${sample}`);
      console.log("");
      report.push([p.id, `${merged.answers.length} answers`]);
    } catch (e) {
      console.log(`    FAILED: ${e.message}. ${p.generated ? "Prompt left out." : "Keeping the hand-written list."}\n`);
      report.push([p.id, "failed: " + e.message]);
    }
  }
  writeIndex();
  const failed = report.filter((r) => !/answers$/.test(r[1]));
  if (failed.length) console.log(`${failed.length} prompt(s) skipped or failed: ${failed.map((r) => r[0]).join(", ")}`);
  console.log("Deploy the answers/ folder with the rest of the app.");
}
function dropFile(p) { if (p.generated) fs.rmSync(path.join(OUT, p.id + ".json"), { force: true }); }
// answers/index.json lists every answer file, plus the generated prompts' questions (the app adds
// those to its prompt bank). Capped at MAX_PROMPTS prompts in total.
function writeIndex() {
  const files = fs.readdirSync(OUT).filter((f) => f.endsWith(".json") && f !== "index.json");
  const metas = files.map((f) => { const d = JSON.parse(fs.readFileSync(path.join(OUT, f), "utf8")); return { id: d.id, q: d.q, generated: !!d.generated, count: d.answers.length }; });
  const known = new Set(FAMILIES.map((f) => f.id));
  let gen = metas.filter((m) => m.generated && known.has(m.id)).sort((a, b) => b.count - a.count);
  const room = Math.max(0, MAX_PROMPTS - PROMPTS.length);
  if (gen.length > room) { console.log(`Keeping the ${room} generated prompts with the most answers (cap: ${MAX_PROMPTS} prompts in total).`); gen = gen.slice(0, room); }
  const hand = metas.filter((m) => !m.generated && PROMPTS.some((p) => p.id === m.id));
  gen.sort((a, b) => (a.id < b.id ? -1 : 1));
  fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify({
    version: new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14),
    ids: [...hand.map((m) => m.id), ...gen.map((m) => m.id)].sort(),
    prompts: gen.map((m) => { const fam = FAMILIES.find((f) => f.id === m.id); return fam.h ? { id: m.id, q: fam.q, h: fam.h } : { id: m.id, q: fam.q }; }),
  }));
  console.log(`\nDone. ${PROMPTS.length} hand-written + ${gen.length} generated = ${PROMPTS.length + gen.length} prompts (${hand.length} hand-written ones have worldwide lists).`);
}
main().catch((e) => { console.error(e); process.exit(1); });
