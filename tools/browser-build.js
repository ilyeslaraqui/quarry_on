// Quarry On: fetches every answer list in a browser tab, then saves them as one file,
// quarry-on-answers.json.gz, for `node tools/build-answers.mjs --raw quarry-on-answers.json.gz`.
//
// Use it when Node can't reach Wikidata. Open https://api.gbif.org/v1/ in a browser (its page
// allows requests to Wikidata, GBIF and GitHub), open the developer console, paste
// tools/fetch-core.js, then this file, then run:
//   QB.start(<contents of tools/manifest.json>)     (make it with: node tools/build-answers.mjs --manifest)
// Progress: QB.status(). It keeps finished lists in the browser (IndexedDB), so a reload can resume
// with QB.start(manifest) again. When it's done: QB.save().
(function () {
  const WDQS = "https://query.wikidata.org/sparql";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const QB = (window.QB = { total: 0, done: 0, failed: [], running: {}, log: [], startedAt: 0, finishedAt: 0, queries: 0 });
  const log = (m) => { QB.log.push(new Date().toISOString().slice(11, 19) + " " + m); if (QB.log.length > 400) QB.log.shift(); };

  // ---- storage (IndexedDB)
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open("quarry-build", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("res");
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction("res", mode); const st = t.objectStore("res"); const out = fn(st); t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); }); };
  const put = (k, v) => tx("readwrite", (st) => st.put(v, k));
  const get = (k) => tx("readonly", (st) => st.get(k));
  const del = (k) => tx("readwrite", (st) => st.delete(k));
  const keys = () => tx("readonly", (st) => st.getAllKeys());

  // ---- network: at most 3 Wikidata queries at once, retries on rate limits
  let slots = 4;
  const waiters = [];
  const acquire = async () => { while (slots <= 0) await new Promise((r) => waiters.push(r)); slots--; };
  const release = () => { slots++; const w = waiters.shift(); if (w) w(); };
  async function sparql(query) {
    for (let t = 1; ; t++) {
      await acquire();
      let r, text;
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 100000);
        try {
          r = await fetch(WDQS, { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/sparql-results+json" }, body: "query=" + encodeURIComponent(query) });
          text = await r.text();
        } finally { clearTimeout(timer); }
      } catch (e) {
        release();
        if (t < 5) { await sleep(t * 5000); continue; }
        const er = new Error("network: " + e.message); er.timeout = e.name === "AbortError"; throw er;
      }
      release();
      QB.queries++;
      if (r.ok) return JSON.parse(text).results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
      const isTimeout = text.includes("TimeoutException");
      if (!isTimeout && (r.status === 429 || r.status >= 500) && t < 8) {
        const ra = Number(r.headers.get("retry-after")) || 0;
        await sleep(Math.max(ra * 1000, t * 6000));
        continue;
      }
      const err = new Error(`HTTP ${r.status}${isTimeout ? " (Wikidata query timed out)" : " " + text.slice(0, 160)}`);
      err.timeout = isTimeout;
      throw err;
    }
  }
  async function getJSON(url) {
    for (let t = 1; ; t++) {
      try { const r = await fetch(url); if (r.ok) return await r.json(); if (t >= 5) throw new Error("HTTP " + r.status); }
      catch (e) { if (t >= 5) throw e; }
      await sleep(t * 3000);
    }
  }
  async function getText(url) {
    for (let t = 1; ; t++) {
      try { const r = await fetch(url); if (r.ok) return await r.text(); if (t >= 5) throw new Error("HTTP " + r.status); }
      catch (e) { if (t >= 5) throw e; }
      await sleep(t * 3000);
    }
  }

  // ---- jobs
  async function runJob(job) {
    QB.running[job.id] = "started";
    const t0 = Date.now();
    try {
      const res = await window.QuarryFetch.fetchSource(job.src, { sparql, getJSON }, (n, total) => { QB.running[job.id] = `names ${n}/${total}`; });
      await put(job.id, { check: res.check, note: res.note || "", items: res.items.map((it) => [it.label, it.sl, it.desc || "", it.names.filter((x) => x !== it.label), it.id]) });
      log(`${job.id}: ${res.check.ok ? res.items.length + " items" : "id check failed: " + res.check.msg} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    } catch (e) {
      await put(job.id, { error: e.message });
      QB.failed.push(job.id);
      log(`${job.id}: FAILED ${e.message}`);
    }
    delete QB.running[job.id];
    QB.done++;
  }
  QB.start = async (manifest, workers = 4) => {
    if (QB.startedAt && !QB.finishedAt) return "already running";
    QB.manifest = manifest;
    QB.startedAt = Date.now(); QB.finishedAt = 0; QB.failed = [];
    const have = new Set(await keys());
    for (const [name, url] of Object.entries(manifest.dicts || {})) {
      if (!have.has("dict:" + name)) { await put("dict:" + name, await getText(url)); log("dictionary " + name); }
    }
    const todo = manifest.jobs.filter((j) => !have.has(j.id));
    QB.total = manifest.jobs.length; QB.done = QB.total - todo.length;
    let next = 0;
    const worker = async () => { while (next < todo.length) await runJob(todo[next++]); };
    await Promise.all(Array.from({ length: workers }, worker));
    QB.finishedAt = Date.now();
    log("all lists fetched");
    return "done";
  };
  // fetch again the lists that failed (e.g. a Wikidata timeout), with a lower minimum if asked
  QB.retryFailed = async () => {
    const all = await keys();
    for (const k of all) { if (k.startsWith("dict:")) continue; const v = await get(k); if (v && v.error) await del(k); }
    QB.startedAt = 0;
    return QB.start(QB.manifest);
  };
  QB.status = () => ({
    done: QB.done, total: QB.total, failed: QB.failed.length, queries: QB.queries,
    minutes: QB.startedAt ? (((QB.finishedAt || Date.now()) - QB.startedAt) / 60000).toFixed(1) : 0,
    running: QB.running, last: QB.log.slice(-6), finished: !!QB.finishedAt,
  });
  QB.summary = async () => {
    const out = {};
    for (const k of await keys()) { if (k.startsWith("dict:")) continue; const v = await get(k); out[k] = v.error ? "ERR " + v.error.slice(0, 80) : v.check && !v.check.ok ? "CHECK " + v.check.msg.slice(0, 80) : v.items.length; }
    return out;
  };
  // Saves everything as one gzip file (streamed, so big lists don't need one huge string).
  QB.save = async (name = "quarry-on-answers.json.gz") => {
    const ks = await keys();
    const enc = new TextEncoder();
    let i = 0;
    const parts = [];
    const stream = new ReadableStream({
      async pull(ctl) {
        if (i === 0) ctl.enqueue(enc.encode(`{"built":${JSON.stringify(new Date().toISOString())},"sources":{`));
        while (i < ks.length && ks[i].startsWith("dict:")) i++;
        if (i < ks.length) {
          const k = ks[i]; const v = await get(k);
          ctl.enqueue(enc.encode((parts.length ? "," : "") + JSON.stringify(k) + ":" + JSON.stringify(v)));
          parts.push(k); i++;
          return;
        }
        const dicts = {};
        for (const k of ks.filter((x) => x.startsWith("dict:"))) dicts[k.slice(5)] = await get(k);
        ctl.enqueue(enc.encode(`},"dicts":${JSON.stringify(dicts)}}`));
        ctl.close();
      },
    });
    const blob = await new Response(stream.pipeThrough(new CompressionStream("gzip"))).blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    QB.saved = { name, mb: (blob.size / 1048576).toFixed(1), lists: parts.length };
    return QB.saved;
  };
})();
