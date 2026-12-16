// Where each hand-written prompt's worldwide answers come from (Quarry On). Used by tools/build-answers.mjs.
//
// kind "wikidata": `where` is a SPARQL pattern that binds ?item.
//   min     – minimum Wikipedia language editions (sitelinks) an item needs; filters out noise
//   limit   – most items to keep (the most-linked first)
//   check   – Wikidata ids used in `where` → a word their English label must contain. If a check
//             fails the prompt is skipped (and keeps its hand-written list) instead of filling up with junk.
//   closed  – true for complete sets (countries, elements…): Wikidata only adds other-language
//             names and spellings to the hand-written answers, never new answers.
//   desc    – keep Wikidata's short description (shown in "Did you mean…?", e.g. "bridge in Morocco")
//   strip   – generic words to drop to make an extra short name ("Mohammed VI Bridge" → "Mohammed VI")
// kind "words": answers from an English dictionary.
//   rhyme   – CMU pronouncing-dictionary ending, e.g. "AE T" for words rhyming with "cat"
//   re      – regular expression the word must match
// Prompts not listed here keep their hand-written list only.

const BRIDGE = ["bridge", "pont", "puente", "ponte", "brucke", "brug", "most", "viaduct", "viaduc"];
const MOUNT = ["mount", "mont", "monte", "mountain", "mountains", "pic", "pico", "jebel", "djebel", "jbel", "peak"];
const RIVER = ["river", "rio", "fleuve", "riviere", "oued", "wadi", "fluss", "rivier", "fiume"];
const CASTLE = ["castle", "chateau", "castillo", "castello", "schloss", "burg", "palace", "palais", "palacio", "palazzo"];
const STATION = ["station", "tube station", "underground station"];
const SHIP = ["hms", "uss", "rms", "ss", "hmy", "ins", "french aircraft carrier", "aircraft carrier", "porte avions", "battleship", "cuirasse", "french battleship", "ocean liner", "paquebot", "cruise ship", "yacht", "frigate", "fregate", "submarine", "sous marin", "schooner", "ship"];

