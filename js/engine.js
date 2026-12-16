// Quarry On game engine: answer matching, rarity scoring, daily prompt selection.
// Pure functions only — no DOM, no network. Shared by the app and by tests.
(function (root) {
  "use strict";

  const CFG = root.FATHOM_CONFIG || {};
  const TZ = CFG.TIMEZONE || "Europe/London";
  const LAUNCH = CFG.LAUNCH_DATE || "2026-12-14";
  const PROMPTS_PER_DIVE = 7;
  const PRIOR_WEIGHT = 30;   // how many "virtual players" the built-in ordering is worth
  const ZIPF_S = 1.15;       // steepness of the built-in popularity curve
  const TAIL_SHARE = 0.0025; // the last-listed answer starts at this share (rarest tier)
  const METRES_PER_POINT = 10;

  // Tiers, from most to least familiar. Every accepted answer has ONE fixed tier, decided by how
  // familiar it is (its position in the prompt's list), not by how many players typed it today.
  const TIERS = [
    { key: "copper",   name: "Copper",   pts: 10,  color: "#D9844F", emoji: "🟫", desc: "The first answer that comes to mind" },
    { key: "opal",     name: "Opal",     pts: 15,  color: "#E9E4F5", emoji: "⬜", desc: "Looks precious, but loads of miners find it" },
    { key: "sapphire", name: "Sapphire", pts: 30,  color: "#3D7BFF", emoji: "🟦", desc: "A solid answer that sits with the crowd" },
    { key: "emerald",  name: "Emerald",  pts: 60,  color: "#2FD27F", emoji: "🟩", desc: "Uncommon, but still recognisable" },
    { key: "ruby",     name: "Ruby",     pts: 85,  color: "#FF3B6B", emoji: "🟥", desc: "A true deep cut few miners reach" },
    { key: "diamond",  name: "Diamond",  pts: 100, color: "#BDF3FF", emoji: "💎", desc: "The prompt's one hidden gem" },
  ];
  // Stone names used by older versions (answer files built before, answers saved before).
  const LEGACY = { quartz: "copper", pyrite: "opal", amethyst: "sapphire", surface: "copper", herring: "opal", shallows: "sapphire", reef: "emerald", abyss: "ruby", pearl: "diamond" };
  const TIER = Object.fromEntries(TIERS.map((t) => [t.key, t]));
  for (const k in LEGACY) TIER[k] = TIER[LEGACY[k]];
  // Share of a prompt's list (in order) given to each tier; the rest is Abyss.
  // Calibrated on Krillion's results tables: well-known answers (Fibula, Patella, Gouda, Gorgonzola)
  // are only Schooler there, so on a hand-written list most answers are Copper or Sapphire, Emerald
  // needs real knowledge, and Ruby is kept for the obscure last few.
  const TIER_SPLIT = { copper: [0.10, 3, 12], sapphire: 0.55, emerald: 0.27 };
  const MISS = { key: "miss", name: "Just rock", pts: 0, color: "#5A4E46", emoji: "⬛" };

  // ---------- text normalisation & matching ----------
  function normalize(s) {
    if (!s) return "";
    let t = String(s).toLowerCase();
    t = t.replace(/\([^)]*\)/g, " ");
    t = t.replace(/\+\+/g, " plus plus ").replace(/#/g, " sharp ").replace(/\+/g, " plus ").replace(/&/g, " and ");
    t = t.replace(/[øØ]/g, "o").replace(/[æÆ]/g, "ae").replace(/[œŒ]/g, "oe").replace(/ß/g, "ss").replace(/[đĐ]/g, "d").replace(/[łŁ]/g, "l").replace(/[þÞ]/g, "th").replace(/ı/g, "i");
    t = t.normalize("NFKD").replace(/[̀-ͯ]/g, "");
    t = t.replace(/['’`]/g, "");
    t = t.replace(/[^a-z0-9]+/g, " ").trim();
    t = t.replace(/^(the|a|an) /, "");
    return t.replace(/\s+/g, " ");
  }

  // Edit distance with swapped neighbours counting as one typo ("eagel" → "eagle").
  function levenshtein(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let pp = null, prev = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let rowMin = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (pp && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], pp[j - 2] + 1);
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return max + 1;
      pp = prev; prev = cur;
    }
    return prev[b.length];
  }

  const compiled = new Map();
  // Full worldwide answer lists built by tools/build-answers.mjs (answers/<id>.json), once loaded.
  const FULL = new Map();
  function setFull(id, data) { FULL.set(id, data); compiled.delete(id); }
  function hasFull(id) { return FULL.has(id); }

  const frCache = new Map();
  function frenchFor(id) {
    if (frCache.has(id)) return frCache.get(id);
    const raw = (root.FATHOM_FR || {})[id] || "";
    const out = raw ? raw.split(";").map((pair) => { const i = pair.lastIndexOf("="); return i < 0 ? ["", []] : [pair.slice(0, i), pair.slice(i + 1).split("|").filter(Boolean)]; }).filter(([l, f]) => l && f.length) : [];
    frCache.set(id, out);
    return out;
  }

  // Turns a prompt's answers into: list of {key, label, prior, tier} + alias lookup.
  function compile(prompt) {
    if (compiled.has(prompt.id)) return compiled.get(prompt.id);
    const answers = [];
    const alias = new Map();
    const add = (names, extra) => {
      names = names.map((x) => String(x).trim()).filter(Boolean);
      if (!names.length) return;
      const key = normalize(names[0]);
      if (!key || alias.has(key)) return; // duplicate of an earlier answer
      const idx = answers.length;
      answers.push(Object.assign({ key, label: names[0].replace(/\s*\([^)]*\)\s*/g, " ").trim() }, extra));
      for (const n of names) {
        const k = normalize(n);
        if (k && !alias.has(k)) alias.set(k, idx);
      }
    };
    const full = FULL.get(prompt.id);
    if (full) for (const e of full.answers) add([e.l, ...(e.a || [])], { fixedTier: e.t, desc: e.d || "" });
    else for (const chunk of prompt.a.split(";")) add(chunk.split("|"));
    // French names (js/prompts-fr.js): extra ways to type an answer that's already on the list
    // (an English name not on the list is added as a new answer, e.g. "Fete de la Musique")
    for (const [lbl, frs] of frenchFor(prompt.id)) {
      const k = normalize(lbl);
      if (!alias.has(k)) { add([lbl, ...frs]); continue; }
      for (const f of frs) { const fk = normalize(f); if (fk && !alias.has(fk)) alias.set(fk, alias.get(k)); }
    }
    // Built-in popularity: Zipf curve over the listed order. The curve is steepened for short lists
    // so the last-listed answers can still reach the rarest tier before any real data exists.
    const n = answers.length;
    const lastShare = (s) => { let t = 0; for (let r = 1; r <= n; r++) t += Math.pow(r, -s); return Math.pow(n, -s) / t; };
    let s = ZIPF_S;
    if (n > 1 && lastShare(s) > TAIL_SHARE) {
      let lo = s, hi = 4;
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (lastShare(mid) > TAIL_SHARE) lo = mid; else hi = mid; }
      s = hi;
    }
    let total = 0;
    answers.forEach((a, r) => { a.w = 1 / Math.pow(r + 1, s); total += a.w; });
    answers.forEach((a) => { a.prior = a.w / total; delete a.w; });
    // Fixed tiers: from the answer file when there is one, otherwise from list position…
    const nQ = Math.min(TIER_SPLIT.copper[2], Math.max(TIER_SPLIT.copper[1], Math.round(n * TIER_SPLIT.copper[0])));
    const nA = Math.round(n * TIER_SPLIT.sapphire), nE = Math.round(n * TIER_SPLIT.emerald);
    answers.forEach((a, r) => {
      a.tier = a.fixedTier && TIER[a.fixedTier] ? TIER[a.fixedTier]
        : r < nQ ? TIER.copper : r < nQ + nA ? TIER.sapphire : r < nQ + nA + nE ? TIER.emerald : TIER.ruby;
      delete a.fixedTier;
    });
    // …then the prompt's hand-picked gem and "too clever" traps.
    const sp = (root.FATHOM_SPECIALS || {})[prompt.id];
    if (sp) {
      const find = (lbl) => { const k = normalize(lbl); return alias.has(k) ? answers[alias.get(k)] : null; };
      for (const lbl of sp.clever || []) { const a = find(lbl); if (a) a.tier = TIER.opal; else if (root.console) console.warn("clever not in list", prompt.id, lbl); }
      if (sp.gem) { const a = find(sp.gem); if (a) a.tier = TIER.diamond; else if (root.console) console.warn("gem not in list", prompt.id, sp.gem); }
    }
    const byKey = new Map(answers.map((a) => [a.key, a]));
    const aliasKeys = [...alias.keys()];
    const noSpace = new Map();
    for (const k of aliasKeys) { const ns = k.replace(/ /g, ""); if (!noSpace.has(ns)) noSpace.set(ns, alias.get(k)); }
    const out = { answers, alias, byKey, aliasKeys, noSpace, full: !!full };
    compiled.set(prompt.id, out);
    return out;
  }

  // Returns the matched answer {key,label,prior} or null.
  function match(prompt, raw) {
    const c = compile(prompt);
    const n = normalize(raw);
    if (!n) return null;
    const tryKey = (k) => (c.alias.has(k) ? c.answers[c.alias.get(k)] : null);
    let hit = tryKey(n) || tryKey(n.replace(/es$/, "")) || tryKey(n.replace(/s$/, "")) || tryKey(n + "s") || tryKey(n.replace(/ /g, ""));
    if (hit) return hit;
    const nn = n.replace(/ /g, "");
    if (c.noSpace.has(nn)) return c.answers[c.noSpace.get(nn)];
    if (n.length < 4) return null;
    const maxD = n.length >= 9 ? 2 : n.length >= 4 ? 1 : 0; // strict: a wrong answer shouldn't be "corrected" into a lookalike
    let best = null, bestD = maxD + 1, tie = false;
    for (const k of c.aliasKeys) {
      if (k.length < 4) continue;
      const d = levenshtein(n, k, maxD);
      if (d < bestD) { best = c.alias.get(k); bestD = d; tie = false; }
      else if (d === bestD && c.alias.get(k) !== best) tie = true;
    }
    if (best !== null && bestD <= maxD && !tie) return c.answers[best];
    return null;
  }


  // Possible answers for what the player typed, best first.
  // exact = the input is unambiguously one answer's full name (accept straight away);
  // otherwise the app asks "Did you mean…?" with up to `max` options.
  function candidates(prompt, raw, max) {
    max = max || 4;
    const c = compile(prompt);
    const n = normalize(raw);
    if (!n) return { exact: null, list: [] };
    const nn = n.replace(/ /g, "");
    const variants = [n, n.replace(/es$/, ""), n.replace(/s$/, ""), n + "s"];
    for (const v of variants) if (c.byKey.has(v)) return { exact: c.byKey.get(v), list: [c.byKey.get(v)] };
    // another accepted name ("lab", "z8", "berger allemand") counts straight away too
    for (const v of variants) if (c.alias.has(v)) { const a = c.answers[c.alias.get(v)]; return { exact: a, list: [a] }; }
    if (c.noSpace.has(nn)) { const a = c.answers[c.noSpace.get(nn)]; if (a.key.replace(/ /g, "") === nn) return { exact: a, list: [a] }; }
    const best = new Map(); // answer index -> rank (lower is better)
    if (c.noSpace.has(nn)) best.set(c.noSpace.get(nn), 0);
    const put = (idx, r) => { if (!best.has(idx) || r < best.get(idx)) best.set(idx, r); };
    const maxD = n.length >= 9 ? 2 : n.length >= 4 ? 1 : 0; // strict: a wrong answer shouldn't be "corrected" into a lookalike
    // Index (built once per prompt): alias keys by length, and each word → the keys containing it.
    // Long lists (30,000 footballers) stay fast to search on a phone.
    if (!c.fz) {
      const byLen = new Map(), words = new Map();
      for (const k of c.aliasKeys) {
        if (!byLen.has(k.length)) byLen.set(k.length, []);
        byLen.get(k.length).push(k);
        for (const w of new Set(k.split(" "))) { if (!words.has(w)) words.set(w, []); words.get(w).push(k); }
      }
      c.fz = { byLen, words };
    }
    for (const v of variants) if (c.alias.has(v)) put(c.alias.get(v), 0);
    // the typed words appear whole inside a longer name ("muller" → Thomas Müller)
    // (also two characters with a digit: "z8" → BMW Z8, "f1" …)
    if (n.length >= 3 || (n.length === 2 && /\d/.test(n))) {
      const first = n.split(" ")[0];
      for (const k of c.fz.words.get(first) || []) if ((" " + k + " ").includes(" " + n + " ")) put(c.alias.get(k), 1);
    }
    if (n.length >= 4) {
      // the whole name with a typo or two
      for (let L = Math.max(3, n.length - maxD); L <= n.length + maxD; L++) {
        for (const k of c.fz.byLen.get(L) || []) {
          if (k[0] !== n[0]) continue; // a slip rarely hits the first letter; "thames" ≠ "rhames"
          const lim = k.length < 5 ? Math.min(1, maxD) : maxD;
          const d = levenshtein(n, k, lim);
          if (d <= lim) put(c.alias.get(k), 2 + d);
        }
      }
      // one word of a longer name with a typo ("verstapen" → Max Verstappen)
      for (const [w, keys] of c.fz.words) {
        // one slip only, and only on longer words ("thames" must not become River Thomas)
        if (w.length < 5 || w[0] !== n[0] || Math.abs(w.length - n.length) > 1) continue;
        const dw = levenshtein(n, w, 1);
        if (dw <= 1) for (const k of keys) if (k !== w) put(c.alias.get(k), 3 + dw);
      }
    }
    // Nothing close? A more specific version of a listed answer ("barn owl" when only "owl" is
    // listed, "pont de normandie bridge"…): offer the listed answer it contains, ending words first.
    if (!best.size && n.includes(" ")) {
      const words = n.split(" ");
      for (let len = words.length - 1; len >= 1 && !best.size; len--) {
        for (let st = words.length - len; st >= 0; st--) {
          const sub = words.slice(st, st + len).join(" ");
          if (sub.length < 3) continue;
          const v = [sub, sub.replace(/s$/, ""), sub + "s"];
          for (const x of v) if (c.alias.has(x)) best.set(c.alias.get(x), 5 + (words.length - st - len));
        }
      }
    }
    const list = [...best.entries()]
      .sort((x, y) => x[1] - y[1] || c.answers[y[0]].prior - c.answers[x[0]].prior)
      .slice(0, max).map(([i]) => c.answers[i]);
    return { exact: null, list };
  }

  // ---------- world model ----------
  // The "world": n simulated miners of mixed skill, all hunting for rare answers. Skill (Beta(2, 2.4),
  // most are middling players) sets the chance of each stone on a prompt; a stone the prompt doesn't
  // have is skipped; ~6% of prompts are missed. Calibrated so an average dig lands around 2,500 m, about 30% of
  // miners pass 2,900 m and ~1% pass 4,500 m, in line with how people rank on Krillion.
  const WORLD_MISS = 0.06;
  const WORLD_STONES = { // chance at skill 0 → at skill 1
    copper: [0.45, 0.08], opal: [0.08, 0.05], sapphire: [0.34, 0.26], emerald: [0.10, 0.30], ruby: [0.025, 0.27], diamond: [0.005, 0.04],
  };
  function worldModel(prompts, countsByPrompt, n, seed) {
    n = n || 10000;
    const r = mulberry32(seed || 12345);
    const present = prompts.map((p) => { const have = new Set(compile(p).answers.map((a) => a.tier.key)); return TIERS.filter((t) => have.has(t.key)); });
    const gamma = (k) => { let x = 0; for (let i = 0; i < Math.floor(k); i++) x -= Math.log(r() || 1e-9); const f = k - Math.floor(k); if (f) x += f * -Math.log(r() || 1e-9); return x; };
    const depths = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = gamma(2), b = gamma(2.4), k = a / (a + b);
      let total = 0;
      for (const tiers of present) {
        if (r() < WORLD_MISS || !tiers.length) continue;
        let sum = 0;
        const w = tiers.map((t) => { const [lo, hi] = WORLD_STONES[t.key]; const v = lo + (hi - lo) * k; sum += v; return v; });
        let u = r() * sum, j = 0;
        while (j < w.length - 1 && (u -= w[j]) > 0) j++;
        total += tiers[j].pts;
      }
      depths[i] = total * METRES_PER_POINT;
    }
    let m = 0; for (const d of depths) m += d; m /= n;
    let v = 0; for (const d of depths) v += (d - m) * (d - m); v /= n;
    return { depths, mean: m, sd: Math.sqrt(v), n };
  }
  function percentileIn(depths, x) {
    let below = 0, eq = 0;
    for (const d of depths) { if (d < x) below++; else if (d === x) eq++; }
    return (below + eq / 2) / depths.length;
  }

  // ---------- rarity ----------
  // counts: Map/obj answerKey -> number of players who gave it (for this prompt, in this pool).
  function share(prompt, key, counts) {
    const c = compile(prompt);
    const a = c.byKey.get(key);
    if (!a) return null;
    let N = 0;
    for (const k in counts) N += counts[k];
    const n = counts[key] || 0;
    return (n + PRIOR_WEIGHT * a.prior) / (N + PRIOR_WEIGHT);
  }
  function scoreAnswer(prompt, key, counts) {
    if (!key) return { tier: MISS, share: null, real: null, n: 0, pts: 0 };
    const a = compile(prompt).byKey.get(key);
    if (!a) return { tier: MISS, share: null, real: null, n: 0, pts: 0 };
    let N = 0;
    for (const k in counts || {}) N += counts[k];
    const tier = a.tier;
    return { tier, share: share(prompt, key, counts || {}), real: N ? ((counts[key] || 0) / N) : null, n: N, pts: tier.pts };
  }
  // Most common answers for a prompt, blending real counts with the built-in prior.
  function topAnswers(prompt, counts, n) {
    const c = compile(prompt);
    const list = c.answers.map((a) => ({ key: a.key, label: a.label, share: share(prompt, a.key, counts), count: counts[a.key] || 0 }));
    list.sort((x, y) => y.share - x.share);
    return list.slice(0, n || 3);
  }
  function label(prompt, key) {
    const a = compile(prompt).byKey.get(key);
    return a ? a.label : String(key || "").replace(/\b\w/g, (m) => m.toUpperCase());
  }

  // ---------- days & daily prompt selection ----------
  function londonDate(d) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d || new Date());
    const g = (t) => parts.find((p) => p.type === t).value;
    return `${g("year")}-${g("month")}-${g("day")}`;
  }
  function addDays(iso, n) {
    const d = new Date(iso + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function dayNumber(iso) {
    const a = Date.parse(LAUNCH + "T12:00:00Z"), b = Date.parse(iso + "T12:00:00Z");
    return Math.round((b - a) / 86400000) + 1;
  }
  function msUntilNextDay() {
    const now = new Date();
    const today = londonDate(now);
    // binary search for the next local midnight (DST-safe)
    let lo = now.getTime(), hi = now.getTime() + 26 * 3600000;
    while (hi - lo > 1000) {
      const mid = Math.floor((lo + hi) / 2);
      if (londonDate(new Date(mid)) === today) lo = mid; else hi = mid;
    }
    return hi - now.getTime();
  }

  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffled(arr, seed) {
    const r = mulberry32(seed), a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  // Prompts for a day: walk through shuffled "decks" of the whole bank so nothing repeats until the bank is used up.
  function dailyPrompts(iso, bank) {
    bank = bank || root.FATHOM_PROMPTS;
    const ids = bank.map((p) => p.id).sort();
    const N = ids.length;
    const start = (dayNumber(iso) - 1) * PROMPTS_PER_DIVE; // may be negative before launch; handled below
    const out = [];
    const seen = new Set();
    for (let pos = start; out.length < PROMPTS_PER_DIVE; pos++) {
      const deck = Math.floor(pos / N);
      const id = shuffled(ids, 9173 + deck * 7919)[((pos % N) + N) % N];
      if (!seen.has(id)) { seen.add(id); out.push(id); }
    }
    const byId = new Map(bank.map((p) => [p.id, p]));
    return out.map((id) => byId.get(id));
  }
  function randomPrompts(bank, n) {
    bank = bank || root.FATHOM_PROMPTS;
    return shuffled(bank, (Math.random() * 1e9) | 0).slice(0, n || PROMPTS_PER_DIVE);
  }
  function promptById(id) {
    return (root.FATHOM_PROMPTS || []).find((p) => p.id === id) || null;
  }

  // Score a full dive. picks: [{promptId, key}], countsByPrompt: {promptId: {key: n}}
  function scoreDive(picks, countsByPrompt) {
    let pts = 0;
    const rows = picks.map((p) => {
      const prompt = promptById(p.promptId);
      // A stored tier (saved when the answer was given) wins, so old digs score the same
      // without downloading old answer files.
      const stored = p.tier === "miss" ? MISS : p.tier && TIER[p.tier]; // TIER also knows the old stone names
      const s = stored ? { tier: stored, pts: stored.pts, share: null, real: null, n: 0 }
        : prompt ? scoreAnswer(prompt, p.key, (countsByPrompt && countsByPrompt[p.promptId]) || {}) : { tier: MISS, pts: 0, share: null };
      pts += s.pts;
      return Object.assign({ promptId: p.promptId, key: p.key }, s);
    });
    return { pts, depth: pts * METRES_PER_POINT, rows };
  }

  root.FathomEngine = {
    TIERS, TIER, TIER_SPLIT, MISS, PROMPTS_PER_DIVE, METRES_PER_POINT, PRIOR_WEIGHT,
    setFull, hasFull, normalize, match, candidates, worldModel, percentileIn, compile, share, scoreAnswer, topAnswers, label,
    londonDate, addDays, dayNumber, msUntilNextDay, dailyPrompts, randomPrompts, promptById, scoreDive,
    mulberry32, shuffled,
  };
})(typeof window !== "undefined" ? window : globalThis);
