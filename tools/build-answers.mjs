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
import SOURCES, { components as SOURCE_PARTS } from "./sources.mjs";
import FAMILIES, { components as FAMILY_PARTS } from "./families.mjs";
const COMPONENTS = { ...FAMILY_PARTS, ...SOURCE_PARTS }; // lists that only feed "union" prompts

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, "tools", ".cache");
const OUT = path.join(ROOT, "answers");
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
const ONLY = opt("--only") ? new Set(opt("--only").split(",").map((s) => s.trim())) : null;
const REFRESH = flag("--refresh"), OFFLINE = flag("--offline"), RAW_FILE = opt("--raw"), VIEWS_FILE = opt("--views"), EXTRA_FILES = args.flatMap((a, i) => (a === "--extra" ? [args[i + 1]] : []));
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
// Wikipedia page views (last 60 days, English + French) per Wikidata id, from the browser fetch
const VIEWS = VIEWS_FILE ? JSON.parse(zlib.gunzipSync(fs.readFileSync(VIEWS_FILE)).toString("utf8")) : null;
const RAW = RAW_FILE ? JSON.parse((RAW_FILE.endsWith(".gz") ? zlib.gunzipSync : (b) => b)(fs.readFileSync(RAW_FILE)).toString("utf8")) : null;
// Later browser fetches (tools/browser-extra.js): more list items, their page views, and the views of
// the page each answer's name leads to ({ people: {listId: items}, views: {qid: [en, fr]}, namev: {…} })
const NAMEV = {};
for (const f of EXTRA_FILES) {
  const x = JSON.parse((f.endsWith(".gz") ? zlib.gunzipSync : (b) => b)(fs.readFileSync(f)).toString("utf8"));
  for (const [id, items] of Object.entries(x.people || x.items || {})) {
    const src = RAW && RAW.sources[id]; if (!src) continue;
    const have = new Set(src.items.map((it) => it[4]));
    for (const it of items) if (!have.has(it[4])) src.items.push(it);
  }
  if (VIEWS) Object.assign(VIEWS, x.views || {});
  Object.assign(NAMEV, x.namev || {});
}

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
  if (src.kind === "union") { // several lists in one prompt ("a breed of dog, cat or horse")
    const parts = [];
    for (const cid of src.of) parts.push(await sourceItems(cid, Object.assign({}, COMPONENTS[cid] || SOURCES[cid] || {}, { excludeLabel: src.excludeLabel, excludeDesc: src.excludeDesc })));
    const seen = new Set(), items = [];
    for (const it of parts.flatMap((p) => p.items).sort((a, b) => b.score - a.score)) { const k = E.normalize(it.label); if (!seen.has(k)) { seen.add(k); items.push(it); } }
    return { check: { ok: parts.every((p) => p.check.ok), msg: parts.map((p) => p.check.msg).filter(Boolean).join("; ") }, note: `${src.of.length} lists`, items };
  }
  let res;
  if (RAW) {
    const r = RAW.sources[id];
    if (!r) throw new Error("not in the downloaded lists");
    if (r.error) throw new Error(r.error);
    res = { check: r.check, note: r.note, items: r.items.map(([label, sl, desc, names, qid]) => ({ label, sl, desc, names: [label, ...(names || [])], id: qid })) };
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
  const known = (it) => !src.knownAs || !it.desc || [src.knownAs, undefined].includes(firstRole(it.desc)); // people: known first for this
  let items = res.items.filter((it) => keep(it) && known(it));
  if (src.origin) items = dishOrigin(id, items, src.origin);
  const dropped = res.items.length - items.length;
  return { check: res.check, note: [res.note, dropped ? `${dropped} filtered out` : ""].filter(Boolean).join("; "),
    items: withScores(items).map((it) => ({ label: cap(it.label), names: it.names, fam: it.sl, score: it.score, desc: it.desc || "" })) };
}
// The first role a person's description names decides what they're known as
const ROLES = [
  ["fb", "football(?:er)?|soccer|goalkeeper|striker|defender|midfielder|winger|footballeur"],
  ["wr", "writer|novelist|poet(?:ess)?|author|playwright|dramatist|essayist|journalist|screenwriter|lyricist|philosopher|historian|critic|mangaka|manga artist"],
  ["pa", "painter|visual artist|artist|illustrator|draughtsman|printmaker|engraver|muralist|sculptor"],
  ["si", "singer(?:-songwriter)?|vocalist|rapper|songwriter|soprano|tenor|baritone|mezzo-soprano|contralto|chanteuse|chanteur|idol|pop star|musician|guitarist|pianist|composer|dj|band"],
  ["ac", "actor|actress|comedian|comic|performer|entertainer|presenter|television personality|tv personality|film star"],
  ["x", "founder|cult|cannibal|terrorist|assassin|explorer|navigator|merchant|revolutionary|mystic|occultist|spiritual teacher|guru|dictator|leader|serial killer|murderer|criminal|mobster|gangster|politician|statesman|president|prime minister|minister|scientist|physicist|chemist|mathematician|biologist|engineer|inventor|businessman|businesswoman|entrepreneur|model|wrestler|boxer|athlete|tennis player|basketball player|cyclist|racing driver|chess|cosmonaut|astronaut|pilot|aviator|film director|filmmaker|director|producer|economist|lawyer|judge|activist|monarch|king|queen|prince|princess|emperor|general|military officer|soldier|priest|cardinal|bishop|pope|saint|architect|designer|photographer|chef|youtuber|influencer|socialite|spy|agent"],
].map(([k, r]) => [k, new RegExp(`\\b(?:${r})\\b`, "i")]);
function firstRole(desc) {
  let best = null, at = Infinity;
  for (const [k, re] of ROLES) { const m = desc.match(re); if (m && m.index < at) { at = m.index; best = k; } }
  return best === null ? undefined : best;
}

