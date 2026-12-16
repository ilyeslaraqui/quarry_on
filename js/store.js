// Quarry On data layer. Two interchangeable stores with the same methods:
//   SupabaseStore — real accounts, friends and population (used when config.js has Supabase keys)
//   DemoStore     — runs entirely on this device with simulated players (used when keys are blank)
(function (root) {
  "use strict";
  const E = root.FathomEngine;
  const CFG = root.FATHOM_CONFIG || {};

  function lsGet(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }

  // Group rows [{day, prompt_id, answer_key, n}] into {day: {promptId: {key: n}}}
  function groupCounts(rows) {
    const out = {};
    for (const r of rows || []) {
      if (!r.answer_key) continue;
      const d = (out[r.day] = out[r.day] || {});
      const p = (d[r.prompt_id] = d[r.prompt_id] || {});
      p[r.answer_key] = (p[r.answer_key] || 0) + Number(r.n || 1);
    }
    return out;
  }

  // ======================================================================
  // Supabase
  // ======================================================================
  function SupabaseStore() {
    const sb = root.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "fathom-auth" },
    });
    let me = null;

    async function rpc(name, args) {
      const { data, error } = await sb.rpc(name, args || {});
      if (error) throw new Error(error.message);
      return data;
    }

    return {
      demo: false,
      async init() {
        let { data: { session } } = await sb.auth.getSession();
        if (!session) {
          const { data, error } = await sb.auth.signInAnonymously();
          if (error) throw new Error("Sign-in failed: " + error.message + ". Is anonymous sign-in enabled in Supabase?");
          session = data.session;
        }
        const uid = session.user.id;
        const { data: prof, error } = await sb.from("profiles").select("id,name,code").eq("id", uid).maybeSingle();
        if (error) throw new Error(error.message);
        me = prof || { id: uid, name: null, code: null };
        return me;
      },
      me: () => me,
      async setName(name) {
        const { data, error } = await sb.from("profiles").upsert({ id: me.id, name }).select("id,name,code").single();
        if (error) throw new Error(error.message);
        me = data;
        return me;
      },
      async myAnswers(fromDay, toDay) {
        const { data, error } = await sb.from("answers").select("day,idx,prompt_id,answer_key,raw,tier")
          .gte("day", fromDay).lte("day", toDay).order("day").order("idx");
        if (error) throw new Error(error.message);
        return data;
      },
      async submit(day, idx, promptId, key, raw, tier) {
        const { error } = await sb.from("answers").insert({ day, idx, prompt_id: promptId, answer_key: key, raw: (raw || "").slice(0, 60), tier: tier || null });
        if (error && !/duplicate/i.test(error.message)) throw new Error(error.message);
      },
      async counts(fromDay, toDay) { return groupCounts(await rpc("answer_counts", { d_from: fromDay, d_to: toDay })); },
      async promptCounts(promptIds) {
        const rows = await rpc("prompt_counts", { pids: promptIds });
        const out = {};
        for (const r of rows) { (out[r.prompt_id] = out[r.prompt_id] || {})[r.answer_key] = Number(r.n); }
        return out;
      },
      // All finished players for a day, anonymised: [{player, picks:[{promptId,key}]}]
      async population(day) {
        const rows = await rpc("day_population", { d: day });
        const m = new Map();
        for (const r of rows) {
          if (!m.has(r.player)) m.set(r.player, []);
          m.get(r.player)[r.idx] = { promptId: r.prompt_id, key: r.answer_key, tier: r.tier };
        }
        return [...m.values()].map((picks) => ({ picks }));
      },
      async friends(day) { return await rpc("my_friends", { d: day }); }, // [{id,name,code,answered}]
      async friendAnswers(fromDay, toDay) { return await rpc("friends_answers", { d_from: fromDay, d_to: toDay }); }, // [{friend_id,name,day,idx,prompt_id,answer_key,tier}]
      async addFriend(code) { const r = await rpc("add_friend", { friend_code: code.trim().toUpperCase() }); return Array.isArray(r) ? r[0] : r; },
      async removeFriend(id) { await rpc("remove_friend", { fid: id }); },
      // "This stone looks wrong": one report per player per answer, a new one replaces the old
      async flag(promptId, key, label, tier, kind) {
        const { error } = await sb.from("flags").upsert({ user_id: me.id, prompt_id: promptId, answer_key: String(key).slice(0, 80), label: (label || "").slice(0, 80), tier: tier || null, kind });
        if (error) throw new Error(/relation .*flags|does not exist|schema cache/i.test(error.message) ? "Flags need the v12 database update: run supabase/schema.sql again in Supabase." : error.message);
      },
      async signOut() { await sb.auth.signOut(); },
    };
  }

  // ======================================================================
  // Demo (on-device, simulated players)
  // ======================================================================
  const DEMO_FRIENDS = [
    { id: "f-nadia", name: "Nadia", code: "NAD123", skill: 0.75 },
    { id: "f-tom", name: "Tom", code: "TOM456", skill: 0.45 },
    { id: "f-karim", name: "Karim", code: "KAR789", skill: 0.6 },
  ];
  const BOTS = 80;

  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  // A simulated player's pick for a prompt: samples the built-in popularity, bolder players reach deeper.
  const tierOf = (prompt, key) => (key ? E.scoreAnswer(prompt, key, {}).tier.key : "miss");
  function botPick(prompt, seedStr, skill) {
    const r = E.mulberry32(hashStr(seedStr));
    if (r() < 0.06) return null; // ran out of time
    const c = E.compile(prompt);
    const temp = 1 + skill * 1.6; // flattens the curve for bolder players
    let total = 0;
    const w = c.answers.map((a) => { const x = Math.pow(a.prior, 1 / temp); total += x; return x; });
    let u = r() * total;
    for (let i = 0; i < w.length; i++) { u -= w[i]; if (u <= 0) return c.answers[i].key; }
    return c.answers[0].key;
  }

  function DemoStore() {
    let me = lsGet("fathom-demo-me", null);
    const answers = () => lsGet("fathom-demo-answers", []);
    const friendList = () => lsGet("fathom-demo-friends", DEMO_FRIENDS.map((f) => f.id));
    const extraFriends = () => lsGet("fathom-demo-extra", []);
    const allFriendDefs = () => [...DEMO_FRIENDS, ...extraFriends()];
    const today = () => E.londonDate();

    // Simulated players finish their dives through the day, so "today" fills up gradually.
    function botsFor(day) {
      const prompts = E.dailyPrompts(day);
      const frac = day < today() ? 1 : Math.min(1, 0.35 + (1 - E.msUntilNextDay() / 86400000) * 0.65);
      const n = Math.round(BOTS * frac);
      const out = [];
      for (let b = 0; b < n; b++) {
        const skill = (hashStr("skill" + b) % 1000) / 1000;
        out.push({ picks: prompts.map((p, i) => { const key = botPick(p, `${day}|${b}|${i}`, skill); return { promptId: p.id, key, tier: tierOf(p, key) }; }) });
      }
      return out;
    }
    function friendPicks(f, day) {
      const prompts = E.dailyPrompts(day);
      if (day === today() && (hashStr(f.id + day) % 3) === 0 && new Date().getHours() < 20) return null; // hasn't dived yet
      return prompts.map((p, i) => { const key = botPick(p, `${f.id}|${day}|${i}`, f.skill); return { promptId: p.id, key, tier: tierOf(p, key) }; });
    }
    function everyone(day) {
      const list = botsFor(day);
      for (const f of allFriendDefs()) { const p = friendPicks(f, day); if (p) list.push({ picks: p }); }
      const mine = answers().filter((a) => a.day === day);
      if (mine.length) list.push({ picks: mine.map((a) => ({ promptId: a.prompt_id, key: a.answer_key, tier: a.tier })) });
      return list;
    }
    function completed(day) { return answers().filter((a) => a.day === day).length >= E.PROMPTS_PER_DIVE; }
    function answeredPrompt(day, pid) { return answers().some((a) => a.day === day && a.prompt_id === pid); }

    return {
      demo: true,
      async flag(promptId, key, label, tier, kind) {
        const f = lsGet("fathom-demo-flags", {}); f[promptId + "|" + key] = { label, tier, kind, at: Date.now() }; lsSet("fathom-demo-flags", f);
      },
      async init() { return me || { id: "me", name: null, code: null }; },
      me: () => me || { id: "me", name: null, code: null },
      async setName(name) {
        me = Object.assign({ id: "me", code: (me && me.code) || "DEMO" + String(hashStr(name) % 100).padStart(2, "0") }, me || {}, { name });
        lsSet("fathom-demo-me", me);
        return me;
      },
      async myAnswers(fromDay, toDay) { return answers().filter((a) => a.day >= fromDay && a.day <= toDay); },
      async submit(day, idx, promptId, key, raw, tier) {
        const all = answers();
        if (all.some((a) => a.day === day && a.idx === idx)) return;
        all.push({ day, idx, prompt_id: promptId, answer_key: key, raw, tier });
        lsSet("fathom-demo-answers", all);
      },
      async counts(fromDay, toDay) {
        const out = {};
        for (let d = fromDay; d <= toDay; d = E.addDays(d, 1)) {
          const gated = d >= E.addDays(today(), -1);
          const rows = [];
          for (const pl of everyone(d)) for (const p of pl.picks) {
            if (!p.key) continue;
            if (gated && !answeredPrompt(d, p.promptId)) continue;
            rows.push({ day: d, prompt_id: p.promptId, answer_key: p.key, n: 1 });
          }
          Object.assign(out, groupCounts(rows));
        }
        return out;
      },
      async promptCounts(promptIds) {
        // Pretend these prompts have been played on 3 earlier days.
        const out = {};
        for (const pid of promptIds) {
          const p = E.promptById(pid), m = (out[pid] = {});
          for (let b = 0; b < BOTS * 3; b++) {
            const k = botPick(p, `u|${pid}|${b}`, (hashStr("skill" + b) % 1000) / 1000);
            if (k) m[k] = (m[k] || 0) + 1;
          }
        }
        return out;
      },
      async population(day) {
        if (day >= E.addDays(today(), -1) && !completed(day)) return [];
        return everyone(day);
      },
      async friends(day) {
        const ids = friendList();
        return allFriendDefs().filter((f) => ids.includes(f.id)).map((f) => ({
          id: f.id, name: f.name, code: f.code, answered: friendPicks(f, day) ? 7 : 0,
        }));
      },
      async friendAnswers(fromDay, toDay) {
        const ids = friendList(), rows = [];
        for (let d = fromDay; d <= toDay; d = E.addDays(d, 1)) {
          if (d >= E.addDays(today(), -1) && !completed(d)) continue;
          for (const f of allFriendDefs()) {
            if (!ids.includes(f.id)) continue;
            const picks = friendPicks(f, d);
            if (!picks) continue;
            picks.forEach((p, i) => rows.push({ friend_id: f.id, name: f.name, day: d, idx: i, prompt_id: p.promptId, answer_key: p.key, tier: p.tier }));
          }
        }
        return rows;
      },
      async addFriend(code) {
        code = code.trim().toUpperCase();
        if (!/^[A-Z0-9]{4,8}$/.test(code)) throw new Error("That code doesn't look right.");
        if (me && code === me.code) throw new Error("That's your own code.");
        let f = allFriendDefs().find((x) => x.code === code);
        if (!f) {
          f = { id: "f-" + code.toLowerCase(), name: "Miner " + code.slice(0, 3), code, skill: (hashStr(code) % 1000) / 1000 };
          lsSet("fathom-demo-extra", [...extraFriends(), f]);
        }
        const ids = friendList();
        if (!ids.includes(f.id)) lsSet("fathom-demo-friends", [...ids, f.id]);
        return { id: f.id, name: f.name, code: f.code };
      },
      async removeFriend(id) { lsSet("fathom-demo-friends", friendList().filter((x) => x !== id)); },
      async signOut() { ["fathom-demo-me", "fathom-demo-answers", "fathom-demo-friends", "fathom-demo-extra"].forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }); me = null; },
    };
  }

  // ======================================================================
  // Worldwide answer files (answers/index.json + answers/<id>.json, made by tools/build-answers.mjs)
  // ======================================================================
  let answerIndex = null; // { version, ids: [], prompts: [{id, q}] } or false when there are no files
  // Loads answers/index.json once and adds the generated prompts it lists to the prompt bank, so the
  // daily pick and practice can use them. Must run before the day's prompts are chosen.
  async function loadIndex() {
    if (answerIndex !== null) return answerIndex;
    try {
      const r = await fetch("answers/index.json", { cache: "no-cache" });
      answerIndex = r.ok ? await r.json() : false;
    } catch (e) { answerIndex = false; }
    if (answerIndex && Array.isArray(answerIndex.prompts)) {
      const bank = root.FATHOM_PROMPTS, have = new Set(bank.map((p) => p.id));
      for (const p of answerIndex.prompts) if (p && p.id && p.q && !have.has(p.id)) { bank.push({ id: p.id, q: p.q, h: p.h || "", a: "", generated: true }); have.add(p.id); }
    }
    return answerIndex;
  }
  async function loadAnswers(ids) {
    await loadIndex();
    if (!answerIndex) return;
    const have = new Set(answerIndex.ids || []);
    await Promise.all([...new Set(ids)].filter((id) => have.has(id) && !E.hasFull(id)).map(async (id) => {
      try {
        const r = await fetch(`answers/${id}.json?v=${encodeURIComponent(answerIndex.version || "1")}`);
        if (r.ok) E.setFull(id, await r.json());
      } catch (e) { /* keep the built-in list for this prompt */ }
    }));
  }

  root.FathomStore = {
    loadIndex, loadAnswers,
    create() {
      if (!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY)) return DemoStore();
      if (!(root.supabase && root.supabase.createClient)) throw new Error("Couldn't load the online library. Check your connection and reopen the app.");
      return SupabaseStore();
    },
    lsGet, lsSet,
  };
})(window);