export default {
  p001: { kind: "wikidata", where: "?item wdt:P279+ wd:Q178 .", min: 1, limit: 3000, check: { Q178: "pasta" } , excludeDesc: "\\bbun\\b|bread|cake|pastry" },
  p002: { kind: "wikidata", closed: true, where: "?item wdt:P31 wd:Q6256 ; wdt:P30 wd:Q15 .", min: 1, check: { Q6256: "country", Q15: "africa" } },
  p004: { kind: "wikidata", where: "?item wdt:P279+ wd:Q1364 .", min: 3, limit: 8000, check: { Q1364: "fruit" } },
  p005: { kind: "wikidata", closed: true, where: "?item wdt:P31/wdt:P279* wd:Q5119 ; wdt:P17/wdt:P30 wd:Q46 .", min: 1, check: { Q5119: "capital", Q46: "europe" } },
  p007: { kind: "wikidata", closed: true, where: "?item wdt:P118 wd:Q9448 .", min: 1, check: { Q9448: "premier league" } },
  p008: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q9143 .", min: 2, limit: 6000, check: { Q9143: "programming language" } },
  p009: { kind: "wikidata", where: "hint:Query hint:optimizer \"None\" . VALUES ?c { wd:Q2537 wd:Q634 wd:Q2199 } ?sub wdt:P279* ?c . ?item wdt:P31 ?sub .", min: 2, limit: 3000, desc: true, check: { Q2537: "satellite", Q634: "planet", Q2199: "dwarf planet" } },
  p011: { kind: "wikidata", where: "?item wdt:P279+ wd:Q34379 .", min: 2, limit: 5000, check: { Q34379: "musical instrument" } },
  p012: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q786820 .", min: 2, limit: 6000, desc: true, check: { Q786820: "automobile manufacturer" } },
  p014: { kind: "wikidata", where: "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q11004 .", min: 2, limit: 6000, check: { Q11004: "vegetable" } },
  p015: { kind: "wikidata", where: "?item wdt:P106 wd:Q1028181 .", min: 6, limit: 25000, desc: true, check: { Q1028181: "painter" } },
  p017: { kind: "wikidata", where: "?item wdt:P16 wd:Q20075 .", min: 1, strip: STATION, stripLabel: true, check: { Q20075: "london underground" } , excludeLabel: "\\bline$|railway$", excludeDesc: "underground line|railway line" },
  p018: { kind: "wikidata", where: "{ ?item wdt:P31/wdt:P279?/wdt:P279? wd:Q188784 } UNION { ?item wdt:P106 wd:Q188784 }", min: 2, limit: 5000, desc: true, check: { Q188784: "superhero" } },
  p019: { kind: "wikidata", generics: true, where: "?item wdt:P105 wd:Q7432 ; wdt:P171+ wd:Q5113 .", min: 4, limit: 20000, check: { Q7432: "species", Q5113: "bird" } },
  p020: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q131436 .", min: 2, limit: 6000, check: { Q131436: "board game" } },
  p021: { kind: "wikidata", closed: true, where: "?item wdt:P31 wd:Q6256 .", min: 1, check: { Q6256: "country" } },
  p022: { kind: "wikidata", where: "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q10943 .", min: 1, limit: 4000, desc: true, check: { Q10943: "cheese" } },
  p023: { kind: "wikidata", where: "?item wdt:P1080 wd:Q5410773 ; wdt:P31/wdt:P279* wd:Q95074 .", min: 1, check: { Q5410773: "harry potter", Q95074: "character" } },
  p024: { kind: "wikidata", where: "?item wdt:P1402 ?fma .", min: 4, limit: 8000, check: {} },
  p026: { kind: "union", of: ["p026", "w-catbreed", "w-horse"] }, // dog breeds plus cat and horse breeds
  p027: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q22989102 .", min: 1, limit: 3000, check: { Q22989102: "greek deity" } },
  p029: { kind: "wikidata", generics: true, where: "?item wdt:P105 wd:Q7432 ; wdt:P171+ wd:Q7377 .", min: 3, limit: 15000, check: { Q7432: "species", Q7377: "mammal" } },
  p030: { kind: "wikidata", where: "VALUES ?studio { wd:Q127552 wd:Q191224 } ?item wdt:P272 ?studio ; wdt:P31/wdt:P279* wd:Q11424 .", min: 1, check: { Q127552: "pixar", Q191224: "disney", Q11424: "film" } , includeDesc: "animat|cartoon" },
  p031: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q515 ; wdt:P17 wd:Q30 .", min: 4, limit: 15000, desc: true, check: { Q515: "city", Q30: "united states" } },
  p032: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q83437 .", min: 1, limit: 3000, check: { Q83437: "gemstone" } , excludeLabel: "diamond$|^star of|^the ", excludeDesc: "carat|famous|necklace|jewel|brooch|tiara|crown|diamond|individual|gemstone found" },
  p033: { kind: "wikidata", where: "VALUES ?occ { wd:Q901 wd:Q169470 wd:Q593644 wd:Q864503 wd:Q11063 } ?item wdt:P106 ?occ .", min: 8, limit: 25000, desc: true, check: { Q901: "scientist", Q169470: "physicist", Q593644: "chemist", Q864503: "biologist", Q11063: "astronomer" } },
  p034: { kind: "words", rhyme: "AE T", exclude: ["cat"] },
  p035: { kind: "wikidata", closed: true, where: "?item wdt:P50 wd:Q692 .", min: 1, check: { Q692: "shakespeare" } },
  p036: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q12280 .", min: 3, limit: 25000, desc: true, strip: BRIDGE, check: { Q12280: "bridge" } },
  p037: { kind: "wikidata", where: "?item wdt:P106 wd:Q937857 .", min: 8, limit: 30000, desc: true, check: { Q937857: "association football player" } },
  p038: { kind: "words", re: "q(?!u)" },
  p039: { kind: "wikidata", where: "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q134768 .", min: 1, limit: 3000, check: { Q134768: "cocktail" } },
  p040: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q8502 .", min: 5, limit: 25000, desc: true, strip: MOUNT, check: { Q8502: "mountain" } },
  p041: { kind: "wikidata", generics: true, where: "hint:Query hint:optimizer \"None\" . VALUES ?fam { wd:Q46299 wd:Q25400 wd:Q25308 wd:Q53480 wd:Q155941 wd:Q145869 wd:Q155848 wd:Q3360397 wd:Q144723 wd:Q25995 wd:Q157115 wd:Q156060 wd:Q155945 wd:Q155802 wd:Q975872 wd:Q1748235 wd:Q148650 wd:Q2630851 wd:Q161189 wd:Q464561 wd:Q156179 wd:Q156609 wd:Q157216 wd:Q26568 } VALUES ?rank { wd:Q34740 wd:Q7432 } ?item wdt:P171+ ?fam . ?item wdt:P105 ?rank .", min: 15, limit: 6000, check: { Q46299: "rosaceae|rose family", Q25400: "asteraceae|daisy", Q25308: "orchid", Q34740: "genus", Q7432: "species" } },
  p042: { kind: "wikidata", where: "{ ?item wdt:P31 wd:Q33125444 } UNION { ?item wdt:P8345 wd:Q462 ; wdt:P31/wdt:P279?/wdt:P279? wd:Q95074 }", min: 1, limit: 5000, check: { Q462: "star wars", Q33125444: "character from star wars", Q95074: "character" } },
  p043: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q95074 ; wdt:P106 wd:Q842782 .", min: 3, desc: true, check: { Q95074: "character", Q842782: "detective" } },
  p044: { kind: "wikidata", closed: true, where: "?item wdt:P31 wd:Q11344 .", min: 1, check: { Q11344: "chemical element" } },
  p045: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q1751429 .", min: 1, limit: 3000, check: { Q1751429: "fast food" } },
  p047: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q8142 .", min: 2, limit: 3000, desc: true, check: { Q8142: "currency" } },
  p048: { kind: "wikidata", where: "VALUES ?cls { wd:Q23413 wd:Q16560 } ?item wdt:P31/wdt:P279* ?cls .", min: 3, limit: 25000, desc: true, strip: CASTLE, check: { Q23413: "castle", Q16560: "palace" } },
  p050: { kind: "wikidata", where: "?item wdt:P106 wd:Q36834 .", min: 5, limit: 20000, desc: true, check: { Q36834: "composer" } },
  p052: { kind: "wikidata", where: "{ ?item wdt:P31/wdt:P279?/wdt:P279? wd:Q6498903 } UNION { ?item wdt:P106 wd:Q6498903 }", min: 2, limit: 5000, desc: true, check: { Q6498903: "supervillain" } },
  p053: { kind: "wikidata", where: "?item wdt:P131+ wd:Q90 . FILTER NOT EXISTS { ?item wdt:P31 wd:Q5 } FILTER NOT EXISTS { ?item wdt:P31 wd:Q79007 }", min: 3, limit: 10000, desc: true, check: { Q90: "paris", Q5: "human", Q79007: "street" } },
  p056: { kind: "wikidata", where: "?item wdt:P106 wd:Q36180 .", min: 10, limit: 25000, desc: true, check: { Q36180: "writer" } },
  p057: { kind: "wikidata", where: "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q182940 .", min: 1, limit: 5000, desc: true, check: { Q182940: "dessert" } },
  p058: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q4022 .", min: 4, limit: 25000, desc: true, strip: RIVER, check: { Q4022: "river" } },
  p059: { kind: "wikidata", where: "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q7802 .", min: 1, limit: 4000, desc: true, check: { Q7802: "bread" } },
  p060: { kind: "wikidata", where: "?item wdt:P31/wdt:P279?/wdt:P279? wd:Q3966183 .", min: 1, limit: 3000, check: { Q3966183: "pok" } },
  p055: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q212434 .", min: 2, limit: 3000, check: { Q212434: "olympic sport" } , excludeLabel: "\\b(1[89]|20)\\d\\d\\b|stage \\d|–", excludeDesc: "edition|season|championships? (held|in \\d)" },
  p064: { kind: "wikidata", closed: true, where: "?item wdt:P31 wd:Q6256 .", min: 1, check: { Q6256: "country" } },
  p065: { kind: "wikidata", where: "VALUES ?c { wd:Q11446 wd:Q1229765 } ?item wdt:P31/wdt:P279* ?c .", min: 3, limit: 20000, desc: true, strip: SHIP, check: { Q11446: "ship", Q1229765: "watercraft|boat|vessel" } },
  p066: { kind: "wikidata", where: "?item wdt:P106 wd:Q10833314 .", min: 4, limit: 15000, desc: true, check: { Q10833314: "tennis player" } },
  p067: { kind: "wikidata", where: "?item wdt:P106 wd:Q170790 .", min: 5, limit: 15000, desc: true, check: { Q170790: "mathematician" } },
  p068: { kind: "wikidata", closed: true, where: "?item wdt:P31 wd:Q6256 ; wdt:P30 wd:Q48 .", min: 1, check: { Q6256: "country", Q48: "asia" } },
  p069: { kind: "wikidata", where: "VALUES ?c { wd:Q132241 wd:Q1445650 } ?item wdt:P31/wdt:P279* ?c .", min: 3, limit: 12000, desc: true, check: { Q132241: "festival", Q1445650: "holiday" } },
  p070: { kind: "words", re: "ology$" },
  p006: { kind: "wikidata", generics: true, where: "hint:Query hint:optimizer \"None\" . VALUES ?grp { wd:Q160 wd:Q30263 wd:Q25431 } ?item wdt:P171+ ?grp . ?item wdt:P105 wd:Q7432 .", min: 2, limit: 3000, check: { Q160: "cetace", Q30263: "pinniped", Q25431: "sirenia", Q7432: "species" } },
  p010: { kind: "wikidata", where: "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q768267 .", min: 1, limit: 3000, check: { Q768267: "breakfast cereal" } },
  p013: { kind: "wikidata", where: "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q877517 .", min: 2, limit: 3000, check: { Q877517: "ball game" } , excludeLabel: "federation|association|league|club|championship|\\bcup\\b|team|tournament|season", excludeDesc: "federation|organi[sz]ation|association|league|club|competition|tournament|company|venue|stadium" },
  p016: { kind: "wikidata", where: "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q103632 .", min: 1, limit: 3000, strip: ["opening", "defence", "defense", "gambit", "variation", "attack", "game"], check: { Q103632: "chess opening" } },
  p028: { kind: "wikidata", where: "hint:Query hint:optimizer \"None\" . VALUES ?c { wd:Q3773693 wd:Q212920 wd:Q1521410 } ?sub wdt:P279* ?c . ?item wdt:P31|wdt:P279 ?sub .", min: 3, limit: 4000, check: { Q3773693: "kitchen utensil", Q212920: "home appliance", Q1521410: "kitchenware" } , excludeDesc: "phone|smartphone|mobile|laptop|computer|television|tablet|camera|console|brand|company|manufacturer|watch|robot|vehicle|car\\b|workstation|scanner|anatom|bone", includeDesc: "kitchen|cook|food|utensil|appliance|bak|knife|pan\\b|pot\\b|dish|drink|coffee|tea\\b|blend|mix|cut|peel|grat|oven|stove|refrigerat|freez|kettle|toast|microwave|bowl|cup|spoon|fork|plate|jar|grill|fry|boil|steam|whisk|sieve|strain|wash|container|vessel|tool" },
  p046: { kind: "wikidata", where: "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q1075 .", min: 3, limit: 3000, check: { Q1075: "^colou?r$" } },
  p049: { kind: "wikidata", generics: true, where: "?item wdt:P171+ wd:Q132825 ; wdt:P105 ?rank . VALUES ?rank { wd:Q7432 wd:Q34740 }", min: 3, limit: 3000, check: { Q132825: "conifer", Q7432: "species", Q34740: "genus" } },
  p051: { kind: "wikidata", where: "?item wdt:P31/wdt:P279* wd:Q40080 .", min: 2, limit: 8000, desc: true, strip: ["beach", "plage", "playa", "praia", "spiaggia", "strand", "plaj", "pantai"], check: { Q40080: "beach" } },
  p054: { kind: "wikidata", where: "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q2239243 . MINUS { ?item wdt:P31 wd:Q5 }", min: 5, limit: 4000, desc: true, check: { Q2239243: "mythical creature|legendary creature", Q5: "human" } },
  p063: { kind: "wikidata", where: "hint:Query hint:optimizer \"None\" . VALUES ?c { wd:Q214070 wd:Q408891 } ?sub wdt:P279* ?c . ?item wdt:P31|wdt:P279 ?sub .", min: 2, limit: 3000, check: { Q214070: "physical law", Q408891: "scientific law" } , includeDesc: "physic|law|equation|principle|effect|theorem|formula|constant|relation|rule|force|energy|motion|thermodynamic|electr|magnet|quantum|gravit|optic|wave|fluid|gas|heat|radiation|light" },
};

// Lists fetched only to feed a broader prompt above
export const components = {
  p026: { kind: "wikidata", where: "?item wdt:P31 wd:Q39367 .", min: 1, limit: 3000, check: { Q39367: "dog breed" } },
};
