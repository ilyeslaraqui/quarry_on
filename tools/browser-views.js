// Page views for answer rarity. Run in the same browser console as tools/browser-build.js, after
// QB.start has finished: reads its downloaded lists, looks up each item's English and French Wikipedia
// page, sums 60 days of views and downloads quarry-on-pageviews.json.gz ({ qid: [en, fr] }).
// Then: node tools/build-answers.mjs --raw quarry-on-answers.json.gz --views quarry-on-pageviews.json.gz
// PV.phase / PV.done / PV.total show progress (about an hour: Wikidata limits how fast it answers).
window.PV = { phase: "ids", done: 0, total: 0, views: {}, errors: [], retries: 0 };
(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open("quarry-build"); r.onsuccess = () => res(r.result); r.onerror = rej; });
  const all = await new Promise((r) => { const q = db.transaction("res").objectStore("res").getAll(); q.onsuccess = () => r(q.result); });
  const keys = await new Promise((r) => { const q = db.transaction("res").objectStore("res").getAllKeys(); q.onsuccess = () => r(q.result); });
  const qids = new Set();
  keys.forEach((k, i) => {
    if (!all[i] || !all[i].items) return;
    all[i].items.slice().sort((a, b) => b[1] - a[1]).slice(0, 800).forEach((it) => it[4] && qids.add(it[4]));
  });
  const ids = [...qids];
  const pool = async (jobs, n, fn) => { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) { const j = jobs[i++]; for (let t = 0; t < 8; t++) { try { await fn(j); break; } catch (e) { PV.retries++; if (t === 7) PV.errors.push(String(e).slice(0, 100)); await new Promise((r) => setTimeout(r, 3000 * (t + 1))); } } PV.done++; } })); };
  const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
  const title = { enwiki: {}, frwiki: {} }; // title -> [qid]
  PV.phase = "titles"; PV.done = 0; PV.total = Math.ceil(ids.length / 50); PV.nids = ids.length;
  await pool(chunk(ids, 50), 4, async (b) => {
    const r = await fetch("https://www.wikidata.org/w/api.php?action=wbgetentities&props=sitelinks&sitefilter=enwiki|frwiki&format=json&maxlag=10&origin=*&ids=" + b.join("|")).then((r) => r.json());
    if (!r.entities) throw new Error(JSON.stringify(r.error || r).slice(0, 80));
    for (const [q, e] of Object.entries(r.entities)) for (const s of ["enwiki", "frwiki"]) { const t = e.sitelinks && e.sitelinks[s]; if (t) (title[s][t.title] = title[s][t.title] || []).push(q); }
  });
  for (const [s, li] of [["enwiki", 0], ["frwiki", 1]]) {
    const lang = s.slice(0, 2), ts = Object.keys(title[s]);
    PV.phase = "views-" + lang; PV.done = 0; PV.total = Math.ceil(ts.length / 50);
    await pool(chunk(ts, 50), 4, async (b) => {
      let cont = {}, got = {};
      for (let guard = 0; guard < 20; guard++) {
        const u = new URLSearchParams(Object.assign({ action: "query", prop: "pageviews", pvipdays: "60", format: "json", formatversion: "2", origin: "*", titles: b.join("|") }, cont));
        const r = await fetch(`https://${lang}.wikipedia.org/w/api.php?` + u).then((r) => r.json());
        if (!r.query) throw new Error(JSON.stringify(r.error || r).slice(0, 80));
        const back = {}; // normalized/redirected title -> original
        for (const x of [...(r.query.normalized || []), ...(r.query.redirects || [])]) back[x.to] = back[x.from] || x.from;
        for (const p of r.query.pages || []) {
          if (!p.pageviews) continue;
          let sum = 0; for (const v of Object.values(p.pageviews)) sum += v || 0;
          const orig = back[p.title] || p.title;
          got[orig] = (got[orig] || 0) + sum;
        }
        if (!r.continue) break;
        cont = r.continue;
      }
      for (const [t, v] of Object.entries(got)) for (const q of title[s][t] || []) { (PV.views[q] = PV.views[q] || [0, 0])[li] = Math.max(PV.views[q][li], v); }
    });
  }
  PV.phase = "saving";
  const blob = await new Response(new Blob([JSON.stringify(PV.views)]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "quarry-on-pageviews.json.gz"; document.body.appendChild(a); a.click();
  PV.mb = blob.size / 1e6; PV.phase = "done";
})().catch((e) => { PV.phase = "error"; PV.err = String(e); });
