// Quarry On — UI. Vanilla JS, no build step.
(function () {
  "use strict";
  const E = window.FathomEngine;
  const CFG = window.FATHOM_CONFIG || {};
  const SECS = CFG.SECONDS_PER_PROMPT || 25;
  const { lsGet, lsSet } = window.FathomStore;
  const MAX_DEPTH = 7 * 100 * E.METRES_PER_POINT;

  // ------------------------------------------------------------------ tiny DOM helper
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "html") el.innerHTML = v; // static markup only, never user data
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const $app = () => document.getElementById("app");

  // ------------------------------------------------------------------ settings & formatting
  const DEFAULT_SETTINGS = { units: "m", sound: true, reduceMotion: false, autoNext: false };
  let settings = Object.assign({}, DEFAULT_SETTINGS, lsGet("fathom-settings", {}));
  function saveSettings() { lsSet("fathom-settings", settings); applySettings(); }
  function applySettings() {
    document.documentElement.classList.toggle("reduce-motion", !!settings.reduceMotion);
  }
  function fmtDepth(m) {
    if (settings.units === "ft") return Math.round(m * 3.28084).toLocaleString("en-GB") + " ft";
    if (settings.units === "fa") return Math.round(m / 1.8288).toLocaleString("en-GB") + " fathoms";
    return Math.round(m).toLocaleString("en-GB") + " m";
  }
  function pct(x) {
    if (x == null) return "";
    const p = x * 100;
    if (p >= 10) return Math.round(p) + "%";
    if (p >= 1) return p.toFixed(1) + "%";
    return p < 0.1 ? "<0.1%" : p.toFixed(1) + "%";
  }
  const AV_COLORS = ["#ffb547", "#e8e1d5", "#a66cff", "#2fd27f", "#ff3b6b", "#bdf3ff", "#d4af37", "#ff8a5b"];
  function avatar(name, id, done) {
    let hsh = 0; for (const c of String(id || name)) hsh = (hsh * 31 + c.charCodeAt(0)) >>> 0;
    return h("div", { class: "av", style: { background: AV_COLORS[hsh % AV_COLORS.length] } }, (name || "?").trim().charAt(0).toUpperCase(), done ? h("span", { class: "tick" }, "✓") : null);
  }
  function chip(tier) { return h("span", { class: "chip" + (tier.key === "miss" ? " dark" : ""), style: { background: tier.color } }, h("span", { class: "chip-gem", html: gemSVG(Object.assign({}, tier, { color: "rgba(0,0,0,.55)" })) }), tier.name); }
  function toast(msg) {
    document.querySelectorAll(".toast").forEach((t) => t.remove());
    const t = h("div", { class: "toast", role: "status" }, msg);
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }
  function sheet(title, body, buttons) {
    return new Promise((resolve) => {
      const bg = h("div", { class: "sheet-bg", onclick: (e) => { if (e.target === bg) { bg.remove(); resolve(null); } } },
        h("div", { class: "sheet", role: "dialog", "aria-modal": "true" },
          h("h3", null, title), body ? h("p", { class: "muted" }, body) : null,
          h("div", { class: "btns" }, buttons.map((b) => h("button", { class: "btn block " + (b.cls || ""), onclick: () => { bg.remove(); resolve(b.value); } }, b.label)))));
      document.body.appendChild(bg);
    });
  }

  // ------------------------------------------------------------------ sound (generated, no files)
  let actx = null;
  function beep(freqs, dur, type, vol) {
    if (!settings.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = actx.currentTime;
      freqs.forEach((f, i) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = type || "sine"; o.frequency.value = f;
        const st = t0 + i * dur * 0.8;
        g.gain.setValueAtTime(0.0001, st);
        g.gain.exponentialRampToValueAtTime(vol || 0.12, st + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
        o.connect(g).connect(actx.destination); o.start(st); o.stop(st + dur + 0.02);
      });
    } catch (e) { /* audio unavailable */ }
  }
  const sfx = {
    // pick strike, then a crystal chime that rises with the stone's value
    tier(t) {
      beep([1900, 1400], 0.04, "square", 0.03);
      const base = { copper: 440, opal: 494, sapphire: 659, emerald: 784, ruby: 880, diamond: 1047 }[t.key] || 330;
      setTimeout(() => beep(t.key === "diamond" ? [base, base * 1.26, base * 1.5, base * 2] : [base, base * 1.5], 0.22, "triangle", 0.09), 280);
    },
    bad() { beep([140, 110], 0.12, "square", 0.05); },
    tick() { beep([880], 0.05, "sine", 0.04); },
    miss() { beep([1900, 1400], 0.04, "square", 0.03); setTimeout(() => beep([150, 110], 0.18, "triangle", 0.08), 250); },
  };

  // ------------------------------------------------------------------ icons
  const ICON = {
    dive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20 14.5 9.5"/><path d="M8.5 4.5c3.8-1.6 8 0 11 3.5"/><path d="M12 7l5 5"/></svg>',
    friends: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5.5 6.5-5.5s5.7 2.1 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.6.2 4.3 2 5 4.9"/></svg>',
    stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 20V11"/><path d="M12 20V4"/><path d="M19 20v-6"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10"/><path d="M18 7h2"/><circle cx="16" cy="7" r="2"/><path d="M4 17h4"/><path d="M12 17h8"/><circle cx="10" cy="17" r="2"/></svg>',
  };
  const LOGO = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 54 L30 32" stroke="#8a6a46" stroke-width="6" stroke-linecap="round"/><path d="M14 22c10-8 24-7 34 3" stroke="#cdbba6" stroke-width="6" fill="none" stroke-linecap="round"/><g transform="translate(34 30)"><path d="M0 8 L7 0 H21 L28 8 L14 28 Z" fill="#bdf3ff"/><path d="M7 0 H21 L14 8 Z" fill="#fff" opacity=".7"/><path d="M0 8 H28 L14 28 Z" fill="#7fd8f0" opacity=".55"/><path d="M14 8 L14 28 L28 8 Z" fill="#3aa6c9" opacity=".5"/></g><circle cx="56" cy="24" r="2.2" fill="#ffb547"/></svg>';

  // ------------------------------------------------------------------ background
  let depthNow = 0;
  function setDepth(frac) {
    depthNow = Math.max(0, Math.min(1, frac));
    document.documentElement.style.setProperty("--depth", depthNow.toFixed(3));
    placeChips();
  }
  // Stone illustrations, one shape per tier, drawn in a 100×100 box.
  const GEMS = {
    copper: (c) => `<path d="M20 62C16 44 30 26 48 24 66 22 84 34 81 54 78 72 63 83 45 81 31 80 23 72 20 62Z" fill="${c}"/><path d="M30 40C36 31 46 28 55 29 48 33 40 38 34 47Z" fill="#fff" opacity=".45"/><path d="M81 54C78 72 63 83 45 81 58 76 70 66 74 52Z" fill="#000" opacity=".25"/><circle cx="62" cy="44" r="5" fill="#4fb39a" opacity=".7"/><circle cx="38" cy="64" r="3.5" fill="#4fb39a" opacity=".6"/><circle cx="55" cy="66" r="2.5" fill="#fff" opacity=".4"/>`,
    opal: (c) => `<ellipse cx="50" cy="54" rx="35" ry="29" fill="${c}"/><circle cx="36" cy="50" r="9" fill="#ff9ad5" opacity=".55"/><circle cx="58" cy="44" r="10" fill="#7ef0d8" opacity=".5"/><circle cx="64" cy="63" r="8" fill="#8fb6ff" opacity=".55"/><circle cx="44" cy="66" r="7" fill="#ffe58a" opacity=".5"/><path d="M26 44C32 32 46 27 60 29" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" opacity=".8"/><ellipse cx="50" cy="54" rx="35" ry="29" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.5"/>`,
    sapphire: (c) => `<path d="M30 16H70Q84 16 84 30V70Q84 84 70 84H30Q16 84 16 70V30Q16 16 30 16Z" fill="${c}"/><path d="M34 32H66V68H34Z" fill="#fff" opacity=".2"/><path d="M30 16H70L66 32H34Z" fill="#fff" opacity=".5"/><path d="M84 30V70L66 68V32Z" fill="#000" opacity=".22"/><path d="M30 84H70L66 68H34Z" fill="#000" opacity=".32"/><path d="M16 30 34 32 34 68 16 70Z" fill="#fff" opacity=".14"/><path d="M34 32 50 50 66 32M34 68 50 50 66 68" stroke="#fff" stroke-opacity=".35" stroke-width="1.2" fill="none"/>`,
    emerald: (c) => `<path d="M30 14H70L84 28V72L70 86H30L16 72V28Z" fill="${c}"/><path d="M36 26H64V74H36Z" fill="#fff" opacity=".22"/><path d="M30 14H70L64 26H36Z" fill="#fff" opacity=".45"/><path d="M84 28V72L64 74V26Z" fill="#000" opacity=".2"/><path d="M30 86H70L64 74H36Z" fill="#000" opacity=".28"/><path d="M16 28 36 26 36 74 16 72Z" fill="#fff" opacity=".12"/>`,
    ruby: (c) => `<ellipse cx="50" cy="52" rx="32" ry="38" fill="${c}"/><ellipse cx="50" cy="48" rx="17" ry="20" fill="#fff" opacity=".2"/><path d="M50 14 67 33 50 28 33 33Z" fill="#fff" opacity=".45"/><path d="M82 52 67 33 67 71Z" fill="#000" opacity=".18"/><path d="M50 90 67 71 50 76 33 71Z" fill="#000" opacity=".3"/><path d="M18 52 33 33 33 71Z" fill="#fff" opacity=".14"/>`,
    diamond: (c) => `<path d="M14 36 32 16H68L86 36 50 92Z" fill="${c}"/><path d="M32 16H68L50 36Z" fill="#fff" opacity=".75"/><path d="M14 36 32 16 50 36Z" fill="#fff" opacity=".35"/><path d="M86 36 68 16 50 36Z" fill="#000" opacity=".08"/><path d="M14 36H50L50 92Z" fill="#fff" opacity=".18"/><path d="M86 36H50L50 92Z" fill="#3aa6c9" opacity=".45"/><path d="M32 36 50 92 68 36" stroke="#fff" stroke-opacity=".5" fill="none" stroke-width="1.5"/><path d="M14 36H86" stroke="#fff" stroke-opacity=".7" stroke-width="1.5"/>`,
    miss: () => `<path d="M16 74 24 42 46 28 72 32 86 56 78 80 42 86Z" fill="#5a4e46"/><path d="M24 42 46 28 50 50Z" fill="#fff" opacity=".12"/><path d="M86 56 78 80 50 50Z" fill="#000" opacity=".25"/>`,
  };
  function gemSVG(tier, extra) {
    const k = GEMS[tier.key] ? tier.key : "miss";
    return `<svg viewBox="0 0 100 100" aria-hidden="true">${GEMS[k](tier.color)}${extra || ""}</svg>`;
  }
  function gemRow(rows, small) {
    return h("div", { class: "gemrow" + (small ? " sm" : ""), html: rows.map((r) => gemSVG(r.tier)).join("") });
  }
  // Rock splits in two, the stone pops out and catches the light.
  let gemUid = 0;
  function unearth(tier) {
    const dud = tier.key === "miss";
    const rockL = `<path class="rock-l" d="M10 78 18 40 44 24 52 30 46 54 52 86 30 90Z" fill="#8c7563" stroke="#b29a82" stroke-width="1.5"/><path class="rock-l" d="M18 40 44 24 40 46Z" fill="#a8907a"/><path class="rock-l" d="M20 70 30 60" stroke="#5a4a3e" stroke-width="2"/>`;
    const rockR = `<path class="rock-r" d="M52 30 74 28 92 54 84 82 52 86 46 54Z" fill="#76614f" stroke="#a08870" stroke-width="1.5"/><path class="rock-r" d="M74 28 92 54 66 50Z" fill="#94806b"/><path class="rock-r" d="M70 70 80 64" stroke="#4e4036" stroke-width="2"/>`;
    if (dud) return h("div", { class: "unearth dud", html: `<svg viewBox="0 0 100 100">${rockL}${rockR}</svg>` });
    const id = "gc" + ++gemUid;
    const body = GEMS[tier.key](tier.color);
    const clip = body.replace(/<\/?g[^>]*>/g, "");
    const sparks = tier.key === "copper" || tier.key === "opal" ? "" : [[18, 22], [82, 18], [88, 70], [12, 66]].map(([x, y], n) => `<path class="spark" style="animation-delay:${0.9 + n * 0.25}s" d="M${x} ${y - 6}L${x + 1.6} ${y - 1.6} ${x + 6} ${y} ${x + 1.6} ${y + 1.6} ${x} ${y + 6} ${x - 1.6} ${y + 1.6} ${x - 6} ${y} ${x - 1.6} ${y - 1.6}Z" fill="${tier.color}"/>`).join("");
    return h("div", { class: "unearth", html: `<svg viewBox="0 0 100 100"><defs><clipPath id="${id}">${clip}</clipPath></defs>
      <g class="gem" style="--c:${tier.color}">${body}<g clip-path="url(#${id})"><rect class="shine" x="20" y="-10" width="16" height="120" fill="#fff" opacity=".55"/></g></g>${sparks}${rockL}${rockR}</svg>` });
  }

  // Wavy rock strata, generated once; also used as the shaft wall in the descent.
  function strataSVG(w, hgt, bands, seed) {
    const r = E.mulberry32(seed);
    const cols = ["#3b2a1d", "#2d2016", "#4a3322", "#251a12", "#3a2d24", "#1f1611", "#43301f"];
    let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${hgt}" preserveAspectRatio="none">`;
    const bh = hgt / bands;
    for (let b = 0; b < bands; b++) {
      const y = b * bh, amp = 6 + r() * 14, ph = r() * 6;
      let d = `M0 ${y + amp}`;
      for (let x = 0; x <= w; x += w / 12) d += ` L${x.toFixed(0)} ${(y + amp + Math.sin(x / w * 6 + ph) * amp + (r() - 0.5) * 4).toFixed(1)}`;
      d += ` L${w} ${hgt} L0 ${hgt}Z`;
      out += `<path d="${d}" fill="${cols[b % cols.length]}"/>`;
      for (let k = 0; k < 5; k++) out += `<circle cx="${(r() * w).toFixed(0)}" cy="${(y + bh * 0.5 + r() * bh * 0.4).toFixed(0)}" r="${(1 + r() * 3).toFixed(1)}" fill="#000" opacity=".25"/>`;
    }
    return out + "</svg>";
  }
  // The rock wall is one tall layer that scrolls up as you dig deeper (CSS var --depth).
  // Stones you dig up are left in the wall as chips at the depth you found them, so the
  // background only ever shows stones you've earned, and the rare ones sit deep down.
  const WALL_VH = 300; // how far the wall scrolls between the surface and a perfect dig
  let mineLayer = null, mineChips = null, todayFinds = [];
  function buildMine() {
    const m = h("div", { class: "mine", "aria-hidden": "true" }, h("div", { class: "lantern" }));
    mineChips = h("div", { class: "chips" });
    mineLayer = h("div", { class: "layer" }, mineChips);
    m.prepend(mineLayer);
    for (let i = 0; i < 26; i++) m.appendChild(h("div", { class: "dust", style: { left: Math.random() * 100 + "%", animationDuration: 10 + Math.random() * 16 + "s", animationDelay: -Math.random() * 24 + "s", opacity: 0.4 + Math.random() * 0.6 } }));
    document.body.prepend(m);
    const tile = (svg) => `url("data:image/svg+xml;utf8,${svg.replace(/"/g, "'").replace(/#/g, "%23")}")`;
    document.documentElement.style.setProperty("--strata", tile(strataSVG(400, 900, 11, 42)));
    document.documentElement.style.setProperty("--rock", tile(strataSVG(400, 520, 7, 7)));
  }
  // rows: scored picks in order [{tier, promptId}] for the dig being shown
  function setFinds(rows) {
    if (!mineChips) return;
    const kids = [];
    let pts = 0;
    (rows || []).forEach((r, i) => {
      if (!r || !r.tier) return;
      pts += r.tier.pts || 0;
      if (r.tier.key === "miss") return;
      const frac = Math.min(1, (pts * E.METRES_PER_POINT) / MAX_DEPTH);
      const rnd = E.mulberry32(((r.promptId || "x").split("").reduce((a, c) => a * 31 + c.charCodeAt(0), 7) + i * 977) >>> 0);
      const n = { copper: 3, opal: 3, sapphire: 3, emerald: 3, ruby: 4, diamond: 5 }[r.tier.key] || 3;
      for (let k = 0; k < n; k++) {
        const size = 12 + rnd() * (r.tier.key === "diamond" ? 20 : 14);
        const chip = h("div", { class: "chipstone" + (r.tier.key === "diamond" ? " big" : ""), html: gemSVG(r.tier), style: {
          left: (4 + rnd() * 88).toFixed(1) + "%",
          width: size.toFixed(0) + "px", height: size.toFixed(0) + "px", "--c": r.tier.color,
          transform: `rotate(${(rnd() * 80 - 40).toFixed(0)}deg)`, animationDelay: (rnd() * 4).toFixed(2) + "s",
        } });
        chip.dataset.y = (frac * WALL_VH + 52 + rnd() * 34).toFixed(1); // its place in the wall, in vh from the surface
        kids.push(chip);
      }
    });
    mineChips.replaceChildren(...kids);
    placeChips();
  }
  // The wall is only ever one screen tall (tall layers break painting on iPhones): the strata
  // scroll by background position and each chip is placed relative to the current depth.
  function placeChips() {
    if (!mineChips) return;
    const off = depthNow * WALL_VH;
    for (const c of mineChips.children) {
      const y = Number(c.dataset.y) - off;
      c.style.top = y.toFixed(1) + "vh";
      c.style.visibility = y < -15 || y > 115 ? "hidden" : "";
    }
  }
  function scoredRows(picks, counts) { return E.scoreDive((picks || []).filter(Boolean), counts || {}).rows; }


  // ------------------------------------------------------------------ app state
  let store = null;
  let me = null;
  let today = E.londonDate();
  let currentTab = "home";
  let game = null; // active dive
  let timerHandle = null;
  let countdownHandle = null;

  function clearTimers() { clearInterval(timerHandle); timerHandle = null; clearInterval(countdownHandle); countdownHandle = null; }

  function mount(...nodes) {
    clearTimers();
    const app = $app();
    app.replaceChildren(...nodes);
    window.scrollTo(0, 0);
  }
  function loadingScreen() { mount(h("div", { class: "screen" }, h("div", { class: "loading" }, h("div", { class: "spin" })))); }
  function errorScreen(err) {
    mount(h("div", { class: "screen" }, h("div", { class: "card", style: { marginTop: "20vh" } },
      h("h3", null, "Something went wrong"), h("p", { class: "muted" }, String(err && err.message || err)),
      h("button", { class: "btn primary block", onclick: () => location.reload() }, "Try again"))));
  }
  async function safely(fn) {
    try { return await fn(); } catch (e) { console.error(e); toast(e.message || "Something went wrong"); return null; }
  }

  function tabbar() {
    const tabs = [["home", "Dig", ICON.dive], ["friends", "Friends", ICON.friends], ["stats", "Stats", ICON.stats], ["settings", "Settings", ICON.settings]];
    return h("nav", { class: "tabbar" }, h("div", { class: "inner" }, tabs.map(([k, label, icon]) =>
      h("button", { class: "tab" + (currentTab === k ? " on" : ""), onclick: () => go(k), "aria-label": label }, h("span", { html: icon }), label))));
  }
  function go(tab) {
    currentTab = tab;
    game = null;
    setDepth(0);
    setFinds(todayFinds);
    if (tab === "home") return renderHome();
    if (tab === "friends") return renderFriends();
    if (tab === "stats") return renderStats();
    if (tab === "settings") return renderSettings();
  }
  function brandBar(right) {
    return h("div", { class: "topbar" }, h("div", { class: "brand" }, h("span", { html: LOGO }), "Quarry On"), right || null);
  }
  function demoBanner() {
    return store.demo ? h("div", { class: "banner" }, "Demo mode: the other miners are simulated on this phone. Add your Supabase keys to play with real friends.") : null;
  }

  // ------------------------------------------------------------------ onboarding
  function renderOnboarding() {
    setDepth(0);
    const input = h("input", { class: "input", placeholder: "Your name", maxlength: "20", autocomplete: "nickname", enterkeyhint: "go" });
    const go_ = async () => {
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      btn.disabled = true;
      const r = await safely(() => store.setName(name));
      btn.disabled = false;
      if (r) { me = r; await maybeAddFromLink(); go("home"); }
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go_(); });
    const btn = h("button", { class: "btn primary block", onclick: go_ }, "Start digging");
    mount(h("div", { class: "screen" },
      h("div", { style: { marginTop: "12vh", textAlign: "center" } }, h("span", { html: LOGO, style: { display: "inline-block", width: "88px", height: "88px" } })),
      h("h1", { class: "center" }, "Quarry On"),
      h("p", { class: "center muted", style: { margin: "4px 10px 28px" } }, "Seven prompts a day. Every answer digs, but the ones nobody else thinks of strike the rarest stones."),
      h("div", { class: "card" }, h("p", { class: "faint", style: { marginTop: 0 } }, "What should friends see you as?"), input, h("div", { style: { height: "12px" } }), btn),
      demoBanner() ? h("div", { style: { marginTop: "14px" } }, demoBanner()) : null));
    setTimeout(() => input.focus(), 300);
  }

  async function maybeAddFromLink() {
    const code = new URLSearchParams(location.search).get("add");
    if (!code) return;
    history.replaceState(null, "", location.pathname);
    if (me && me.code && code.toUpperCase() === me.code) return;
    const ok = await sheet("Add friend?", `Add the miner with code ${code.toUpperCase()} as a friend? You'll see each other's digs.`, [{ label: "Add friend", value: true, cls: "primary" }, { label: "Not now", value: false, cls: "ghost" }]);
    if (ok) { const f = await safely(() => store.addFriend(code)); if (f) toast(`${f.name} added`); }
  }

  // ------------------------------------------------------------------ daily state
  async function loadToday() {
    today = E.londonDate();
    const prompts = E.dailyPrompts(today);
    const mine = (await store.myAnswers(today, today)) || [];
    await window.FathomStore.loadAnswers([...prompts.map((p) => p.id), ...mine.map((a) => a.prompt_id)]);
    const picks = [];
    for (const a of mine) {
      picks[a.idx] = { promptId: a.prompt_id, key: a.answer_key, raw: a.raw, tier: a.tier };
      const p = E.promptById(a.prompt_id);
      if (p) prompts[a.idx] = p; // keep what was actually played if the bank changed mid-day
    }
    const done = picks.filter(Boolean).length;
    todayFinds = scoredRows(picks);
    return { prompts, picks, done };
  }

  // ------------------------------------------------------------------ home
  async function renderHome() {
    currentTab = "home";
    loadingScreen();
    const st = await safely(loadToday);
    if (!st) return errorScreen("Couldn't load today's dig.");
    setFinds(todayFinds);
    const n = E.dayNumber(today);
    const finished = st.done >= E.PROMPTS_PER_DIVE;
    const dots = h("div", { class: "dots" }, Array.from({ length: 7 }, (_, i) => {
      const p = st.picks[i];
      return h("span", { style: p ? { background: p.key ? "var(--accent)" : "#3a4660" } : null });
    }));
    const cd = h("div", { class: "countdown num" });
    const tickCd = () => {
      const ms = E.msUntilNextDay();
      if (E.londonDate() !== today) return renderHome();
      const hh = Math.floor(ms / 3600000), mm = Math.floor((ms % 3600000) / 60000), ss = Math.floor((ms % 60000) / 1000);
      cd.textContent = `Next dig in ${hh}h ${String(mm).padStart(2, "0")}m ${String(ss).padStart(2, "0")}s`;
    };

    const mainBtn = finished
      ? h("button", { class: "btn primary block", onclick: () => showDailyResults() }, "See today's haul")
      : h("button", { class: "btn primary block", onclick: () => startDaily() }, st.done ? `Continue dig (${st.done}/7)` : "Start today's dig");

    const friendsCard = h("div", { class: "card" }, h("div", { class: "empty" }, "Loading friends…"));
    const content = h("div", { class: "screen" },
      brandBar(h("button", { class: "icon-btn", "aria-label": "How to play", onclick: howToPlay }, "?")),
      demoBanner(),
      h("div", { class: "card hero" },
        h("div", { class: "faint" }, `Dig #${Math.max(1, n)} · ${new Date(today + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}`),
        h("h1", null, finished ? "Back at the surface" : st.done ? "Mid-shift" : "Today's dig"),
        h("div", { class: "muted" }, finished ? "See what you dug up and where you rank." : "7 prompts · 25 seconds each · rare answers dig deepest"),
        dots, mainBtn, cd),
      h("h2", null, "Friends today"), friendsCard,
      h("h2", null, "Unlimited"),
      h("div", { class: "card" },
        h("div", { class: "row" }, h("div", { class: "spacer" }, h("div", { style: { fontWeight: 750 } }, "Practice dig"), h("div", { class: "faint" }, "7 random prompts. Doesn't affect your stats.")),
          h("button", { class: "btn sm", onclick: () => startPractice() }, "Dig"))),
    );
    mount(content, tabbar());
    tickCd(); countdownHandle = setInterval(tickCd, 1000);

    const fr = await safely(() => store.friends(today));
    if (!fr) return;
    if (!fr.length) {
      friendsCard.replaceChildren(h("div", { class: "row" }, h("div", { class: "spacer muted" }, "Add friends to compare digs."), h("button", { class: "btn sm", onclick: () => go("friends") }, "Add")));
    } else {
      friendsCard.replaceChildren(h("div", { class: "friends-strip" }, fr.map((f) => h("div", { class: "av-wrap" }, avatar(f.name, f.id, Number(f.answered) >= 7), h("span", null, f.name)))),
        h("div", { class: "faint", style: { marginTop: "8px" } }, `${fr.filter((f) => Number(f.answered) >= 7).length} of ${fr.length} have dug today`));
    }
  }

  function howToPlay() {
    const body = h("div", null,
      h("p", { class: "muted", style: { marginTop: 0 } }, "Each day everyone gets the same 7 prompts, like “Name a fruit”. You have 25 seconds to type an answer for each. Any answer on the list is accepted. If yours isn't, try another before the clock runs out."),
      h("p", { class: "muted" }, "Every accepted answer is a fixed stone based on how familiar it is. The less obvious your answer, the rarer the stone and the deeper you dig:"),
      h("div", { class: "tiers-legend" }, [...E.TIERS].reverse().map((t) => h("div", { class: "t", style: { alignItems: "flex-start" } }, chip(t), h("div", null, h("b", { class: "num" }, `+${t.pts} pts`), h("div", { class: "faint" }, t.desc))))),
      h("p", { class: "faint" }, "Each point is 10 m of depth, so a perfect dig reaches 7,000 m. Each prompt hides exactly one Diamond. After your dig, the answer table shows which answers were which stone."));
    const bg = h("div", { class: "sheet-bg", onclick: (e) => { if (e.target === bg) bg.remove(); } },
      h("div", { class: "sheet", style: { maxHeight: "88dvh", overflowY: "auto" } }, h("h3", null, "How to play"), body,
        h("div", { class: "btns" }, h("button", { class: "btn primary block", onclick: () => bg.remove() }, "Got it"))));
    document.body.appendChild(bg);
  }

  function hintFor(p) { return (window.FATHOM_HINTS || {})[p.id] || p.h || ""; }

  // ------------------------------------------------------------------ dive transition
  // Full-screen mine-lift interlude between prompts: the cage drops past the shaft walls with
  // falling pebbles and the new depth. `mid` swaps the screen underneath while the overlay is opaque.
  function descend(big, small, depthM, mid, up) {
    if (settings.reduceMotion) { mid(); return; }
    beep(up ? [196, 262, 330] : [262, 196, 147], 0.16, "triangle", 0.05); // winch
    const ov = h("div", { class: "descend" + (up ? " up" : ""), "aria-hidden": "true" },
      h("div", { class: "shaft" }), h("div", { class: "beam l" }), h("div", { class: "beam r" }), h("div", { class: "light" }),
      h("div", { class: "cage" }, h("div", { class: "bars" }),
        h("div", { class: "descend-small" }, small),
        h("div", { class: "descend-big" }, big),
        depthM != null ? h("div", { class: "descend-depth num" }, fmtDepth(depthM)) : null));
    for (let i = 0; i < 12; i++) {
      ov.appendChild(h("i", { class: "pebble", style: { left: 12 + Math.random() * 76 + "%", animationDelay: Math.random() * 0.5 + "s", animationDuration: 0.5 + Math.random() * 0.5 + "s", transform: `scale(${0.6 + Math.random()})` } }));
    }
    document.body.appendChild(ov);
    setTimeout(() => { mid(); ov.classList.add("out"); }, 900);
    setTimeout(() => ov.remove(), 1300);
  }

  // ------------------------------------------------------------------ the dive
  async function startDaily() {
    loadingScreen();
    const st = await safely(loadToday);
    if (!st) return renderHome();
    if (st.done >= 7) return showDailyResults();
    game = { mode: "daily", day: today, prompts: st.prompts, picks: st.picks.slice(), idx: st.picks.findIndex((p) => !p), counts: {} };
    if (game.idx < 0) game.idx = st.picks.length;
    // counts for the prompts already answered (for the depth so far)
    const c = await safely(() => store.counts(today, today));
    game.counts = (c && c[today]) || {};
    const d0 = currentDepth();
    setDepth(d0 / MAX_DEPTH);
    descend(`Prompt ${game.idx + 1} of 7`, `Dig #${Math.max(1, E.dayNumber(today))} · going down`, d0, playPrompt);
  }
  async function startPractice(samePrompts) {
    loadingScreen();
    let prompts = samePrompts || E.randomPrompts();
    await window.FathomStore.loadAnswers(prompts.map((p) => p.id));
    // a generated prompt whose answer file didn't arrive can't be played: swap it for a hand-written one
    const playable = (p) => !p.generated || E.hasFull(p.id);
    if (!prompts.every(playable)) {
      const spare = window.FATHOM_PROMPTS.filter((p) => !p.generated && !prompts.includes(p));
      prompts = prompts.map((p) => (playable(p) ? p : spare.splice(Math.floor(Math.random() * spare.length), 1)[0]));
    }
    const counts = (await safely(() => store.promptCounts(prompts.map((p) => p.id)))) || {};
    game = { mode: "practice", day: today, prompts, picks: [], idx: 0, counts };
    descend("Prompt 1 of 7", "Practice dig · going down", 0, playPrompt);
  }
  function currentDepth() {
    const s = E.scoreDive(game.picks.filter(Boolean), game.counts);
    return s.depth;
  }
  function inflightKey() { return "fathom-inflight"; }

  function playPrompt() {
    if (game.idx >= game.prompts.length) return game.mode === "daily" ? showDailyResults() : showPracticeResults();
    const prompt = game.prompts[game.idx];
    const GRACE = settings.reduceMotion ? 0 : 700; // clock starts once the prompt has animated in
    let deadline = Date.now() + GRACE + SECS * 1000;
    if (game.mode === "daily") {
      // If the app was closed mid-prompt, the clock kept running.
      const inf = lsGet(inflightKey(), null);
      if (inf && inf.day === game.day && inf.idx === game.idx && inf.pid === prompt.id) deadline = inf.start + SECS * 1000;
      else lsSet(inflightKey(), { day: game.day, idx: game.idx, pid: prompt.id, start: Date.now() + GRACE });
    }
    const depthNow = currentDepth();
    setDepth(depthNow / MAX_DEPTH);
    setFinds(scoredRows(game.picks, game.counts));
    const tried = [];
    let locked = false;

    const R = 36, C = 2 * Math.PI * R;
    const timerEl = h("div", { class: "timer", html: `<svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="${R}" fill="none" stroke="rgba(255,214,170,.15)" stroke-width="6"/><circle class="arc" cx="42" cy="42" r="${R}" fill="none" stroke="#ffb547" stroke-width="6" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="0"/></svg><div class="t num"></div>` });
    const arc = timerEl.querySelector(".arc"), tnum = timerEl.querySelector(".t");
    const input = h("input", { class: "input", placeholder: "Type an answer", autocomplete: "off", autocorrect: "off", autocapitalize: "words", spellcheck: "false", enterkeyhint: "send", maxlength: "60", "aria-label": "Your answer" });
    const fb = h("div", { class: "feedback", "aria-live": "polite" });
    const triedEl = h("div", { class: "tried" });
    const submitBtn = h("button", { class: "btn primary", onclick: () => submit() }, "Dig");
    const answerRow = h("div", { class: "answer-row" }, input, submitBtn);
    const passBtn = h("button", { class: "btn ghost sm", style: { alignSelf: "center" }, onclick: () => finish(null, "") }, "Pass");
    const sug = h("div", { class: "suggest", hidden: true, role: "group", "aria-label": "Did you mean" });
    const stage = h("div", { class: "stage" + (settings.reduceMotion ? "" : " enter") },
      timerEl,
      h("div", { class: "prompt-n" }, game.mode === "practice" ? `Practice · ${game.idx + 1} of 7` : `Prompt ${game.idx + 1} of 7`),
      h("div", { class: "prompt" }, prompt.q),
      hintFor(prompt) ? h("div", { class: "prompt-hint" }, hintFor(prompt)) : null,
      answerRow, sug, fb, triedEl, passBtn);
    let pending = null; // { raw, list } while "Did you mean…?" is showing
    function hideSuggest() { pending = null; sug.hidden = true; sug.replaceChildren(); submitBtn.textContent = "Dig"; }
    function showSuggest(raw, list) {
      pending = { raw, list };
      fb.className = "feedback"; fb.textContent = "";
      sug.replaceChildren(
        h("div", { class: "suggest-h" }, list.length > 1 ? "Which one do you mean?" : "Did you mean"),
        h("div", { class: "suggest-list" }, list.map((a, i) => h("button", { class: "sug" + (i === 0 ? " first" : ""), onclick: () => finish(a.key, raw) }, h("span", { class: "sug-t" }, a.label, a.desc ? h("small", null, a.desc) : null), i === 0 ? h("span", { class: "sug-k" }, "↵") : null))),
        h("button", { class: "sug-none", onclick: () => { hideSuggest(); input.select(); input.focus(); } }, "No, something else"));
      sug.hidden = false;
      submitBtn.textContent = "Yes";
      beep([660], 0.06, "sine", 0.04);
    }
    input.addEventListener("input", () => { if (pending && input.value.trim() !== pending.raw) hideSuggest(); });
    const gauge = h("div", { class: "gauge", "aria-hidden": "true" }, h("div", { class: "fill", style: { height: (depthNow / MAX_DEPTH) * 100 + "%" } }), h("div", { class: "diver", style: { top: (depthNow / MAX_DEPTH) * 100 + "%" } }));
    const depthEl = h("div", { class: "depth-readout num" }, fmtDepth(depthNow));
    const head = h("div", { class: "game-head" },
      h("button", { class: "icon-btn", "aria-label": "Leave the mine", onclick: leave }, "✕"),
      h("div", { class: "progress" }, game.prompts.map((_, i) => {
        const p = game.picks[i];
        const tier = p ? E.scoreAnswer(E.promptById(p.promptId), p.key, game.counts[p.promptId] || {}).tier : null;
        return h("span", { class: i === game.idx ? "cur" : "", style: tier ? { background: tier.color } : null });
      })),
      depthEl);
    mount(h("div", { class: "screen game" }, head, stage), gauge);

    setTimeout(() => stage.classList.remove("enter"), 1000);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
    setTimeout(() => input.focus(), 50);
    input.focus();

    let lastTick = -1;
    const tick = () => {
      const left = Math.min(SECS * 1000, Math.max(0, deadline - Date.now()));
      const s = Math.ceil(left / 1000);
      tnum.textContent = s;
      arc.setAttribute("stroke-dashoffset", String(C * (1 - left / (SECS * 1000))));
      timerEl.classList.toggle("low", s <= 5);
      arc.setAttribute("stroke", s <= 5 ? "#ff6b5b" : "#ffb547");
      if (s <= 5 && s !== lastTick && s > 0) sfx.tick();
      lastTick = s;
      if (left <= 0 && !locked) finish(null, "", true);
    };
    tick();
    timerHandle = setInterval(tick, 100);

    function submit() {
      if (locked) return;
      const raw = input.value.trim();
      if (!raw) { input.focus(); return; }
      if (pending && raw === pending.raw) return finish(pending.list[0].key, raw);
      const cand = E.candidates(prompt, raw);
      if (cand.exact) return finish(cand.exact.key, raw);
      if (cand.list.length) return showSuggest(raw, cand.list);
      {
        sfx.bad();
        fb.className = "feedback bad"; fb.textContent = "Not on the list. Try another.";
        answerRow.classList.remove("shake"); void answerRow.offsetWidth; answerRow.classList.add("shake");
        if (!tried.includes(raw.toLowerCase())) { tried.push(raw.toLowerCase()); triedEl.appendChild(h("span", null, raw)); }
        input.select();
      }
    }

    async function finish(key, raw, timedOut) {
      if (locked) return;
      locked = true;
      clearInterval(timerHandle);
      input.blur();
      submitBtn.disabled = true; input.disabled = true; passBtn.remove(); sug.remove();
      const tierKey = key ? E.scoreAnswer(prompt, key, {}).tier.key : "miss";
      game.picks[game.idx] = { promptId: prompt.id, key, raw, tier: tierKey };
      if (game.mode === "daily") {
        const ok = await safely(() => store.submit(game.day, game.idx, prompt.id, key, raw, tierKey));
        if (ok === null && !store.demo) { /* error already shown; keep going so the dive isn't stuck */ }
        lsSet(inflightKey(), null);
        const c = await safely(() => store.counts(game.day, game.day));
        if (c && c[game.day]) game.counts = c[game.day];
      }
      const counts = game.counts[prompt.id] || {};
      const sc = E.scoreAnswer(prompt, key, counts);
      const newDepth = currentDepth();
      setDepth(newDepth / MAX_DEPTH);
      setFinds(scoredRows(game.picks, game.counts));
      gauge.querySelector(".fill").style.height = (newDepth / MAX_DEPTH) * 100 + "%";
      gauge.querySelector(".diver").style.top = (newDepth / MAX_DEPTH) * 100 + "%";
      countUp(depthEl, depthNow, newDepth);
      const bar = head.querySelectorAll(".progress span")[game.idx];
      if (bar) bar.style.background = sc.tier.color;
      if (key) sfx.tier(sc.tier); else sfx.miss();

      let top = E.topAnswers(prompt, counts, 6);
      if (sc.n >= 10) top.sort((x, y) => y.count - x.count); // show real shares in real order
      top = top.filter((t) => t.key !== key).slice(0, 3);
      const reveal = h("div", { class: "reveal" + (sc.tier.key === "diamond" ? " diamond" : "") },
        unearth(sc.tier),
        key ? h("div", { class: "your" }, E.label(prompt, key)) : h("div", { class: "your" }, timedOut ? "Time's up" : "Passed"),
        h("div", { class: "tier-name", style: { color: sc.tier.color } }, sc.tier.name),
        h("div", { class: "pts num" }, key ? `+${sc.pts} pts · ${sc.tier.desc}` : "+0 pts"),
        key && sc.n >= 10 ? h("div", { class: "pts num" }, `${pct(sc.real)} of miners said it`) : null,
        h("div", { class: "common" }, "Most obvious: ", top.map((t) => sc.n >= 10 ? `${t.label} (${pct(t.count / sc.n)})` : t.label).join(" · ")));
      const nextBtn = h("button", { class: "btn primary block", onclick: next }, game.idx === game.prompts.length - 1 ? "Ride back up" : "Dig deeper ↓");
      fb.remove(); triedEl.remove(); answerRow.replaceWith(reveal); stage.appendChild(nextBtn);
      timerEl.style.visibility = "hidden";
      nextBtn.focus();
      if (settings.autoNext) setTimeout(() => { if (document.body.contains(nextBtn)) next(); }, 2200);
    }
    let moving = false;
    function next() {
      if (moving) return;
      moving = true;
      const last = game.idx >= game.prompts.length - 1;
      stage.classList.add("leave");
      const d = currentDepth();
      setTimeout(() => {
        if (last) descend("Back to the surface", "Shift complete", d, () => { game.idx++; playPrompt(); }, true);
        else descend(`Prompt ${game.idx + 2} of 7`, "Descending the shaft", d, () => { game.idx++; playPrompt(); });
      }, settings.reduceMotion ? 0 : 260);
    }

    async function leave() {
      if (locked || game.mode === "practice") { game = null; return go("home"); }
      const r = await sheet("Leave the mine?", "This prompt will count as no answer. You can pick up from the next prompt later today.", [
        { label: "Keep diving", value: false, cls: "primary" }, { label: "Leave", value: true, cls: "danger" }]);
      if (!r || locked) return;
      locked = true; clearInterval(timerHandle);
      await safely(() => store.submit(game.day, game.idx, prompt.id, null, "", "miss"));
      lsSet(inflightKey(), null);
      game = null; go("home");
    }
  }

  function countUp(el, from, to) {
    if (settings.reduceMotion || from === to) { el.textContent = fmtDepth(to); return; }
    const t0 = performance.now(), dur = 900;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmtDepth(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------ results
  function shareText(n, depth, rows, practice) {
    const grid = rows.map((r) => r.tier.emoji).join("");
    const head = practice ? `Quarry On practice · ${fmtDepth(depth)}` : `Quarry On #${n} · ${fmtDepth(depth)}`;
    return `${head}\n${grid}\n${location.origin}${location.pathname}`;
  }
  async function doShare(text) {
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(text); toast("Copied. Paste it in your group chat"); } catch (e) { toast("Couldn't share on this device"); }
  }

  // Bell curve of where a dig sits against a large simulated world of miners.
  function worldCard(prompts, counts, myDepth, todayLine, realDepths) {
    // With 30+ real miners today, compare against them; otherwise against a simulated world.
    const useReal = realDepths && realDepths.length >= 30;
    let w;
    if (useReal) {
      const d = Float64Array.from(realDepths);
      const mean = d.reduce((a, x) => a + x, 0) / d.length;
      w = { depths: d, n: d.length, mean, sd: Math.sqrt(d.reduce((a, x) => a + (x - mean) ** 2, 0) / d.length) || 1 };
    } else {
      const seed = prompts.reduce((a, p) => (a * 31 + p.id.charCodeAt(1) * 7 + p.id.charCodeAt(p.id.length - 1)) >>> 0, 7);
      w = E.worldModel(prompts, counts, 10000, seed);
    }
    const p = E.percentileIn(w.depths, myDepth);
    const top = Math.max(0.1, (1 - p) * 100);
    const who = useReal ? "of today's miners" : "of the world";
    const headline = p >= 0.5 ? `Top ${top < 1 ? top.toFixed(1) : Math.round(top)}% ${who}` : `Deeper than ${Math.round(p * 100)}% ${who}`;
    const W = 340, H = 168, B = 24, T = 18;
    const lo = Math.max(0, Math.min(w.mean - 3.5 * w.sd, myDepth - 150)), hi = Math.min(MAX_DEPTH, Math.max(w.mean + 3.5 * w.sd, myDepth + 150));
    const X = (m) => ((m - lo) / (hi - lo)) * W;
    const bins = 34, bw = (hi - lo) / bins, hist = new Array(bins).fill(0);
    for (const d of w.depths) { const b = Math.floor((d - lo) / bw); if (b >= 0 && b < bins) hist[b]++; }
    const pdf = (m) => Math.exp(-0.5 * ((m - w.mean) / w.sd) ** 2) / (w.sd * Math.sqrt(2 * Math.PI));
    const histDensity = hist.map((c) => c / (w.n * bw));
    const peak = Math.max(pdf(w.mean), ...histDensity);
    const Y = (dens) => H - B - (dens / peak) * (H - B - T);
    let bars = "";
    histDensity.forEach((dn, i) => { const y = Y(dn); bars += `<rect x="${X(lo + i * bw) + 0.6}" y="${y}" width="${Math.max(0.5, (bw / (hi - lo)) * W - 1.2)}" height="${H - B - y}" fill="rgba(255,214,170,.12)"/>`; });
    let curve = "", fillYou = "";
    const steps = 120;
    for (let i = 0; i <= steps; i++) { const m = lo + ((hi - lo) * i) / steps; curve += (i ? "L" : "M") + X(m).toFixed(1) + " " + Y(pdf(m)).toFixed(1); }
    const youSteps = 60, me = Math.min(hi, Math.max(lo, myDepth));
    fillYou = `M${X(lo)} ${H - B}`;
    for (let i = 0; i <= youSteps; i++) { const m = lo + ((me - lo) * i) / youSteps; fillYou += "L" + X(m).toFixed(1) + " " + Y(pdf(m)).toFixed(1); }
    fillYou += `L${X(me)} ${H - B}Z`;
    const xm = X(me), xa = X(w.mean);
    const youAnchor = xm > W - 40 ? "end" : xm < 40 ? "start" : "middle";
    const svg = `<svg class="bell" viewBox="0 0 ${W} ${H}" role="img" aria-label="Normal distribution of world depths with your dig marked">
      <defs><linearGradient id="bellg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb547" stop-opacity=".55"/><stop offset="1" stop-color="#ffb547" stop-opacity=".05"/></linearGradient></defs>
      ${bars}
      <path d="${fillYou}" fill="url(#bellg)"/>
      <path d="${curve}" fill="none" stroke="#f7efe4" stroke-width="2" stroke-linejoin="round"/>
      <line x1="${xa}" x2="${xa}" y1="${T}" y2="${H - B}" stroke="#8f7c69" stroke-dasharray="3 4"/>
      <line x1="${xm}" x2="${xm}" y1="${T - 4}" y2="${H - B}" stroke="#bdf3ff" stroke-width="2.5"/>
      <circle cx="${xm}" cy="${Math.max(T, Y(pdf(me)))}" r="5" fill="#bdf3ff" stroke="#1b120d" stroke-width="2"/>
      <text x="${xm}" y="${T - 7}" fill="#bdf3ff" font-size="12" font-weight="800" text-anchor="${youAnchor}">You</text>
      <line x1="0" x2="${W}" y1="${H - B}" y2="${H - B}" stroke="rgba(255,214,170,.25)"/>
      <text x="0" y="${H - 6}" fill="#8f7c69" font-size="11">${fmtDepth(lo)}</text>
      <text x="${xa}" y="${H - 6}" fill="#cdbba6" font-size="11" text-anchor="middle">avg ${fmtDepth(w.mean)}</text>
      <text x="${W}" y="${H - 6}" fill="#8f7c69" font-size="11" text-anchor="end">${fmtDepth(hi)}</text>
    </svg>`;
    const z = (myDepth - w.mean) / (w.sd || 1);
    return h("div", { class: "card" },
      h("div", { style: { fontSize: "21px", fontWeight: 800 } }, headline),
      h("div", { class: "faint num" }, `${z >= 0 ? "+" : ""}${z.toFixed(1)}σ from the world average`),
      h("div", { html: svg }),
      h("div", { class: "faint", style: { marginTop: "6px" } }, useReal ? `Based on the ${w.n.toLocaleString("en-GB")} miners who finished today's dig. Average ${fmtDepth(w.mean)}, typical spread ±${fmtDepth(w.sd)}.` : `World = 10,000 simulated miners of mixed skill, all hunting for rare answers. Average ${fmtDepth(w.mean)}, typical spread ±${fmtDepth(w.sd)}.`),
      todayLine ? h("div", { class: "today-line" }, todayLine) : null);
  }

  // Answer table for one prompt, on its own full-screen page (lists can run to thousands):
  // every stone with its answers; the deep stones behind a tap, Diamonds behind letter tiles,
  // and a search box to find any answer. Names are drawn as plain text in pages of 250.
  function openAnswerTable(p, mineKey) {
    const comp = E.compile(p), all = comp.answers;
    const by = {};
    for (const a of all) (by[a.tier.key] = by[a.tier.key] || []).push(a);
    const PAGE = 250;
    const namesText = (list, upto) => {
      const out = [];
      let buf = [];
      const flush = () => { if (buf.length) { out.push(document.createTextNode(buf.join(" · "))); buf = []; } };
      list.slice(0, upto).forEach((a, k) => {
        if (a.key === mineKey) { flush(); if (k) out.push(document.createTextNode(" · ")); out.push(h("b", { class: "yours" }, a.label)); if (k < Math.min(upto, list.length) - 1) out.push(document.createTextNode(" · ")); }
        else buf.push(a.label);
      });
      flush();
      return out;
    };
    const tierBlock = (t, list) => {
      const names = h("p", { class: "anames" });
      let shown = 0, more = null;
      const fill = () => {
        shown = Math.min(list.length, shown + PAGE);
        names.replaceChildren(...namesText(list, shown));
        if (more) more.remove();
        more = shown < list.length ? h("button", { class: "reveal-btn more-btn", onclick: fill }, `Show ${Math.min(PAGE, list.length - shown).toLocaleString("en-GB")} more of ${(list.length - shown).toLocaleString("en-GB")}`) : null;
        if (more) block.appendChild(more);
      };
      let ctl = null;
      if (t.key === "diamond") {
        const tiles = (word) => h("span", { class: "tiles" }, [...word].map((ch, k) => h("i", { class: ch === " " ? "sp" : "" }, k === 0 || /[^a-z0-9]/i.test(ch) ? ch : "")));
        const few = list.slice(0, 6);
        names.replaceChildren(...few.map((a) => h("span", { class: "dline" }, tiles(a.label))), list.length > few.length ? h("span", { class: "faint" }, `+ ${list.length - few.length} more`) : "");
        ctl = h("button", { class: "reveal-btn", onclick: () => { shown = 0; fill(); ctl.remove(); } }, "Reveal");
      } else if (t.key === "ruby" || (t.key === "emerald" && list.length > 12)) {
        names.replaceChildren(h("span", { class: "faint" }, list.some((a) => a.key === mineKey) ? `Yours is in here: ${E.label(p, mineKey)}` : "Hidden, so you can keep hunting"));
        ctl = h("button", { class: "reveal-btn", onclick: () => { fill(); ctl.remove(); } }, "Reveal");
      }
      const block = h("section", { class: "arow" }, h("div", { class: "ahead" }, chip(t), h("span", { class: "faint num" }, `${list.length.toLocaleString("en-GB")} answer${list.length > 1 ? "s" : ""} · ${t.pts} pts`), h("span", { class: "spacer" }), ctl), names);
      if (!ctl) fill();
      return block;
    };
    // "This stone looks wrong": flags go to the flags table in Supabase, to fix lists in batches
    const sendFlag = async (a, kind, el) => {
      const ok = await safely(() => store.flag(p.id, a.key, a.label, a.tier && a.tier.key, kind));
      if (ok !== null) { el.replaceChildren(h("span", { class: "faint" }, "Thanks, flagged")); }
    };
    const flagRow = (a) => {
      const row = h("div", { class: "hit" }, chip(a.tier), h("span", { class: a.key === mineKey ? "yours" : "" }, a.label), h("span", { class: "spacer" }));
      const btn = h("button", { class: "flag-btn", "aria-label": `Flag ${a.label}`, onclick: () => {
        const menu = h("span", { class: "flag-menu" },
          h("button", { onclick: () => sendFlag(a, "rarer", menu) }, "Should be rarer"),
          h("button", { onclick: () => sendFlag(a, "commoner", menu) }, "Should be more common"),
          h("button", { onclick: () => sendFlag(a, "wrong", menu) }, "Not a real answer"));
        btn.replaceWith(menu);
      } }, "⚑");
      row.appendChild(btn);
      return row;
    };
    const missingBtn = (text) => {
      const wrap = h("div", { class: "flag-menu" });
      const v = text.trim();
      if (v.length >= 2) wrap.appendChild(h("button", { onclick: () => sendFlag({ key: "missing:" + E.normalize(v), label: v, tier: null }, "missing", wrap) }, `“${v}” is a real answer: flag it as missing`));
      return wrap;
    };
    const mineAns = mineKey ? all.find((a) => a.key === mineKey) : null;
    const yoursRow = mineAns ? h("div", { class: "atable yours-row" }, h("div", { class: "faint" }, "Your answer (tap ⚑ if its stone looks wrong)"), flagRow(mineAns)) : null;
    const tiersView = h("div", { class: "atable" }, yoursRow, E.TIERS.filter((t) => (by[t.key] || []).length).map((t) => tierBlock(t, by[t.key])));
    const results = h("div", { class: "atable", style: { display: "none" } });
    const search = h("input", { class: "tsearch", type: "search", placeholder: `Search ${all.length.toLocaleString("en-GB")} answers`, autocomplete: "off", autocapitalize: "off", spellcheck: "false", oninput: () => {
      const q = E.normalize(search.value);
      if (q.length < 2) { results.style.display = "none"; tiersView.style.display = ""; return; }
      const seen = new Set();
      for (const [k, idx] of comp.alias) { if (seen.size >= 120) break; if (k.includes(q)) seen.add(idx); }
      const hits = [...seen].sort((x, y) => x - y).map((idx) => all[idx]);
      results.replaceChildren(...(hits.length ? hits.map((a) => flagRow(a)) : [h("div", { class: "faint" }, "Not on the list"), missingBtn(search.value)]));
      results.style.display = ""; tiersView.style.display = "none";
      body.scrollTop = 0;
    } });
    const body = h("div", { class: "tp-body" }, tiersView, results);
    const close = () => { page.remove(); document.body.classList.remove("table-open"); };
    const page = h("div", { class: "tablepage", role: "dialog", "aria-modal": "true" },
      h("header", null, h("div", { class: "tp-q" }, p.q, hintFor(p) ? h("div", { class: "q-hint" }, hintFor(p)) : null), h("button", { class: "reveal-btn", onclick: close, "aria-label": "Close" }, "Done")),
      h("div", { class: "tp-search" }, search, h("div", { class: "faint tp-tip" }, "Search an answer, then ⚑ to flag a stone that looks wrong")),
      body);
    document.body.classList.add("table-open");
    document.body.appendChild(page);
  }

  function breakdown(prompts, scored, counts, friendPicks) {
    return h("div", { class: "card breakdown" }, prompts.map((p, i) => {
      const r = scored.rows[i];
      const fp = (friendPicks || []).map((f) => f.picks[i] && f.picks[i].key ? `${f.name}: ${E.label(p, f.picks[i].key)} (${((f.picks[i].tier && E.TIER[f.picks[i].tier]) || E.scoreAnswer(p, f.picks[i].key, {}).tier).name})` : null).filter(Boolean);
      const toggle = h("button", { class: "btn ghost sm block", style: { marginTop: "8px" }, onclick: () => openAnswerTable(p, r && r.key) }, "Answer table");
      return h("div", { class: "item" },
        h("div", { class: "q" }, `${i + 1}. ${p.q}`, hintFor(p) ? h("div", { class: "q-hint" }, hintFor(p)) : null),
        h("div", { class: "a" }, h("b", null, r && r.key ? E.label(p, r.key) : "—"), r ? h("span", { class: "row" }, h("span", { class: "faint num" }, r.key ? `+${r.pts}` : ""), chip(r.tier)) : null),
        fp.length ? h("div", { class: "others" }, fp.join(" · ")) : null,
        toggle);
    }));
  }

  async function showDailyResults() {
    currentTab = "home";
    game = null;
    loadingScreen();
    const st = await safely(loadToday);
    if (!st) return renderHome();
    const day = today;
    const [cAll, pop, fAns, fList] = await Promise.all([
      safely(() => store.counts(day, day)), safely(() => store.population(day)),
      safely(() => store.friendAnswers(day, day)), safely(() => store.friends(day)),
    ]);
    const counts = (cAll && cAll[day]) || {};
    const myPicks = st.prompts.map((p, i) => st.picks[i] || { promptId: p.id, key: null });
    const mine = E.scoreDive(myPicks, counts);
    setDepth(mine.depth / MAX_DEPTH);
    todayFinds = mine.rows;
    setFinds(mine.rows);

    // population
    const others = (pop || []).map((pl) => E.scoreDive(pl.picks.filter(Boolean), counts).pts);
    const total = Math.max(others.length, 1);
    const below = others.filter((s) => s < mine.pts).length, equal = others.filter((s) => s === mine.pts).length;
    const pctile = others.length ? (below + Math.max(0, equal - 1) / 2) / Math.max(1, others.length - 1) : 1;
    const rank = others.filter((s) => s > mine.pts).length + 1;

    // friends
    const byFriend = new Map();
    for (const r of fAns || []) {
      if (!byFriend.has(r.friend_id)) byFriend.set(r.friend_id, { id: r.friend_id, name: r.name, picks: [] });
      byFriend.get(r.friend_id).picks[r.idx] = { promptId: r.prompt_id, key: r.answer_key, tier: r.tier };
    }
    const friendScores = [...byFriend.values()].map((f) => Object.assign(f, { score: E.scoreDive(f.picks.filter(Boolean), counts) }));
    const board = [{ id: me.id, name: me.name + " (you)", score: mine, me: true }, ...friendScores].sort((a, b) => b.score.pts - a.score.pts);
    const pending = (fList || []).filter((f) => !byFriend.has(f.id));

    const n = Math.max(1, E.dayNumber(day));
    const text = shareText(n, mine.depth, mine.rows);
    mount(h("div", { class: "screen" },
      h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Back", onclick: () => go("home") }, "‹"), h("div", { class: "faint" }, `Dig #${n}`), h("button", { class: "icon-btn", "aria-label": "Share", onclick: () => doShare(text) }, "↗")),
      h("div", { class: "card hero center" },
        h("div", { class: "faint" }, "You dug down to"),
        h("div", { class: "big-depth num" }, fmtDepth(mine.depth)),
        h("div", { class: "muted num" }, `${mine.pts} / 700 pts`),
        gemRow(mine.rows),
        h("div", { style: { height: "14px" } }),
        h("button", { class: "btn primary block", onclick: () => doShare(text) }, "Share result")),
      h("h2", null, "Where you sit"),
      worldCard(st.prompts, counts, mine.depth, others.length > 1
        ? [h("b", null, `Today: #${rank} of ${total} Quarry On miners`), ` · deeper than ${Math.round(pctile * 100)}% of them${store.demo ? " (simulated)" : ""}`]
        : "You're one of the first Quarry On miners today. Your rank among real players appears as more people finish.",
        store.demo ? null : others.map((x) => x * E.METRES_PER_POINT)),
      h("h2", null, "Friends"),
      h("div", { class: "card" },
        friendScores.length || pending.length
          ? h("div", { class: "lb" },
              board.map((b, i) => h("div", { class: "r" + (b.me ? " me" : " tap"), onclick: b.me ? null : () => renderFriendDetail(b.id, b.name) },
                h("div", { class: "rank num" }, i + 1), avatar(b.name, b.id), h("div", { class: "name" }, b.name), h("div", { class: "val num" }, fmtDepth(b.score.depth)))),
              pending.map((f) => h("div", { class: "r" }, h("div", { class: "rank" }, "·"), avatar(f.name, f.id), h("div", { class: "name" }, f.name),
                h("div", { class: "st" }, Number(f.answered) > 0 ? `diving (${f.answered}/7)` : "not yet"))))
          : h("div", { class: "row" }, h("div", { class: "spacer muted" }, "No friends yet."), h("button", { class: "btn sm", onclick: () => go("friends") }, "Add friends"))),
      h("h2", null, "Your answers"),
      breakdown(st.prompts, mine, counts, friendScores),
      h("p", { class: "faint center" }, "Tap Answer table under any prompt to see every stone.")), tabbar());
  }

  function showPracticeResults() {
    const scored = E.scoreDive(game.picks, game.counts);
    setDepth(scored.depth / MAX_DEPTH);
    setFinds(scored.rows);
    const prompts = game.prompts;
    const text = shareText(0, scored.depth, scored.rows, true);
    mount(h("div", { class: "screen" },
      h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Back", onclick: () => go("home") }, "‹"), h("div", { class: "faint" }, "Practice dig"), h("span", { style: { width: "44px" } })),
      h("div", { class: "card hero center" },
        h("div", { class: "faint" }, "You dug down to"),
        h("div", { class: "big-depth num" }, fmtDepth(scored.depth)),
        h("div", { class: "muted num" }, `${scored.pts} / 700 pts`),
        gemRow(scored.rows),
        h("div", { style: { height: "14px" } }),
        h("div", { class: "row" },
          h("button", { class: "btn block", onclick: () => startPractice(prompts) }, "Same prompts"),
          h("button", { class: "btn primary block", onclick: () => startPractice() }, "New dig")),
        h("div", { style: { height: "8px" } }),
        h("button", { class: "btn ghost block sm", onclick: () => doShare(text) }, "Share")),
      h("h2", null, "Where you sit"),
      worldCard(prompts, game.counts, scored.depth, null),
      h("h2", null, "Your answers"),
      breakdown(prompts, scored, game.counts)), tabbar());
  }

  // ------------------------------------------------------------------ friends
  let boardMode = "today";
  async function renderFriends() {
    currentTab = "friends";
    loadingScreen();
    today = E.londonDate();
    const from = boardMode === "week" ? E.addDays(today, -6) : today;
    const [list, fAns, cAll, myRows] = await Promise.all([
      safely(() => store.friends(today)), safely(() => store.friendAnswers(from, today)),
      safely(() => store.counts(from, today)), safely(() => store.myAnswers(from, today)),
    ]);
    const counts = cAll || {};
    // score everyone per day
    const totals = new Map();
    const add = (id, name, day, picks) => {
      const s = E.scoreDive(picks.filter(Boolean), counts[day] || {});
      const t = totals.get(id) || { id, name, pts: 0, dives: 0 };
      t.pts += s.pts; t.dives += 1; totals.set(id, t);
    };
    const group = (rows, idf, namef) => {
      const m = new Map();
      for (const r of rows || []) {
        const k = idf(r) + "|" + r.day;
        if (!m.has(k)) m.set(k, { id: idf(r), name: namef(r), day: r.day, picks: [] });
        m.get(k).picks[r.idx] = { promptId: r.prompt_id, key: r.answer_key, tier: r.tier };
      }
      return [...m.values()];
    };
    for (const g of group(fAns, (r) => r.friend_id, (r) => r.name)) add(g.id, g.name, g.day, g.picks);
    for (const g of group(myRows, () => me.id, () => me.name)) if (g.picks.filter(Boolean).length >= 7) add(me.id, me.name, g.day, g.picks);
    const iFinishedToday = (myRows || []).filter((r) => r.day === today).length >= 7;

    const rows = [];
    const meT = totals.get(me.id);
    rows.push({ id: me.id, name: me.name + " (you)", me: true, pts: meT ? meT.pts : null, dives: meT ? meT.dives : 0 });
    for (const f of list || []) {
      const t = totals.get(f.id);
      rows.push({ id: f.id, name: f.name, pts: t ? t.pts : null, dives: t ? t.dives : 0, answered: Number(f.answered) });
    }
    rows.sort((a, b) => (b.pts ?? -1) - (a.pts ?? -1));

    const codeInput = h("input", { class: "input code", placeholder: "FRIEND CODE", maxlength: "8", autocapitalize: "characters", autocomplete: "off", "aria-label": "Friend code" });
    const addBtn = h("button", { class: "btn primary", onclick: async () => {
      const code = codeInput.value.trim();
      if (!code) return codeInput.focus();
      addBtn.disabled = true;
      const f = await safely(() => store.addFriend(code));
      addBtn.disabled = false;
      if (f) { toast(`${f.name} added`); renderFriends(); }
    } }, "Add");
    codeInput.addEventListener("keydown", (e) => { if (e.key === "Enter") addBtn.click(); });
    const invite = `${location.origin}${location.pathname}?add=${me.code}`;

    const statusText = (r) => {
      if (r.me) return iFinishedToday || boardMode === "week" ? null : "not dug yet";
      if (boardMode === "today") {
        if (r.pts != null) return null;
        if (r.answered >= 7) return "🔒 dig to see";
        if (r.answered > 0) return `diving (${r.answered}/7)`;
        return "not yet";
      }
      return r.pts == null ? "no digs" : null;
    };

    mount(h("div", { class: "screen" },
      brandBar(),
      demoBanner(),
      h("div", { class: "seg" }, [["today", "Today"], ["week", "Last 7 days"]].map(([k, l]) => h("button", { class: boardMode === k ? "on" : "", onclick: () => { boardMode = k; renderFriends(); } }, l))),
      h("div", { class: "card" },
        (list || []).length === 0 ? h("div", { class: "empty" }, "No friends yet. Share your code below, or add theirs.") : null,
        h("div", { class: "lb" }, rows.map((r, i) => h("div", { class: "r" + (r.me ? " me" : " tap"), onclick: r.me ? null : () => renderFriendDetail(r.id, r.name) },
          h("div", { class: "rank num" }, r.pts != null ? i + 1 : "·"), avatar(r.name, r.id, boardMode === "today" && (r.me ? iFinishedToday : r.answered >= 7)),
          h("div", { class: "name" }, r.name, boardMode === "week" && r.dives ? h("div", { class: "st num" }, `${r.dives} dig${r.dives > 1 ? "s" : ""} · avg ${fmtDepth((r.pts / r.dives) * E.METRES_PER_POINT)}`) : null),
          r.pts != null ? h("div", { class: "val num" }, fmtDepth(r.pts * E.METRES_PER_POINT)) : h("div", { class: "st" }, statusText(r)))))),
      boardMode === "today" && !iFinishedToday ? h("p", { class: "faint center" }, "Friends' depths unlock once you finish today's dig.") : null,
      h("h2", null, "Your friend code"),
      h("div", { class: "card" },
        h("div", { class: "code-big num" }, me.code || "—"),
        h("button", { class: "btn primary block", onclick: () => doShare(`Dig with me on Quarry On, the daily rare-answer trivia game. Tap to add me: ${invite}`) }, "Invite friends")),
      h("h2", null, "Add a friend"),
      h("div", { class: "card" }, h("div", { class: "answer-row" }, codeInput, addBtn))), tabbar());
  }

  async function renderFriendDetail(id, name) {
    loadingScreen();
    const day = today;
    const [fAns, cAll, st] = await Promise.all([safely(() => store.friendAnswers(day, day)), safely(() => store.counts(day, day)), safely(loadToday)]);
    if (!st) return go("friends");
    const counts = (cAll && cAll[day]) || {};
    const rows = (fAns || []).filter((r) => r.friend_id === id);
    const picks = [];
    for (const r of rows) picks[r.idx] = { promptId: r.prompt_id, key: r.answer_key, tier: r.tier };
    const prompts = rows.length ? picks.map((p) => E.promptById(p.promptId)).filter(Boolean) : st.prompts;
    const scored = E.scoreDive(picks.filter(Boolean), counts);
    const removeBtn = h("button", { class: "btn danger ghost block", onclick: async () => {
      const ok = await sheet(`Remove ${name}?`, "You'll stop seeing each other's digs.", [{ label: "Remove", value: true, cls: "danger" }, { label: "Cancel", value: false, cls: "ghost" }]);
      if (ok) { await safely(() => store.removeFriend(id)); toast(`${name} removed`); go("friends"); }
    } }, "Remove friend");
    mount(h("div", { class: "screen" },
      h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Back", onclick: () => go("friends") }, "‹"), h("div", { class: "faint" }, `Dig #${Math.max(1, E.dayNumber(day))}`), h("span", { style: { width: "44px" } })),
      h("div", { class: "card hero center" }, avatar(name, id), h("h1", null, name),
        rows.length ? [h("div", { class: "big-depth num" }, fmtDepth(scored.depth)), gemRow(scored.rows)]
          : h("p", { class: "muted" }, st && st.done >= 7 ? `${name} hasn't finished today's dig yet.` : `Finish today's dig to see ${name}'s answers.`)),
      rows.length ? [h("h2", null, `${name}'s answers`), breakdown(prompts, scored, counts)] : null,
      h("div", { style: { height: "18px" } }), removeBtn), tabbar());
  }

  // ------------------------------------------------------------------ stats
  async function renderStats() {
    currentTab = "stats";
    loadingScreen();
    today = E.londonDate();
    const from = E.addDays(today, -89);
    const mine = (await safely(() => store.myAnswers(from, today))) || [];
    const counts = {};
    for (let d = from; d <= today; d = E.addDays(d, 30)) {
      const to = E.addDays(d, 29) > today ? today : E.addDays(d, 29);
      Object.assign(counts, (await safely(() => store.counts(d, to))) || {});
    }
    const days = new Map();
    for (const a of mine) { if (!days.has(a.day)) days.set(a.day, []); days.get(a.day)[a.idx] = { promptId: a.prompt_id, key: a.answer_key, tier: a.tier }; }
    const dives = [...days.entries()].filter(([, p]) => p.filter(Boolean).length >= 7)
      .map(([day, picks]) => ({ day, s: E.scoreDive(picks, counts[day] || {}) })).sort((a, b) => (a.day < b.day ? -1 : 1));

    // streaks (consecutive finished days)
    const played = new Set(dives.map((d) => d.day));
    let cur = 0;
    for (let d = played.has(today) ? today : E.addDays(today, -1); played.has(d); d = E.addDays(d, -1)) cur++;
    let best = 0, run = 0, prev = null;
    for (const d of dives) { run = prev && E.addDays(prev, 1) === d.day ? run + 1 : 1; best = Math.max(best, run); prev = d.day; }
    const bestDepth = dives.reduce((m, d) => Math.max(m, d.s.depth), 0);
    const avg = dives.length ? dives.reduce((m, d) => m + d.s.depth, 0) / dives.length : 0;
    const tierCount = {};
    for (const d of dives) for (const r of d.s.rows) tierCount[r.tier.key] = (tierCount[r.tier.key] || 0) + 1;
    const tmax = Math.max(1, ...Object.values(tierCount));

    const recent = dives.slice(-14);
    let chart = null;
    if (recent.length) {
      const W = 320, H = 110, bw = W / 14;
      let svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:110px;display:block" role="img" aria-label="Depth of your recent digs">`;
      recent.forEach((d, i) => {
        const bh = Math.max(3, (d.s.depth / MAX_DEPTH) * (H - 20));
        svg += `<rect x="${i * bw + 3}" y="${2}" width="${bw - 6}" height="${bh}" rx="4" fill="url(#dg)"/>`;
      });
      svg += `<defs><linearGradient id="dg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb547"/><stop offset="1" stop-color="#a66cff"/></linearGradient></defs>`;
      svg += `<text x="0" y="${H - 2}" fill="#8f7c69" font-size="10">Each shaft reaches down to that dig's depth · last ${recent.length} dig${recent.length > 1 ? "s" : ""}</text></svg>`;
      chart = h("div", { html: svg });
    }

    mount(h("div", { class: "screen" },
      brandBar(),
      h("div", { class: "grid3" },
        kpi(dives.length, "Digs"), kpi(cur, "Streak"), kpi(best, "Best streak")),
      h("div", { style: { height: "10px" } }),
      h("div", { class: "grid3", style: { gridTemplateColumns: "1fr 1fr" } }, kpi(fmtDepth(bestDepth), "Deepest"), kpi(fmtDepth(avg), "Average")),
      h("h2", null, "Recent digs"),
      h("div", { class: "card" }, chart || h("div", { class: "empty" }, "Finish a daily dig to start your log.")),
      h("h2", null, "Your stones"),
      h("div", { class: "card bars" }, [...E.TIERS].reverse().concat([E.MISS]).map((t) => h("div", { class: "b" },
        h("span", null, t.name), h("div", { class: "track" }, h("i", { style: { width: ((tierCount[t.key] || 0) / tmax) * 100 + "%", background: t.color } })), h("span", { class: "num faint" }, tierCount[t.key] || 0)))),
      dives.length ? [h("h2", null, "Log"), h("div", { class: "card" }, dives.slice().reverse().slice(0, 30).map((d) => h("div", { class: "stat-line" },
        h("span", null, `#${Math.max(1, E.dayNumber(d.day))} · ${new Date(d.day + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`),
        h("span", { class: "row" }, gemRow(d.s.rows, true), h("b", { class: "num" }, fmtDepth(d.s.depth))))))] : null,
      h("p", { class: "faint center" }, "Stats cover your last 90 days.")), tabbar());
    function kpi(v, l) { return h("div", { class: "kpi" }, h("div", { class: "v num" }, v), h("div", { class: "l" }, l)); }
  }

  // ------------------------------------------------------------------ settings
  function renderSettings() {
    currentTab = "settings";
    const nameInput = h("input", { class: "input", value: me.name || "", maxlength: "20", "aria-label": "Display name", style: { maxWidth: "190px", padding: "10px 12px", fontSize: "16px" } });
    nameInput.addEventListener("change", async () => {
      const v = nameInput.value.trim();
      if (!v || v === me.name) { nameInput.value = me.name; return; }
      const r = await safely(() => store.setName(v));
      if (r) { me = r; toast("Name updated"); }
    });
    const toggle = (key, label, sub) => {
      const cb = h("input", { type: "checkbox" });
      cb.checked = !!settings[key];
      cb.addEventListener("change", () => { settings[key] = cb.checked; saveSettings(); });
      return h("div", { class: "set-row" }, h("div", null, h("div", { style: { fontWeight: 700 } }, label), sub ? h("div", { class: "faint" }, sub) : null), h("label", { class: "switch" }, cb, h("span")));
    };
    const units = h("div", { class: "mini-seg" }, [["m", "Metres"], ["ft", "Feet"], ["fa", "Fathoms"]].map(([k, l]) =>
      h("button", { class: settings.units === k ? "on" : "", onclick: () => { settings.units = k; saveSettings(); renderSettings(); } }, l)));

    mount(h("div", { class: "screen" },
      brandBar(),
      h("h2", null, "Profile"),
      h("div", { class: "card" },
        h("div", { class: "set-row" }, h("div", { style: { fontWeight: 700 } }, "Name"), nameInput),
        h("div", { class: "set-row" }, h("div", { style: { fontWeight: 700 } }, "Friend code"), h("div", { class: "num", style: { fontWeight: 800, letterSpacing: "2px" } }, me.code || "—"))),
      h("h2", null, "Game"),
      h("div", { class: "card" },
        h("div", { class: "set-row" }, h("div", { style: { fontWeight: 700 } }, "Depth units"), units),
        toggle("sound", "Sound effects", "Pick strikes, crystal chimes and a countdown tick"),
        toggle("autoNext", "Auto-advance", "Move to the next prompt after 2 seconds"),
        toggle("reduceMotion", "Reduce motion", "Turns off dust and animations")),
      h("h2", null, "Install on iPhone"),
      h("div", { class: "card" }, h("p", { class: "muted", style: { margin: 0 } }, "Open this page in Safari, tap the Share button, then “Add to Home Screen”. Quarry On then opens full-screen like any other app.")),
      h("h2", null, "About"),
      h("div", { class: "card" },
        h("p", { class: "muted", style: { marginTop: 0 } }, "Rarity is measured against everyone playing Quarry On. Until enough people have answered a prompt, it starts from a built-in estimate of how common each answer is, and real answers gradually take over."),
        h("button", { class: "btn ghost block sm", onclick: howToPlay }, "How to play")),
      h("h2", null, "Account"),
      h("div", { class: "card" },
        h("p", { class: "faint", style: { marginTop: 0 } }, store.demo ? "Demo data lives only on this phone." : "Your account is tied to this phone's app. Signing out or deleting the app loses your history and friends."),
        h("button", { class: "btn danger ghost block", onclick: async () => {
          const ok = await sheet(store.demo ? "Reset demo?" : "Sign out?", store.demo ? "Clears your demo digs and friends on this phone." : "You won't be able to get back into this account.", [{ label: store.demo ? "Reset" : "Sign out", value: true, cls: "danger" }, { label: "Cancel", value: false, cls: "ghost" }]);
          if (ok) { await safely(() => store.signOut()); location.reload(); }
        } }, store.demo ? "Reset demo" : "Sign out"))), tabbar());
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    applySettings();
    buildMine();
    loadingScreen();
    await window.FathomStore.loadIndex(); // adds generated prompts before today's prompts are picked
    try {
      store = window.FathomStore.create();
      me = await store.init();
    } catch (e) { console.error(e); return errorScreen(e); }
    if (!me || !me.name) return renderOnboarding();
    await maybeAddFromLink();
    go("home");
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !game && me && me.name && E.londonDate() !== today) go(currentTab);
  });
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  window.addEventListener("DOMContentLoaded", boot);
})();