// Dishes that Wikidata also gives another country of origin (rum baba: Poland), or whose description
// names another cuisine (eggs Benedict: "American breakfast dish"), stay only if the description also
// names this one ("Croissant: French pastry")
const DISH_SHARED = JSON.parse(fs.readFileSync(new URL("./dish-shared.json", import.meta.url), "utf8"));
const NATIONALITY = /\b(soviet|american|british|english|scottish|welsh|irish|italian|french|spanish|portuguese|german|austrian|polish|russian|ukrainian|hungarian|czech|slovak|romanian|bulgarian|serbian|croatian|bosnian|albanian|greek|turkish|lebanese|syrian|palestinian|israeli|jewish|arab|persian|iranian|iraqi|armenian|georgian|azerbaijani|moroccan|algerian|tunisian|libyan|egyptian|ethiopian|nigerian|indian|pakistani|bangladeshi|sri lankan|nepalese|afghan|chinese|japanese|korean|thai|vietnamese|indonesian|malaysian|singaporean|filipino|mexican|peruvian|brazilian|argentin\w*|chilean|colombian|venezuelan|cuban|jamaican|caribbean|belgian|dutch|swiss|swedish|danish|norwegian|finnish|icelandic|baltic|lithuanian|latvian|estonian|australian|canadian|hawaiian|cypriot|maltese)\b/i;
function dishOrigin(id, items, origin) {
  const own = new RegExp(origin.re.replace(/\|+$/, ""), "i"), shared = new Set(DISH_SHARED[id] || []);
  return items.filter((it) => {
    const d = it.desc || "";
    if (own.test(d)) return true;
    const m = d.match(NATIONALITY);
    if (m && !own.test(m[0])) return false;
    return !shared.has(it.id);
  });
}

