// Quarry On: fetches the raw answer lists for one prompt source, from Wikidata and GBIF.
// Shared by tools/build-answers.mjs (Node) and tools/browser-build.js (a browser tab), so both
// build exactly the same lists. It only needs two functions from its host:
//   io.sparql(query) → rows as plain objects ({item: "http://…/Q42", sl: "12", …})
//   io.getJSON(url)  → parsed JSON
// and returns { check: {ok, msg}, items: [{ id, sl, label, desc, names: [...] }] }.
(function (root) {
  // Latin-script languages, so answers typed by people from many cultures match (names in Arabic,
  // Chinese and other scripts can't be typed the same way on a Latin keyboard, so they're left out).
  // "mul" is Wikidata's label for all languages at once: many names that are the same everywhere
  // (Titanic, Beyoncé, Psycho…) only have that one now, so it counts as English.
  const LANGS = ["en", "mul", "fr", "es", "de", "it", "pt", "nl", "ca", "pl", "sv", "da", "no", "fi", "cs", "ro", "hu", "tr", "id", "ms", "sw", "tl", "vi", "hr", "sk"];
  const NAME_BATCH = 300;
  // farm animals and pets, which turn up in wild-animal records now and then
  const DOMESTIC = /^(Bos taurus|Bos indicus|Capra hircus|Ovis aries|Equus caballus|Equus asinus|Felis catus|Canis familiaris|Canis lupus familiaris|Sus domesticus|Bubalus bubalis|Camelus dromedarius|Gallus gallus domesticus|Anser anser domesticus|Columba livia domestica|Cavia porcellus|Oryctolagus cuniculus domesticus)$/;
  const qid = (uri) => String(uri).replace("http://www.wikidata.org/entity/", "");
  const latin = (s) => !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(s);
  const fold = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  async function checkClasses(check, io) {
    const ids = Object.keys(check || {});
    if (!ids.length) return { ok: true, msg: "" };
    const rows = await io.sparql(`SELECT ?q ?l WHERE { VALUES ?q { ${ids.map((i) => "wd:" + i).join(" ")} } ?q rdfs:label ?l . FILTER(LANG(?l) IN ("en", "mul")) }`);
    // every English or all-language label of each id; any one of them may match
    const got = {};
    for (const r of rows) (got[qid(r.q)] = got[qid(r.q)] || []).push(r.l);
    // the query service sometimes leaves a label out of a batch: ask again one by one
    for (const i of ids.filter((x) => !got[x])) {
      const one = await io.sparql(`SELECT ?l WHERE { wd:${i} rdfs:label ?l . FILTER(LANG(?l) IN ("en", "mul")) } # retry`);
      if (one.length) got[i] = one.map((r) => r.l);
    }
    // A few items come back with no English label at all from the query service (Beyoncé, Angiosperms…):
    // only a label that's there and wrong means a wrong id.
    const bad = ids.filter((i) => got[i] && !got[i].some((l) => new RegExp(check[i], "i").test(l)));
    return { ok: !bad.length, msg: bad.map((i) => `${i} is "${got[i].join(" / ")}", expected "${check[i]}"`).join("; ") };
  }

  // Names, descriptions and common names for a set of item ids, in batches. Returns the items with
  // their best English label: a taxon's English common name (P1843) beats a Latin label.
  async function details(entries, io, progress) {
    const ids = [...entries.keys()];
    const langs = LANGS.map((l) => `"${l}"`).join(",");
    // a batch whose answer gets cut off (too many names) is fetched again in halves
    const fetchNames = async (chunk) => {
      try { return await namesQuery(chunk); }
      catch (e) { if (!e.timeout || chunk.length < 20) throw e; const h = chunk.length >> 1; return [...await fetchNames(chunk.slice(0, h)), ...await fetchNames(chunk.slice(h))]; }
    };
    const namesQuery = (chunk) => query(io, `SELECT ?item ?l ?k ?lang WHERE { VALUES ?item { ${chunk.map((x) => "wd:" + x).join(" ")} }
  { ?item rdfs:label ?l BIND("L" AS ?k) FILTER(LANG(?l) IN (${langs})) } UNION
  { ?item skos:altLabel ?l BIND("A" AS ?k) FILTER(LANG(?l) IN (${langs})) } UNION
  { ?item wdt:P1843 ?l BIND("C" AS ?k) FILTER(LANG(?l) IN (${langs})) } UNION
  { ?item wdt:P225 ?l BIND("S" AS ?k) } UNION
  { ?item schema:description ?l BIND("D" AS ?k) FILTER(LANG(?l) = "en") }
  BIND(LANG(?l) AS ?lang) }`);
    for (let i = 0; i < ids.length; i += NAME_BATCH) {
      const chunk = ids.slice(i, i + NAME_BATCH);
      const rows = await fetchNames(chunk);
      for (const r of rows) {
        const it = entries.get(qid(r.item));
        if (!it) continue;
        if (r.k === "D") { it.desc = it.desc || r.l; continue; }
        if (r.lang === "en" && r.k === "L") it.enLabel = r.l;
        if (r.lang === "mul" && r.k === "L") it.mulLabel = r.l;
        if (r.lang === "en" && r.k === "C" && !it.enCommon) it.enCommon = r.l;
        if (r.lang === "en" && r.k === "A" && !it.enAlt) it.enAlt = r.l;
        if (r.k === "S") it.sci = r.l;
        if (!latin(r.l)) continue;
        const k = fold(r.l);
        if (k && k.length <= 60 && !it._seen.has(k)) { it._seen.add(k); it.names.push(r.l); }
      }
      if (progress) progress(Math.min(i + NAME_BATCH, ids.length), ids.length);
    }
    return [...entries.values()].map((it) => {
      let label = it.enLabel && latin(it.enLabel) ? it.enLabel : it.mulLabel && latin(it.mulLabel) ? it.mulLabel : "";
      const latinName = !label || label === it.sci || (it.sci && /^[A-Z][a-z]+( [a-z]+){1,2}$/.test(label));
      if (latinName && it.enCommon) label = it.enCommon;
      else if (latinName && it.enAlt && it.sci && !/^[A-Z][a-z]+ [a-z]+/.test(it.enAlt)) label = it.enAlt;
      if (!label) label = it.names[0] || "";
      const names = [label, ...it.names.filter((n) => fold(n) !== fold(label))];
      return { id: it.id, sl: it.sl, label, desc: it.desc || "", names, sci: it.sci || "" };
    }).filter((x) => x.label && !/^Q\d+$/.test(x.label));
  }
  const entryMap = (rows) => {
    const m = new Map();
    for (const r of rows) { const id = qid(r.item); if (!m.has(id)) m.set(id, { id, sl: Number(r.sl) || 0, names: [], _seen: new Set(), desc: "" }); }
    return m;
  };
  // A result cut off mid-way (the query service stops streaming at its time limit) is a timeout too.
  async function query(io, q) {
    try { return await io.sparql(q); }
    catch (e) { if (/JSON|Unexpected (end|token)/i.test(e.message)) e.timeout = true; throw e; }
  }

  async function wikidataSource(src, io, progress) {
    const check = await checkClasses(src.check, io);
    if (!check.ok) return { check, items: [] };
    const run = (where, limit) => query(io, `SELECT DISTINCT ?item ?sl WHERE { ${where} ?item wikibase:sitelinks ?sl . FILTER(?sl >= ${src.min || 1}) } ORDER BY DESC(?sl) LIMIT ${limit}`);
    const limit = src.limit || 5000;
    let rows, note = "";
    try { rows = await run(src.where, limit); }
    catch (e) {
      if (!e.timeout) throw e;
      const fallback = src.fallback || (src.where.includes("wdt:P31/wdt:P279*") ? src.where.replaceAll("wdt:P31/wdt:P279*", "wdt:P31") : null);
      try { rows = await run(src.where, Math.min(limit, 4000)); note = "big query timed out; kept the 4,000 best known"; }
      catch (e2) {
        if (!e2.timeout || !fallback) throw e2;
        rows = await run(fallback, limit); note = "main query timed out; used the simpler one";
      }
    }
    return { check, note, items: await details(entryMap(rows), io, progress) };
  }

  // Every species with at least src.minCount wild observations in the countries: GBIF's facet counts
  // over iNaturalist's research-grade records (captive and cultivated ones are excluded there),
  // matched to Wikidata through the GBIF taxon id (P846).
  async function gbifSource(src, io, progress) {
    const base = "https://api.gbif.org/v1/occurrence/search?limit=0&facet=speciesKey&facetLimit=1000&occurrenceStatus=PRESENT" +
      `&datasetKey=${src.dataset || "50c9509d-22c7-4a22-a47d-8c48425ef4a7"}` +
      [].concat(src.taxonKey).map((k) => "&taxonKey=" + k).join("") + `&facetMincount=${src.minCount || 2}` + src.countries.map((c) => "&country=" + c).join("");
    const keys = [];
    for (let off = 0; off < 20000; off += 1000) {
      const j = await io.getJSON(base + "&facetOffset=" + off);
      const c = (j.facets && j.facets[0] && j.facets[0].counts) || [];
      for (const x of c) keys.push(String(x.name));
      if (c.length < 1000) break;
    }
    const rows = [];
    for (let i = 0; i < keys.length; i += 300) {
      const chunk = keys.slice(i, i + 300);
      rows.push(...await query(io, `SELECT ?item ?sl WHERE { VALUES ?g { ${chunk.map((k) => JSON.stringify(k)).join(" ")} } ?item wdt:P846 ?g ; wikibase:sitelinks ?sl . FILTER(?sl >= ${src.min || 1}) }`));
    }
    rows.sort((a, b) => Number(b.sl) - Number(a.sl));
    const items = (await details(entryMap(rows.slice(0, src.limit || 8000)), io, progress)).filter((it) => !DOMESTIC.test(it.sci));
    return { check: { ok: true, msg: "" }, note: `${keys.length} species on GBIF`, items };
  }

  async function fetchSource(src, io, progress) {
    if (src.kind === "wikidata") return wikidataSource(src, io, progress);
    if (src.kind === "gbif") return gbifSource(src, io, progress);
    throw new Error("unknown source kind " + src.kind);
  }

  root.QuarryFetch = { LANGS, fetchSource };
})(typeof window !== "undefined" ? window : globalThis);