// Items we have no page views for (fetched later, or past the top of a long list) get the median views
// of the items in the same list with the nearest edition counts, so they are neither buried nor boosted
function withScores(items) {
  if (!VIEWS) return items.map((it) => Object.assign(it, { score: it.sl || 0 }));
  const pv = (v) => v[0] + Math.min(v[1], 5 * v[0] + 3000); // French views count, but a French page can't outweigh a tiny English one by 100×
  const known = items.filter((it) => it.id && VIEWS[it.id]).map((it) => [it.sl || 0, pv(VIEWS[it.id])]).sort((x, y) => x[0] - y[0]);
  return items.map((it) => {
    let v = it.id && VIEWS[it.id] ? pv(VIEWS[it.id]) : null;
    // "Confiture" is a small entry of its own, but the French page called Confiture is the big jam page
    if (it.id && NAMEV[it.id]) v = Math.max(v || 0, Math.min(pv(NAMEV[it.id]), 20 * (v || 0) + 500));
    if (v == null) {
      if (!known.length) v = 0;
      else {
        let lo = 0, hi = known.length; const s = it.sl || 0;
        while (lo < hi) { const m = (lo + hi) >> 1; if (known[m][0] < s) lo = m + 1; else hi = m; }
        const near = known.slice(Math.max(0, lo - 5), lo + 5).map((k) => k[1]).sort((x, y) => x - y);
        v = near[near.length >> 1] * (s ? 1 : 0.5);
      }
    }
    return Object.assign(it, { score: v + (it.sl || 0) / 1000 });
  });
}
// How familiar an answer is: monthly-ish page views on English + French Wikipedia when we have them,
// otherwise the number of Wikipedia language editions (a weaker signal, used as a tie-break too)
function familiarity(it) {
  if (!VIEWS) return it.sl || 0;
  const v = it.id && VIEWS[it.id];
  return (v ? v[0] + v[1] : 0) + (it.sl || 0) / 1000;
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

// "BMW Z8" is also just "Z8" when the question names BMW: the start of a name that repeats words
// from the question becomes a short name of its own
// Kinds of animal or plant everyone knows: just "owl" or "tortoise" is Copper. Other kinds that turn up
// as name endings ("tyrant", "bishop", "gecko") are real answers too, but worth Sapphire.
const EVERYDAY = new Set(("dog cat cow horse pig sheep goat chicken hen duck goose swan turkey rabbit hare mouse rat squirrel hamster " +
  "fox wolf bear lion tiger leopard cheetah jaguar panther lynx elephant rhino rhinoceros hippo hippopotamus giraffe zebra camel deer moose elk " +
  "antelope gazelle buffalo bison monkey ape gorilla chimpanzee baboon lemur bat hedgehog badger otter beaver weasel mole shrew seal walrus whale " +
  "dolphin porpoise shark fish eel salmon trout cod tuna octopus squid crab lobster shrimp prawn jellyfish starfish snail slug worm spider scorpion " +
  "bee wasp hornet ant butterfly moth beetle ladybird fly mosquito dragonfly grasshopper cricket cockroach termite flea " +
  "bird eagle hawk falcon owl vulture kite crow raven magpie sparrow robin pigeon dove parrot penguin flamingo pelican heron stork crane gull " +
  "swallow woodpecker hummingbird kingfisher ostrich emu peacock peafowl pheasant partridge quail cuckoo wren thrush blackbird starling finch canary " +
  "snake cobra python viper lizard gecko iguana chameleon crocodile alligator turtle tortoise frog toad newt salamander " +
  "kangaroo koala wallaby opossum possum sloth armadillo anteater porcupine raccoon skunk mongoose jackal hyena boar hog llama alpaca yak " +
  "tree oak pine fir palm rose tulip daisy lily orchid cactus fern moss mushroom grass bamboo").split(" "));
const OVERRIDES = JSON.parse(fs.readFileSync(new URL("./overrides.json", import.meta.url), "utf8"));
const QSTOP = new Set("name a an the of in by from made model car found any famous type kind word city town or and from".split(" "));
function questionStrips(q, label) {
  const qn = " " + E.normalize(q) + " ", words = E.normalize(label).split(" "), out = [];
  for (let k = 1; k <= Math.min(3, words.length - 1); k++) {
    const pre = words.slice(0, k).join(" ");
    if (QSTOP.has(pre) || !qn.includes(" " + pre + " ")) continue;
    const rem = words.slice(k).join(" ");
    if (rem.length >= 2 && !QSTOP.has(rem)) out.push(rem);
  }
  return out;
}

function merge(prompt, src, items) {
  const { answers, byAlias } = handList(prompt);
  const fresh = [];
  let matched = 0;
  const extraKeys = (label) => [...shortNames(label, src.strip), ...questionStrips(prompt.q, label)];
  // best known first, so famous items claim their names before obscure ones do
  items = items.slice().sort((x, y) => (y.score || 0) - (x.score || 0));
  for (const it of items) {
    const keys = new Set();
    for (const nm of it.names) { const k = E.normalize(nm); if (k && k.length <= 60) keys.add(k); }
    for (const k of extraKeys(it.label)) keys.add(k);
    let hit = byAlias.get(E.normalize(it.label)) || null;
    if (!hit) for (const k of keys) if (byAlias.has(k)) { hit = byAlias.get(k); break; }
    // Two Wikidata items sharing a stray alternative name are still two answers (Porsche 912 ≠ 996);
    // only my hand-written answers (which have .keys) gather items by any of their names
    if (hit && !hit.keys && E.normalize(it.label) !== E.normalize(hit.label)) hit = null;
    if (hit) {
      matched++;
      hit.score = Math.max(hit.score ?? -1, it.score);
      if (!hit.desc && src.desc) hit.desc = it.desc;
      for (const nm of it.names) { const k = E.normalize(nm); if (k && !byAlias.has(k) && hit.names.length < MAX_ALIASES + 4) { byAlias.set(k, hit); hit.names.push(nm); } }
      for (const k of extraKeys(it.label)) if (!byAlias.has(k)) { byAlias.set(k, hit); hit.names.push(k); }
      continue;
    }
    if (src.closed) continue;
    const mainKey = E.normalize(it.label);
    if (!mainKey) continue;
    if (byAlias.has(mainKey)) {
      // "Porsche 911" is the name of its own item, not just another name for the 996: take it back
      const owner = byAlias.get(mainKey);
      if (owner.keys || owner.generic || E.normalize(owner.label) === mainKey) continue;
      owner.names = owner.names.filter((nm) => E.normalize(nm) !== mainKey);
      byAlias.delete(mainKey);
    }
    // "Lambeth North tube station" is shown as "Lambeth North" where the question already says station
    const shown = src.stripLabel ? it.label.replace(new RegExp(`\\s+(${src.strip.slice().sort((x, y) => y.length - x.length).join("|")})$`, "i"), "") : it.label;
    const a = { label: shown, names: shown !== it.label ? [it.label] : [], score: it.score, desc: src.desc ? it.desc : "", tier: null };
    for (const nm of [it.label, ...it.names]) { const k = E.normalize(nm); if (k && !byAlias.has(k) && a.names.length < MAX_ALIASES) { byAlias.set(k, a); a.names.push(nm); } }
    for (const k of extraKeys(it.label)) if (!byAlias.has(k)) { byAlias.set(k, a); a.names.push(k); }
    fresh.push(a);
  }
  for (const a of answers) for (const k of questionStrips(prompt.q, a.label)) if (!byAlias.has(k)) { byAlias.set(k, a); a.names.push(k); }
  const generics = [];
  if (src.generics && dictCache) {
    // name endings that aren't a kind of animal or plant ("cat-eye", "bee-eater", "diamond-back"…)
    const NOT_KIND = new Set("eye eyes back neck snout sucker eater racer bandy nose tail head foot feet wing bill throat breast belly cap crown face ear ears horn tooth jani silvia boy girl man king queen lady maiden runner catcher hunter keeper killer walker dancer digger singer cutter grinder apple rock fire water sea sand wood bush star leaf flower beauty skin scale sheath stalk tongue spine thumb hand finger hook pin wheel ring shield mask hood saddle cross bar band spot spots stripe tip julie gregory toby osman polly biddy hap beard hind robber lancer sergeant jimi stefania nut fingers".split(" "));
    const LATIN = new Set(["major", "minor", "alba", "albus", "nigra", "niger", "rubra", "viridis", "communis", "vulgaris", "indica", "sinensis", "japonica", "africana", "americana", "europaea", "australis", "borealis", "orientalis", "occidentalis"]);
    const heads = new Map();
    for (const a of [...answers, ...fresh]) {
      const words = a.label.split(/\s+/); // not hyphens: "Aye-aye" is not a kind of "aye"
      if (words.length < 2) continue;
      // English names only: a Latin name ("Pristimantis montana") starts with a genus, not an English word
      if (!dictCache.freq.has(words[0].toLowerCase().replace(/'s$/, ""))) continue;
      const h = words[words.length - 1].toLowerCase();
      if (!/^[a-z]{3,}$/.test(h) || LATIN.has(h) || NOT_KIND.has(h) || !dictCache.freq.has(h)) continue;
      heads.set(h, (heads.get(h) || 0) + 1);
    }
    for (const [h, n] of heads) {
      if (n < 3) continue;
      const k = E.normalize(h);
      if (byAlias.has(k) || byAlias.has(k + "s") || byAlias.has(k.replace(/s$/, ""))) continue;
      // an everyday word ("owl", "eagle") is Copper; a rarer one ("tortoise", "gecko") Sapphire
      const g = { label: h.charAt(0).toUpperCase() + h.slice(1), names: [h, h + "s"], fam: null, desc: `any ${h}`, tier: EVERYDAY.has(h) ? "copper" : "sapphire", generic: true };
      byAlias.set(k, g);
      generics.push(g);
    }
  }
  // Hand-written answers Wikidata doesn't know ("Eagle", "Fish") keep their place in my list:
  // the r-th of them gets the familiarity of the r-th best-known answer that Wikidata does know.
  // French extras that are only in the French list sit in the middle.
  // Without page views, Wikipedia edition counts are too flat to beat my own order: hand answers lead, in order
  if (!VIEWS) answers.forEach((a, r) => { a.score = 1e9 - r; });
  const known = answers.filter((a) => a.score != null).map((a) => a.score).sort((x, y) => y - x);
  // My order is also a floor: "Dolphin" is better known than the bottlenose dolphin page it matched
  answers.forEach((a, r) => {
    if (!known.length) { if (a.score == null) a.score = answers.length - r; return; }
    const floor = a.extra ? known[Math.floor(known.length / 2)] : known[Math.min(known.length - 1, Math.floor((r / answers.length) * known.length))];
    a.score = Math.max(a.score ?? -1, floor);
  });
  // One ranking for everything, by familiarity, then Krillion-like shares of each stone
  const all = [...answers, ...fresh].sort((x, y) => y.score - x.score);
  tierByRank(all);
  if (prompt.generated && all.length >= MIN_ANSWERS) { // a well-known pick from the uncommon band
    const g = all.findIndex((a) => a.tier === "emerald");
    if (g >= 0 && all[g + 3]) all[g + 3].tier = "diamond";
  }
  markRareDiamonds(all);
  // hand fixes (tools/overrides.json): page views can't tell that "confiture" is an everyday word
  const fix = OVERRIDES[prompt.id] || {};
  for (const a of all) if (fix[a.label]) a.tier = fix[a.label];
  return { answers: [...generics, ...all], matched, added: fresh.length + generics.length };
}

// Short lists (closed sets, hand-written only): ~10% Copper, ~55% Sapphire, ~27% Emerald, the rest Ruby.
// Long lists: a few Copper, ~8% Sapphire, ~15% Emerald, and everything past that is Ruby.
function tierByRank(list) {
  const N = list.length, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let nQ, nA, nE;
  if (N < 150) {
    const S = E.TIER_SPLIT;
    nQ = Math.min(S.copper[2], Math.max(S.copper[1], Math.round(N * S.copper[0])));
    nA = Math.round(N * S.sapphire); nE = Math.round(N * S.emerald);
  } else {
    nQ = clamp(Math.round(N * 0.02), 3, 10); nA = clamp(Math.round(N * 0.08), 10, 60); nE = clamp(Math.round(N * 0.15), 15, 200);
  }
  list.forEach((a, r) => { a.tier = r < nQ ? "copper" : r < nQ + nA ? "sapphire" : r < nQ + nA + nE ? "emerald" : "ruby"; });
}

// On big lists the very rarest real answers are Diamonds too: the bottom ~2% by familiarity,
// only among answers that are already Ruby. More than one Diamond is fine; rarity decides.
function markRareDiamonds(list) {
  const rubies = list.filter((a) => a.tier === "ruby");
  if (list.length < 300 || rubies.length < 50) return;
  const n = Math.max(3, Math.round(list.length * 0.02));
  rubies.sort((x, y) => (x.score ?? 0) - (y.score ?? 0)).slice(0, n).forEach((a) => { a.tier = "diamond"; });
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
    const jobs = [...all.filter(({ src }) => src.kind !== "words" && src.kind !== "union").map(({ p, src }) => ({ id: p.id, src })),
      ...Object.entries(COMPONENTS).map(([id, src]) => ({ id, src }))];
    fs.writeFileSync(path.join(ROOT, "tools", "manifest.json"), JSON.stringify({ jobs, dicts: DICT }));
    console.log(`tools/manifest.json: ${jobs.length} lists to fetch`);
    return;
  }
  const wanted = (id) => !ONLY || ONLY.has(id) || [...ONLY].some((o) => o.endsWith("*") && id.startsWith(o.slice(0, -1)));
  const todo = all.filter(({ p }) => wanted(p.id));
  if (!todo.length) { console.log("Nothing to build. Check --only ids against tools/sources.mjs and tools/families.mjs."); return; }
  console.log(`Building ${todo.length} prompt${todo.length > 1 ? "s" : ""}… (downloads are cached, so it's safe to stop and re-run)\n`);
  if (todo.some(({ src }) => src.generics || src.kind === "union")) await dictionaries();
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
