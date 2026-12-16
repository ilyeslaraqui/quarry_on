// Generated prompts. Each "family" is one Wikidata pattern reused with different parameters,
// e.g. "Name a city in {country}" × 35 countries. tools/build-answers.mjs builds an answer file
// for every prompt here. A prompt is dropped automatically if one of its Wikidata ids doesn't
// match its expected name (see `check`) or if it ends up with fewer than MIN_ANSWERS answers.
//
// Prompt ids must never change once played (old digs refer to them). They're built from the
// family code + the parameter (a Wikidata id or a word), so editing a question's wording is safe.
//
// `check` values are case-insensitive regular expressions matched against the id's English label.

// ---------------------------------------------------------------- parameters
// [Wikidata id, name used in the question, adjective, label check]
const C = {
  fr: ["Q142", "France", "French", "france"],
  de: ["Q183", "Germany", "German", "germany"],
  it: ["Q38", "Italy", "Italian", "italy"],
  es: ["Q29", "Spain", "Spanish", "spain"],
  uk: ["Q145", "the United Kingdom", "British", "united kingdom"],
  us: ["Q30", "the United States", "American", "united states"],
  jp: ["Q17", "Japan", "Japanese", "japan"],
  cn: ["Q148", "China", "Chinese", "china"],
  in: ["Q668", "India", "Indian", "india"],
  br: ["Q155", "Brazil", "Brazilian", "brazil"],
  ma: ["Q1028", "Morocco", "Moroccan", "morocco"],
  eg: ["Q79", "Egypt", "Egyptian", "egypt"],
  ca: ["Q16", "Canada", "Canadian", "canada"],
  au: ["Q408", "Australia", "Australian", "australia"],
  ru: ["Q159", "Russia", "Russian", "russia"],
  mx: ["Q96", "Mexico", "Mexican", "mexico"],
  ar: ["Q414", "Argentina", "Argentine", "argentina"],
  nl: ["Q55", "the Netherlands", "Dutch", "netherlands"],
  be: ["Q31", "Belgium", "Belgian", "belgium"],
  ch: ["Q39", "Switzerland", "Swiss", "switzerland"],
  pt: ["Q45", "Portugal", "Portuguese", "portugal"],
  gr: ["Q41", "Greece", "Greek", "greece"],
  tr: ["Q43", "Turkey", "Turkish", "turkey|t.rkiye"],
  se: ["Q34", "Sweden", "Swedish", "sweden"],
  no: ["Q20", "Norway", "Norwegian", "norway"],
  kr: ["Q884", "South Korea", "South Korean", "korea"],
  za: ["Q258", "South Africa", "South African", "south africa"],
  ng: ["Q1033", "Nigeria", "Nigerian", "nigeria"],
  ir: ["Q794", "Iran", "Iranian", "iran"],
  pl: ["Q36", "Poland", "Polish", "poland"],
  at: ["Q40", "Austria", "Austrian", "austria"],
  ie: ["Q27", "Ireland", "Irish", "ireland"],
  dz: ["Q262", "Algeria", "Algerian", "algeria"],
  tn: ["Q948", "Tunisia", "Tunisian", "tunisia"],
  co: ["Q739", "Colombia", "Colombian", "colombia"],
  cl: ["Q298", "Chile", "Chilean", "chile"],
  th: ["Q869", "Thailand", "Thai", "thailand"],
  vn: ["Q881", "Vietnam", "Vietnamese", "vietnam|viet nam"],
  id: ["Q252", "Indonesia", "Indonesian", "indonesia"],
  nz: ["Q664", "New Zealand", "New Zealand", "new zealand"],
  ph: ["Q928", "the Philippines", "Filipino", "philippines"],
  lb: ["Q822", "Lebanon", "Lebanese", "lebanon"],
  hr: ["Q224", "Croatia", "Croatian", "croatia"],
  sn: ["Q1041", "Senegal", "Senegalese", "senegal"],
  cm: ["Q1009", "Cameroon", "Cameroonian", "cameroon"],
  uy: ["Q77", "Uruguay", "Uruguayan", "uruguay"],
  dk: ["Q35", "Denmark", "Danish", "denmark"],
  pe: ["Q419", "Peru", "Peruvian", "peru"],
  sa: ["Q851", "Saudi Arabia", "Saudi", "saudi arabia"],
};
const pick = (codes) => codes.split(" ").map((c) => [c, ...C[c]]);
const the = (name) => name.replace(/^the /, "the "); // keep "the" inside sentences

// ---------------------------------------------------------------- families
const out = [];
// lists that only feed broader prompts ("union" sources); fetched and built, never asked on their own
export const components = {};
function add(id, q, src) {
  if (id.length > 16) throw new Error("prompt id too long: " + id);
  if (out.some((p) => p.id === id)) throw new Error("duplicate prompt id: " + id);
  out.push({ id, q, src: Object.assign({ kind: "wikidata" }, src) });
}
const placeCheck = (qid, re) => ({ [qid]: re });

// Places, by country (only cities: rivers, mountains, islands, castles and universities of a
// single country were too niche to be fun)
for (const [c, qid, name, , re] of pick("fr de it es uk jp in br ma eg ca au mx cn"))
  // Any city, town or village. Most countries: the general classes plus each country's own (commune of
  // France, comune of Italy…), looked up class by class (fast). North African countries tag their towns
  // less consistently, so there any human settlement counts.
  add(`city-${c}`, `Name a city or town in ${the(name)}`, "ma eg dz tn".includes(c)
    ? { where: `hint:Query hint:optimizer "None" . ?item wdt:P17 wd:${qid} . ?item wdt:P31/wdt:P279* wd:Q486972 .`, fallback: `?item wdt:P31 wd:Q515 ; wdt:P17 wd:${qid} .`, min: 5, limit: 8000, desc: true, check: { Q486972: "human settlement", ...placeCheck(qid, re) } }
    : { where: `hint:Query hint:optimizer "None" . VALUES ?c { wd:Q515 wd:Q1867820 wd:Q3957 wd:Q1549591 wd:Q1637706 wd:Q200250 wd:Q5119 wd:Q484170 wd:Q747074 wd:Q2074737 wd:Q262166 wd:Q42744322 wd:Q2039348 wd:Q493522 wd:Q70208 wd:Q1093829 wd:Q15127012 wd:Q3184121 wd:Q494721 wd:Q1059478 wd:Q13217644 wd:Q748149 wd:Q1500350 wd:Q7930989 wd:Q1906268 } ?item wdt:P31 ?c . ?item wdt:P17 wd:${qid} .`, fallback: `?item wdt:P31 wd:Q515 ; wdt:P17 wd:${qid} .`, min: 10, limit: 8000, desc: true, check: { Q515: "^city$", ...placeCheck(qid, re) } });

// Regions and cities that also count as the cuisine's own ("Provençal fish stew" is French)
const DISH_OWN = {
  fr: "provence|proven.al|brittany|breton|alsac|normand|paris|lyon|savoy|basque|burgund|gascon|corsica|occitan|lorraine|auvergne",
  it: "sicil|neapolitan|naples|roman|rome|tuscan|venetian|venice|milan|lombard|piedmont|ligurian|genoa|emilia|bologn|sardinia|apulia|calabria",
  es: "catalan|basque|andalusian|valencian|galician|madrid|canary|asturian",
  jp: "okinawa|osaka|tokyo|kyoto|hokkaido", in: "punjabi|bengali|gujarati|kerala|tamil|hyderabad|mughlai|goan|rajasthan|kashmiri|south asian",
  mx: "oaxaca|yucat|puebla|jalisco|mesoamerican|aztec", ma: "maghreb|berber|amazigh|north african|fez|fes|marrakech",
  cn: "cantonese|sichuan|szechuan|hunan|shanghai|beijing|peking|hong kong|taiwan|fujian|hakka|teochew|dim sum",
  tr: "ottoman|anatolia|istanbul", gr: "cretan|crete|cypriot|cyprus|byzantine", th: "isan|isaan|lanna|bangkok", lb: "levant|middle eastern|arab",
};
// Food, by country
for (const [c, qid, , adj, re] of pick("fr it es jp in mx ma cn tr gr th lb"))
  add(`dish-${c}`, `Name a dish from ${adj} cuisine`, { where: `?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q746549 ; wdt:P495 wd:${qid} .`, fallback: `?item wdt:P31 wd:Q746549 ; wdt:P495 wd:${qid} .`, min: 1, limit: 2000, desc: true, origin: { adj, re: `${adj}|${re}|${DISH_OWN[c] || ""}` }, check: { Q746549: "dish", ...placeCheck(qid, re) } });

// People, by country
const people = [
  ["fb", "footballer", "Q937857", "football player", 6, "fr de it es uk br ar ma pt nl"],
  ["wr", "writer", "Q36180", "writer", 8, "fr de it es uk us ru jp"],
  ["pa", "painter", "Q1028181", "painter", 6, "fr de it es nl uk us"],
  ["si", "singer", "Q177220", "singer", 6, "fr us uk it es kr br ma"],
  ["ac", "actor or actress", "Q33999", "actor", 8, "fr us uk it in jp kr es"],
];
// What the person is known for comes first in their one-line description: Albert Camus played in goal
// as a young man, but he is a "philosopher, author, and journalist", so he's not a French footballer;
// Brigitte Bardot sang, but she is an "actress and singer" (see firstRole in build-answers.mjs)
// Shakespeare and Dante are listed as playwright and poet, not "writer": all of these count
const WRITER_OCC = "Q36180 Q49757 Q6625963 Q214917 Q482980";
// Tolstoy was a citizen of the Russian Empire and Shakespeare of the Kingdom of England: older writers
// and painters count under the country's earlier states
const OLD_STATES = { fr: "Q70972 Q58296 Q71084 Q71092 Q70802 Q584683 Q207162", de: "Q12548 Q43287 Q27306 Q41304 Q7318 Q713750 Q16957 Q154195 Q153015 Q150981",
  it: "Q172579 Q148540 Q170174 Q4948 Q173065 Q13002 Q153233 Q165154 Q154849 Q2277", es: "Q179293 Q80702 Q204920 Q199688", uk: "Q179876 Q161885 Q174193 Q230791",
  ru: "Q34266 Q186096 Q15180 Q2184", jp: "Q188712 Q193066", nl: "Q170072 Q29999" };
// Oscar Wilde died in Paris but is an "Irish poet": a description naming another nationality, and not
// this one, drops the person from the list
const PEOPLE_OWN = { uk: "english|scottish|welsh|northern irish|britain|england|scotland|wales", us: "america", kr: "korean", nl: "holland",
  ma: "morocc|amazigh|berber", fr: "breton|corsican|alsatian|basque", es: "catalan|basque|galician|andalusian", de: "bavarian|prussian", it: "sicilian|neapolitan|venetian|sardinian", ar: "argentin", ru: "soviet", in: "bengali|tamil|punjabi|telugu|marathi|malayalam|kannada|gujarati|south asian" };
// Dutch citizenship is usually recorded as the Kingdom of the Netherlands (Q29999)
for (const [code, noun, occ, occRe, min, codes] of people)
  for (const [c, qid, , adj, re] of pick(codes))
    add(`${code}-${c}`, `Name ${/^[AEIOU]/.test(adj) ? "an" : "a"} ${adj} ${noun}`, { where: code === "wr" || (OLD_STATES[c] && code === "pa") ? `VALUES ?nat { wd:${qid} ${(OLD_STATES[c] || "").split(" ").filter(Boolean).map((q) => "wd:" + q).join(" ")} } VALUES ?occ { ${(code === "wr" ? WRITER_OCC : occ).split(" ").map((q) => "wd:" + q).join(" ")} } ?item wdt:P106 ?occ ; wdt:P27 ?nat .` : c === "nl" ? `VALUES ?nat { wd:Q55 wd:Q29999 } ?item wdt:P106 wd:${occ} ; wdt:P27 ?nat .` : `?item wdt:P106 wd:${occ} ; wdt:P27 wd:${qid} .`, min, limit: 3000, desc: true, knownAs: code, origin: { adj, re: `${adj}|${re}|${PEOPLE_OWN[c] || ""}` }, check: { [occ]: occRe, ...placeCheck(qid, re) } });

// Football clubs, by country
for (const [c, qid, name, , re] of pick("uk fr de it es pt nl br ar ma"))
  add(`club-${c}`, `Name a football club from ${the(name)}`, { excludeLabel: "national|\\bU-?\\d\\d\\b|under-\\d\\d", excludeDesc: "national (association )?football team", where: `?item wdt:P31/wdt:P279* wd:Q476028 ; wdt:P17 wd:${qid} .`, fallback: `?item wdt:P31 wd:Q476028 ; wdt:P17 wd:${qid} .`, min: 3, limit: 3000, desc: true, check: { Q476028: "football club", ...placeCheck(qid, re) } });

// ---------------------------------------------------------------- works by a creator
const songs = [["Q1299", "The Beatles", "beatles"], ["Q15862", "Queen", "queen"], ["Q2831", "Michael Jackson", "michael jackson"], ["Q1744", "Madonna", "madonna"], ["Q26876", "Taylor Swift", "taylor swift"], ["Q36153", "Beyoncé", "beyonc"], ["Q33240", "Drake", "drake"], ["Q36844", "Rihanna", "rihanna"], ["Q47447", "Ed Sheeran", "ed sheeran"], ["Q23215", "Adele", "adele"], ["Q5608", "Eminem", "eminem"], ["Q303", "Elvis Presley", "elvis"], ["Q392", "Bob Dylan", "bob dylan"], ["Q5383", "David Bowie", "bowie"], ["Q11036", "The Rolling Stones", "rolling stones"], ["Q45188", "Coldplay", "coldplay"], ["Q15935", "Kanye West", "kanye|\\bye\\b"], ["Q19848", "Lady Gaga", "lady gaga"], ["Q185828", "Daft Punk", "daft punk"], ["Q1450", "Bruno Mars", "bruno mars"], ["Q2808", "Elton John", "elton john"], ["Q1203", "John Lennon", "lennon"], ["Q34424", "Shakira", "shakira"], ["Q11649", "Nirvana", "nirvana"], ["Q18233", "ABBA", "abba"]];
for (const [qid, name, re] of songs.slice(0, 20))
  add(`song-${qid}`, `Name a song by ${name}`, { where: `?item wdt:P175 wd:${qid} . VALUES ?t { wd:Q7366 wd:Q134556 wd:Q105543609 } ?item wdt:P31 ?t .`, min: 1, limit: 2000, check: { [qid]: re } });

const films = [["Q8877", "Steven Spielberg", "spielberg"], ["Q25191", "Christopher Nolan", "nolan"], ["Q2001", "Stanley Kubrick", "kubrick"], ["Q7374", "Alfred Hitchcock", "hitchcock"], ["Q3772", "Quentin Tarantino", "tarantino"], ["Q41148", "Martin Scorsese", "scorsese"], ["Q55400", "Hayao Miyazaki", "miyazaki"], ["Q56005", "Ridley Scott", "ridley scott"], ["Q42574", "James Cameron", "james cameron"], ["Q56094", "Francis Ford Coppola", "coppola"], ["Q8006", "Akira Kurosawa", "kurosawa"], ["Q223687", "Wes Anderson", "wes anderson"], ["Q56008", "Tim Burton", "tim burton"], ["Q184903", "David Fincher", "fincher"], ["Q4465", "Peter Jackson", "peter jackson"], ["Q53001", "Jean-Luc Godard", "godard"], ["Q484779", "Luc Besson", "besson"], ["Q43203", "Clint Eastwood", "eastwood"], ["Q548823", "Denis Villeneuve", "villeneuve"], ["Q55171", "Pedro Almodóvar", "almod"]];
for (const [qid, name, re] of films.slice(0, 20))
  add(`film-${qid}`, `Name a film directed by ${name}`, { where: `?item wdt:P57 wd:${qid} .`, min: 1, limit: 500, check: { [qid]: re } });

const books = [["Q5686", "Charles Dickens", "dickens"], ["Q36322", "Jane Austen", "austen"], ["Q35064", "Agatha Christie", "christie"], ["Q39829", "Stephen King", "stephen king"], ["Q892", "J. R. R. Tolkien", "tolkien"], ["Q535", "Victor Hugo", "hugo"], ["Q33977", "Jules Verne", "verne"], ["Q38337", "Alexandre Dumas", "dumas"], ["Q7243", "Leo Tolstoy", "tolstoy"], ["Q991", "Fyodor Dostoevsky", "dosto"], ["Q3335", "George Orwell", "orwell"], ["Q23434", "Ernest Hemingway", "hemingway"], ["Q7245", "Mark Twain", "twain"], ["Q25161", "Roald Dahl", "dahl"], ["Q46248", "Terry Pratchett", "pratchett"], ["Q504", "Émile Zola", "zola"], ["Q9711", "Honoré de Balzac", "balzac"], ["Q34670", "Albert Camus", "camus"], ["Q905", "Franz Kafka", "kafka"], ["Q5878", "Gabriel García Márquez", "garc"]];
for (const [qid, name, re] of books.slice(0, 15))
  add(`book-${qid}`, `Name a book or story by ${name}`, { excludeLabel: "bibliography|works of|letters of|collected|chapter|rozdzia|kapitel|chapitre|capítulo|/|^[IVXLC]+\\.?$|^\\d+\\.?$|^part [ivx\\d]+|^book [ivx\\d]+", excludeDesc: "chapter|section of|wikisource|version|edition|translation|letter", where: `?item wdt:P50 wd:${qid} .`, min: 1, limit: 800, check: { [qid]: re } });

const paintings = [["Q5582", "Vincent van Gogh", "van gogh"], ["Q5593", "Pablo Picasso", "picasso"], ["Q296", "Claude Monet", "monet"], ["Q762", "Leonardo da Vinci", "leonardo"], ["Q5598", "Rembrandt", "rembrandt"], ["Q5577", "Salvador Dalí", "dal"], ["Q41264", "Johannes Vermeer", "vermeer"], ["Q42207", "Caravaggio", "caravaggio"], ["Q159758", "J. M. W. Turner", "turner"], ["Q34661", "Gustav Klimt", "klimt"], ["Q39931", "Pierre-Auguste Renoir", "renoir"], ["Q5432", "Francisco Goya", "goya"], ["Q7836", "René Magritte", "magritte"], ["Q5589", "Henri Matisse", "matisse"], ["Q5669", "Sandro Botticelli", "botticelli"]];
for (const [qid, name, re] of paintings.slice(0, 10))
  add(`paint-${qid}`, `Name a painting by ${name}`, { where: `?item wdt:P170 wd:${qid} ; wdt:P31 wd:Q3305213 .`, min: 1, limit: 1500, check: { [qid]: re, Q3305213: "painting" } });

const composers = [["Q254", "Mozart", "mozart"], ["Q255", "Beethoven", "beethoven"], ["Q1339", "J. S. Bach", "bach"], ["Q1268", "Chopin", "chopin"], ["Q7315", "Tchaikovsky", "tchaikovsky"], ["Q1340", "Vivaldi", "vivaldi"], ["Q7317", "Verdi", "verdi"], ["Q1511", "Wagner", "wagner"], ["Q7302", "Handel", "handel"], ["Q7311", "Puccini", "puccini"]];
for (const [qid, name, re] of composers.slice(0, 8))
  add(`comp-${qid}`, `Name a piece by ${name}`, { excludeDesc: "film|movie|television|series|video game|documentary|episode|album|ballet company", where: `?item wdt:P86 wd:${qid} .`, min: 1, limit: 2000, check: { [qid]: re } });

const makers = [["Q27586", "Ferrari", "ferrari"], ["Q40993", "Porsche", "porsche"], ["Q26678", "BMW", "bmw"], ["Q53268", "Toyota", "toyota"], ["Q246", "Volkswagen", "volkswagen"], ["Q44294", "Ford", "ford"], ["Q36008", "Mercedes-Benz", "mercedes"], ["Q35886", "Lamborghini", "lamborghini"], ["Q6686", "Renault", "renault"], ["Q6742", "Peugeot", "peugeot"]];
for (const [qid, name, re] of makers.slice(0, 8))
  add(`car-${qid}`, `Name a car model made by ${name}`, { excludeLabel: "engine|transmission|gearbox|platform", excludeDesc: "engine|transmission|gearbox|platform|chassis", where: `VALUES ?cls { wd:Q3231690 wd:Q59773381 } ?item wdt:P176 wd:${qid} ; wdt:P31/wdt:P279* ?cls .`, fallback: `?item wdt:P176 wd:${qid} ; wdt:P31 wd:Q3231690 .`, min: 1, limit: 1500, check: { [qid]: re, Q3231690: "automobile model|car model" } });

const clubs = [["Q8682", "Real Madrid", "real madrid"], ["Q7156", "FC Barcelona", "barcelona"], ["Q18656", "Manchester United", "manchester united"], ["Q1130849", "Liverpool", "liverpool"], ["Q9617", "Arsenal", "arsenal"], ["Q9616", "Chelsea", "chelsea"], ["Q1422", "Juventus", "juventus"], ["Q1543", "AC Milan", "milan"], ["Q631", "Inter Milan", "inter"], ["Q15789", "Bayern Munich", "bayern"], ["Q483020", "Paris Saint-Germain", "paris saint"], ["Q81888", "Ajax", "ajax"], ["Q50602", "Manchester City", "manchester city"], ["Q18741", "Tottenham Hotspur", "tottenham"], ["Q41420", "Borussia Dortmund", "dortmund"], ["Q8701", "Atlético Madrid", "atl.tico"], ["Q132885", "Olympique de Marseille", "marseille"], ["Q131499", "Benfica", "benfica"], ["Q128446", "FC Porto", "porto"], ["Q19593", "Celtic", "celtic"]];
for (const [qid, name, re] of clubs.slice(0, 15))
  add(`team-${qid}`, `Name a footballer who has played for ${name}`, { where: `?item wdt:P54 wd:${qid} ; wdt:P106 wd:Q937857 .`, min: 3, limit: 4000, desc: true, check: { [qid]: re, Q937857: "football player" } });

const worlds = [["Q886", "The Simpsons", "simpsons", "P1441"], ["Q23572", "Game of Thrones", "game of thrones", "P1441"], ["Q79784", "Friends", "friends", "P1441"], ["Q81738", "Middle-earth (Tolkien)", "tolkien|middle.earth", "P1080"], ["Q931597", "the Marvel universe", "marvel", "P1080"], ["Q1152150", "the DC universe", "dc universe", "P1080"], ["Q8337", "Harry Potter", "harry potter", "P1441"], ["Q5410773", "the Harry Potter world", "harry potter|wizarding", "P1080"], ["Q4803535", "the Mario games", "mario", "P1080"], ["Q12393", "The Legend of Zelda", "zelda", "P1080"], ["Q28667972", "One Piece", "one piece", "P1441"], ["Q26971382", "Naruto", "naruto", "P1441"], ["Q2020", "Dragon Ball", "dragon ball", "P1441"], ["Q23831", "The Office (US)", "office", "P1441"], ["Q1079", "Breaking Bad", "breaking bad", "P1441"]];
for (const [qid, name, re, prop] of worlds.slice(0, 15))
  add(`char-${qid}`, `Name a character from ${name}`, { where: `?item (wdt:P1441|wdt:P1080|wdt:P8345) wd:${qid} ; wdt:P31/wdt:P279* wd:Q95074 .`, fallback: `?item (wdt:P1441|wdt:P1080|wdt:P8345) wd:${qid} .`, min: 1, limit: 3000, check: { [qid]: re, Q95074: "character" } });

// ---------------------------------------------------------------- single categories
const single = [
  ["volcano", "Name a volcano", "?item wdt:P31/wdt:P279* wd:Q8072 .", 2, { Q8072: "volcano" }, ["mount", "volcano", "volcan"]],
  ["desert", "Name a desert", "?item wdt:P31/wdt:P279* wd:Q8514 .", 2, { Q8514: "desert" }, ["desert"]],
  ["sea", "Name a sea or ocean", "VALUES ?c { wd:Q165 wd:Q9430 } ?item wdt:P31/wdt:P279* ?c .", 3, { Q165: "sea", Q9430: "ocean" }, ["sea", "ocean", "mer", "mar"]],
  ["lake", "Name a lake", "?item wdt:P31/wdt:P279* wd:Q23397 .", 6, { Q23397: "lake" }, ["lake", "lac", "lago", "loch"]],
  ["island", "Name an island", "?item wdt:P31/wdt:P279* wd:Q23442 .", 10, { Q23442: "island" }, ["island", "isle", "ile", "isla"]],
  ["waterfall", "Name a waterfall", "?item wdt:P31/wdt:P279* wd:Q34038 .", 2, { Q34038: "waterfall" }, ["falls", "waterfall", "chutes", "cascade"]],
  ["natpark", "Name a national park", "?item wdt:P31/wdt:P279* wd:Q46169 .", 5, { Q46169: "national park" }, ["national park", "parc national", "parque nacional"]],
  ["skyscraper", "Name a skyscraper", "?item wdt:P31/wdt:P279* wd:Q11303 .", 5, { Q11303: "skyscraper" }, ["tower"]],
  ["stadium", "Name a stadium", "?item wdt:P31/wdt:P279* wd:Q483110 .", 8, { Q483110: "stadium" }, ["stadium", "stade", "estadio", "stadio"]],
  ["museum", "Name a museum", "?item wdt:P31/wdt:P279* wd:Q33506 .", 10, { Q33506: "museum" }, ["museum", "musee", "museo"]],
  ["opera", "Name an opera", "{ ?item wdt:P31 wd:Q1344 } UNION { ?item wdt:P136 wd:Q1344 ; wdt:P31/wdt:P279? wd:Q105543609 }", 4, { Q1344: "opera" }, []],
  ["musical", "Name a stage musical", "?item wdt:P31/wdt:P279?/wdt:P279? wd:Q2743 .", 3, { Q2743: "musical" }, []],
  ["vgame", "Name a video game", "?item wdt:P31 wd:Q7889 .", 15, { Q7889: "video game" }, []],
  ["console", "Name a video game console", "hint:Query hint:optimizer \"None\" . ?sub wdt:P279* wd:Q8076 . ?item wdt:P31 ?sub .", 3, { Q8076: "video game console" }, []],
  ["nintendo", "Name a Nintendo game", "?item wdt:P31 wd:Q7889 ; wdt:P123 wd:Q8093 .", 2, { Q7889: "video game", Q8093: "nintendo" }, []],
  ["band", "Name a band", "?item wdt:P31/wdt:P279* wd:Q215380 .", 20, { Q215380: "musical group|band" }, []],
  ["rapper", "Name a rapper", "?item wdt:P106 wd:Q2252262 .", 12, { Q2252262: "rapper" }, []],
  ["language", "Name a language", "?item wdt:P31/wdt:P279* wd:Q34770 .", 15, { Q34770: "language" }, ["language", "langue"]],
  ["philos", "Name a philosopher", "?item wdt:P106 wd:Q4964182 .", 20, { Q4964182: "philosopher" }, []],
  ["explorer", "Name an explorer", "?item wdt:P106 wd:Q11900058 .", 10, { Q11900058: "explorer" }, []],
  ["astronaut", "Name an astronaut", "?item wdt:P106 wd:Q11631 .", 5, { Q11631: "astronaut" }, []],
  ["architect", "Name an architect", "?item wdt:P106 wd:Q42973 .", 12, { Q42973: "architect" }, []],
  ["chef", "Name a chef", "?item wdt:P106 wd:Q3499072 .", 4, { Q3499072: "chef" }, []],
  ["designer", "Name a fashion designer", "?item wdt:P106 wd:Q3501317 .", 6, { Q3501317: "fashion designer" }, []],
  ["chess", "Name a chess player", "?item wdt:P106 wd:Q10873124 .", 6, { Q10873124: "chess player" }, []],
  ["boxer", "Name a boxer", "?item wdt:P106 wd:Q11338576 .", 6, { Q11338576: "boxer" }, []],
  ["cyclist", "Name a cyclist", "?item wdt:P106 wd:Q2309784 .", 8, { Q2309784: "cyclist" }, []],
  ["bball", "Name a basketball player", "?item wdt:P106 wd:Q3665646 .", 8, { Q3665646: "basketball player" }, []],
  ["racer", "Name a Formula One driver", "?item wdt:P106 wd:Q10841764 .", 2, { Q10841764: "formula one driver" }, []],
  ["golfer", "Name a golfer", "?item wdt:P106 wd:Q11303721 .", 6, { Q11303721: "golfer" }, []],
  ["swimmer", "Name a swimmer", "?item wdt:P106 wd:Q10843402 .", 8, { Q10843402: "swimmer" }, []],
  ["athlete", "Name a track and field athlete", "?item wdt:P106 wd:Q11513337 .", 10, { Q11513337: "athletics|track" }, []],
  ["cricketer", "Name a cricketer", "?item wdt:P106 wd:Q12299841 .", 5, { Q12299841: "cricketer" }, []],
  ["rugby", "Name a rugby player", "?item wdt:P106 wd:Q14089670 .", 4, { Q14089670: "rugby" }, []],
  ["ballondor", "Name a Ballon d'Or winner", "?item wdt:P166 wd:Q166177 .", 2, { Q166177: "ballon d" }, []],
  ["nob-phys", "Name a Nobel Prize in Physics winner", "?item wdt:P166 wd:Q38104 .", 2, { Q38104: "nobel prize in physics" }, []],
  ["nob-lit", "Name a Nobel Prize in Literature winner", "?item wdt:P166 wd:Q37922 .", 2, { Q37922: "nobel prize in literature" }, []],
  ["nob-peace", "Name a Nobel Peace Prize winner", "?item wdt:P166 wd:Q35637 .", 2, { Q35637: "nobel peace prize" }, []],
  ["nob-chem", "Name a Nobel Prize in Chemistry winner", "?item wdt:P166 wd:Q44585 .", 2, { Q44585: "nobel prize in chemistry" }, []],
  ["nob-med", "Name a Nobel Prize in Medicine winner", "?item wdt:P166 wd:Q80061 .", 2, { Q80061: "physiology or medicine" }, []],
  ["nob-econ", "Name a Nobel Prize in Economics winner", "?item wdt:P166 wd:Q47170 .", 2, { Q47170: "economic" }, []],
  ["oscar-film", "Name a Best Picture Oscar winner", "?item wdt:P166 wd:Q102427 ; wdt:P31/wdt:P279? wd:Q11424 .", 2, { Q102427: "best picture" }, []],
  ["oscar-actor", "Name a Best Actor Oscar winner", "?item wdt:P166 wd:Q103916 ; wdt:P31 wd:Q5 .", 2, { Q103916: "best actor" }, []],
  ["constell", "Name a constellation", "?item wdt:P31 wd:Q8928 .", 2, { Q8928: "constellation" }, []],
  ["dance", "Name a dance", "?item (wdt:P31|wdt:P279)/wdt:P279?/wdt:P279? wd:Q11639 .", 4, { Q11639: "dance" }, []],
  ["martial", "Name a martial art", "?item (wdt:P31|wdt:P279)/wdt:P279?/wdt:P279? wd:Q11417 .", 2, { Q11417: "martial art" }, []],
  ["spice", "Name a spice", "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q42527 .", 2, { Q42527: "spice" }, []],
  ["sauce", "Name a sauce", "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q178359 .", 2, { Q178359: "sauce" }, ["sauce"]],
  ["soup", "Name a soup", "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q41415 .", 2, { Q41415: "soup" }, ["soup"]],
  ["salad", "Name a salad", "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q9266 .", 2, { Q9266: "salad" }, ["salad"]],
  ["sausage", "Name a type of sausage", "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q131419 .", 2, { Q131419: "sausage" }, ["sausage"]],
  ["cake", "Name a cake", "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q13276 .", 2, { Q13276: "cake" }, ["cake"]],
  ["tea", "Name a type of tea", "?item (wdt:P31|wdt:P279)/wdt:P279* wd:Q6097 .", 2, { Q6097: "^tea$" }, ["tea"]],
  ["grape", "Name a grape variety", "?item (wdt:P31|wdt:P279)/wdt:P279?/wdt:P279? wd:Q10978 .", 2, { Q10978: "grape" }, []],
  ["catbreed", "Name a cat breed", "?item wdt:P31 wd:Q43577 .", 2, { Q43577: "cat breed" }, []],
  ["horse", "Name a horse breed", "?item wdt:P31 wd:Q1160573 .", 2, { Q1160573: "horse breed" }, []],
  ["airline", "Name an airline", "?item wdt:P31/wdt:P279* wd:Q46970 .", 6, { Q46970: "airline" }, []],
  ["airport", "Name an airport", "?item wdt:P31/wdt:P279* wd:Q1248784 .", 10, { Q1248784: "airport" }, ["airport", "aeroport"]],
  ["sitcom", "Name a sitcom", "?item wdt:P31/wdt:P279* wd:Q5398426 ; wdt:P136 wd:Q170238 .", 3, { Q5398426: "television series", Q170238: "sitcom" }, []],
  ["anime", "Name an anime series", "?item wdt:P31/wdt:P279* wd:Q63952888 .", 4, { Q63952888: "anime" }, []],
  ["dino", "Name a dinosaur", "hint:Query hint:optimizer \"None\" . ?item wdt:P171+ wd:Q430 ; wdt:P105 wd:Q34740 .", 2, { Q430: "dinosaur", Q34740: "genus" }, []],
  ["shark", "Name a kind of shark", "?item wdt:P171+ wd:Q7372 ; wdt:P105 wd:Q7432 .", 2, { Q7372: "shark", Q7432: "species" }, []],
  ["snake", "Name a kind of snake", "?item wdt:P171+ wd:Q25537662 ; wdt:P105 wd:Q7432 .", 3, { Q25537662: "snake|serpentes", Q7432: "species" }, []],
  ["catfam", "Name a wild cat species", "?item wdt:P171+ wd:Q25265 ; wdt:P105 wd:Q7432 .", 2, { Q25265: "felidae", Q7432: "species" }, []],
  ["monkey", "Name a primate", "?item wdt:P171+ wd:Q7380 ; wdt:P105 wd:Q7432 .", 5, { Q7380: "primate", Q7432: "species" }, []],
  ["fish", "Name a fish", "hint:Query hint:optimizer \"None\" . VALUES ?grp { wd:Q127282 wd:Q25371 } ?item wdt:P171+ ?grp ; wdt:P105 wd:Q7432 .", 12, { Q127282: "actinopterygii|ray-finned", Q25371: "chondrichthyes|cartilaginous", Q7432: "species" }, []],
  ["capital", "Name a capital city", "?item wdt:P31/wdt:P279* wd:Q5119 .", 10, { Q5119: "capital" }, []],
  ["empire", "Name an empire", "?item wdt:P31/wdt:P279?/wdt:P279? wd:Q48349 .", 8, { Q48349: "empire" }, ["empire"]],
  ["battle", "Name a famous battle", "?item wdt:P31/wdt:P279* wd:Q178561 .", 12, { Q178561: "battle" }, ["battle", "bataille"]],
  ["unesco", "Name a UNESCO World Heritage Site", "?item wdt:P1435 wd:Q9259 .", 12, { Q9259: "world heritage" }, []],
];
// extra filters for classes that also hold things that don't fit the question
const FILTERS = {
  shark: { generics: true }, snake: { generics: true }, catfam: { generics: true }, fish: { generics: true },
  dino: { excludeDesc: "bird|pigeon|dove|avian|aves" }, monkey: { generics: true, excludeLabel: "^h\\. |^homo |\\bman$|^human$", excludeDesc: "human|hominin|hominid|homo " }, island: { excludeDesc: "country|sovereign state|archipelago" },
  language: { excludeLabel: ":", excludeDesc: "programming|markup|computer|query|style sheet" },
  script: { excludeLabel: "radical|ideograph|^u\\+", excludeDesc: "character|font|typeface|glyph|radical|unicode" },
  sea: { excludeDesc: "former|prehistoric|ancient sea|paleo" }, glacier: { excludeDesc: "mountain|peak|summit" },
};
// Lists that are only parts of broader prompts below (a cat breed on its own was too narrow)
const PARTS_ONLY = new Set(["catbreed", "horse", "snake", "shark", "catfam", "monkey", "fish", "dino"]);
for (const [code, q, where, min, check, strip] of single) {
  const src = { kind: "wikidata", where, min, limit: 10000, desc: true, strip, check, ...(FILTERS[code] || {}) };
  if (PARTS_ONLY.has(code)) components[`w-${code}`] = src; else add(`w-${code}`, q, src);
}


// ---------------------------------------------------------------- animal and plant groups (Wikidata taxonomy)
// [code, question, taxon ids, label check, min sitelinks, ranks]
const SP = "wd:Q7432", GE = "wd:Q34740";
const taxa = [
  ["owl", "Name an owl species", ["Q25222"], "strigiformes|owl", 2, [SP]],
  ["raptor", "Name a bird of prey (eagle, hawk, kite, vulture, falcon…)", ["Q21736", "Q25370"], "accipitriformes|falconiformes", 3, [SP]],
  ["parrot", "Name a parrot species (macaw, cockatoo, parakeet…)", ["Q31431"], "psittaciformes|parrot", 3, [SP]],
  ["duck", "Name a duck, goose or swan species", ["Q21651"], "anseriformes", 3, [SP]],
  ["penguin", "Name a penguin species", ["Q9147"], "spheniscidae|penguin", 1, [SP]],
  ["gamebird", "Name a pheasant, grouse, partridge or other gamebird", ["Q21659"], "galliformes", 3, [SP]],
  ["rodent", "Name a rodent species", ["Q10850"], "rodent", 4, [SP]],
  ["bat", "Name a bat species", ["Q28425"], "bat|chiroptera", 3, [SP]],
  ["marsup", "Name a marsupial (kangaroo, koala, possum…)", ["Q25336"], "marsupial", 3, [SP]],
  ["canid", "Name a wolf, fox, jackal or other wild dog", ["Q25324"], "canidae", 1, [SP]],
  ["deer", "Name a deer species", ["Q23390"], "cervidae|deer", 2, [SP]],
  ["mustelid", "Name a weasel, otter, badger or other mustelid", ["Q25437"], "mustelidae", 2, [SP]],
  ["bovid", "Name an antelope, gazelle, wild goat or other bovid", ["Q25497"], "bovidae", 3, [SP]],
  ["butterfly", "Name a butterfly species", ["Q756153"], "papilionoidea|butterfl", 4, [SP]],
  ["dragonfly", "Name a dragonfly or damselfly species", ["Q25375"], "odonata", 3, [SP]],
  ["ant", "Name an ant species", ["Q7386"], "^ant$|formicidae", 3, [SP]],
  ["bee", "Name a bee species", ["Q756082"], "apidae|bee", 3, [SP]],
  ["spider", "Name a spider species", ["Q1357"], "spider|araneae", 3, [SP]],
  ["frog", "Name a frog or toad species", ["Q53636"], "anura|frog", 3, [SP]],
  ["newt", "Name a salamander or newt species", ["Q53663"], "caudata|salamander", 2, [SP]],
  ["turtle", "Name a turtle or tortoise species", ["Q223044"], "turtle|testudines", 3, [SP]],
  ["croc", "Name a crocodile, alligator or caiman species", ["Q25363"], "crocodilia", 1, [SP]],
  ["cephalo", "Name an octopus, squid or other cephalopod", ["Q128257"], "cephalopod", 3, [SP]],
  ["crust", "Name a crab, lobster, shrimp or other crustacean", ["Q25364"], "crustacea", 4, [SP]],
  ["cactus", "Name a cactus", ["Q14560"], "cactaceae|cactus", 3, [SP, GE]],
  ["palm", "Name a palm tree", ["Q14080"], "arecaceae|palm", 3, [SP, GE]],
  ["orchid", "Name an orchid", ["Q25308"], "orchidaceae|orchid", 4, [SP, GE]],
  ["oak", "Name an oak species", ["Q12004"], "quercus|oak", 2, [SP]],
  ["mushroom", "Name a mushroom species", ["Q27720"], "agaricomycetes", 4, [SP]],
  ["ptero", "Name a pterosaur", ["Q179204"], "pterosaur", 2, [GE]],
];
for (const [code, q, ids, re, min, ranks] of taxa)
  components[`tx-${code}`] = ({ kind: "wikidata",
    where: `hint:Query hint:optimizer "None" . VALUES ?grp { ${ids.map((i) => "wd:" + i).join(" ")} } VALUES ?rank { ${ranks.join(" ")} } ?item wdt:P171+ ?grp ; wdt:P105 ?rank .`,
    min, limit: 8000, desc: true, check: Object.fromEntries(ids.map((i) => [i, re])),
  });
// Broader prompts made of several groups: easier, and the everyday words ("owl", "crab") count too
const U = (id, q, of, extra) => add(id, q, Object.assign({ kind: "union", of, desc: true, generics: true }, extra || {}));
U("tx-raptor", "Name a bird of prey or an owl", ["tx-raptor", "tx-owl"]);
U("tx-parrot", "Name a parrot, duck, goose, swan or penguin", ["tx-parrot", "tx-duck", "tx-penguin", "tx-gamebird"]);
U("tx-rodent", "Name a rodent, bat or marsupial", ["tx-rodent", "tx-bat", "tx-marsup"]);
U("tx-canid", "Name a wild cat, wild dog, weasel, otter or badger", ["w-catfam", "tx-canid", "tx-mustelid"]);
U("tx-deer", "Name a deer, antelope, wild goat or other hoofed animal", ["tx-deer", "tx-bovid"]);
U("tx-butterfly", "Name an insect (butterfly, bee, ant, dragonfly…)", ["tx-butterfly", "tx-bee", "tx-ant", "tx-dragonfly"]);
U("tx-frog", "Name a frog, toad, newt or salamander", ["tx-frog", "tx-newt"]);
U("tx-turtle", "Name a reptile (snake, turtle, crocodile…)", ["w-snake", "tx-turtle", "tx-croc"]);
U("tx-crust", "Name a sea creature (octopus, crab, shark, fish…)", ["tx-cephalo", "tx-crust", "w-shark", "w-fish"]);
U("tx-cactus", "Name a cactus, palm or orchid", ["tx-cactus", "tx-palm", "tx-orchid"]);
U("tx-spider", "Name a spider species", ["tx-spider"]);
U("tx-mushroom", "Name a mushroom", ["tx-mushroom"]);
U("w-dino", "Name a dinosaur or pterosaur", ["w-dino", "tx-ptero"]);
U("w-monkey", "Name a monkey, ape or other primate", ["w-monkey"]);

// ---------------------------------------------------------------- wildlife by region (GBIF)
// Every species seen in the wild there: research-grade iNaturalist records on GBIF (the global
// biodiversity database), matched to Wikidata for names in every language and familiarity (sitelinks).
const REGIONS = {
  weu: ["Western Europe", "FR BE NL LU DE CH AT LI MC"], brit: ["Britain and Ireland", "GB IE"], fr: ["France", "FR"],
  iber: ["Spain and Portugal", "ES PT"], ital: ["Italy", "IT"], scan: ["Scandinavia", "NO SE DK FI IS"],
  nafr: ["North Africa", "MA DZ TN LY EG"], ma: ["Morocco", "MA"], eafr: ["East Africa", "KE TZ UG RW ET"],
  safr: ["Southern Africa", "ZA NA BW ZW MZ"], mide: ["the Middle East", "SA AE OM YE JO IL LB SY IQ KW QA BH"],
  in: ["India", "IN"], jp: ["Japan", "JP"], au: ["Australia", "AU"], nz: ["New Zealand", "NZ"],
  na: ["North America (US and Canada)", "US CA"], br: ["Brazil", "BR"], mx: ["Mexico", "MX"],
};
// [code, noun, GBIF taxon key(s), minimum observations in the region, regions]
// (reptiles: GBIF files them under Squamata, Testudines and Crocodylia)
const WILD = [
  ["mam", "a mammal", 359, 2, "weu brit fr iber ital scan nafr ma eafr safr mide in jp au na br"],
  ["bird", "a bird", 212, 3, "weu brit fr iber scan nafr ma eafr safr mide in jp au nz na br"],
  ["rept", "a reptile", [11592253, 11418114, 11493978], 2, "weu iber nafr eafr safr in au na br mx"],
  ["amph", "a frog, toad, newt or other amphibian", 131, 2, "weu iber na br au"],
];
for (const [code, noun, taxonKey, minCount, regions] of WILD)
  for (const r of regions.split(" ")) {
    const [, countries] = REGIONS[r];
    components[`nat-${code}-${r}`] = { kind: "gbif", taxonKey, countries: countries.split(" "), minCount, min: 1, limit: 8000, desc: true, check: {} };
  }
// One prompt per region with all its wild animals (mammals, birds, reptiles, amphibians). The id keeps
// the old mammal prompt's id so past digs still find it.
for (const r of Object.keys(REGIONS)) {
  const of = ["mam", "bird", "rept", "amph"].map((c) => `nat-${c}-${r}`).filter((id) => components[id]);
  if (of.length) U(`nat-mam-${r}`, `Name a wild animal found in ${REGIONS[r][0]}`, of);
}

// ---------------------------------------------------------------- dictionary prompts
const rhymes = "moon light cake day ring ice rain blue dog star gold bear fun tree red cool time door house fish book heart bell coat nose hand love sock";
for (const w of rhymes.split(" ").slice(0, 10)) out.push({ id: `rhyme-${w}`, q: `Name a word that rhymes with '${w}'`, src: { kind: "words", rhymeWith: w, exclude: [w] } });
const endings = [["phobia", "-phobia"], ["ism", "-ism"], ["graphy", "-graphy"], ["itis", "-itis"], ["cracy", "-cracy"], ["scope", "-scope"], ["meter", "-meter"], ["berry", "-berry"], ["fish", "-fish"], ["ball", "-ball"], ["ship", "-ship"], ["wood", "-wood"], ["ology", null]];
for (const [suf, shown] of endings.slice(0, 8)) if (shown) out.push({ id: `end-${suf}`, q: `Name a word ending in '${shown}'`, src: { kind: "words", re: `.${suf}$`, exclude: [suf] } });
const patterns = [
  ["sx", "Name a word that starts with 'x'", "^x."], ["skn", "Name a word that starts with 'kn'", "^kn"], ["sps", "Name a word that starts with 'ps'", "^ps"],
  ["swr", "Name a word that starts with 'wr'", "^wr"], ["szz", "Name a word that contains 'zz'", "zz"], ["sex", "Name a word that ends in 'x'", ".x$"],
  ["sjj", "Name a word that starts with 'j' and ends with 'y'", "^j.*y$"], ["svow", "Name a word that contains all five vowels", "^(?=.*a)(?=.*e)(?=.*i)(?=.*o)(?=.*u)"],
  ["sdbl", "Name a word with two double letters in a row (like 'bookkeeper')", "(.)\\1(.)\\2"], ["spal", "Name a palindrome word (same backwards)", null],
];
for (const [code, q, re] of patterns.slice(0, 6)) out.push({ id: `wd-${code}`, q, src: re ? { kind: "words", re } : { kind: "words", palindrome: true } });

// One line under each prompt saying what counts.
const HINTS = {
  city: "Any city, town or village with its own Wikipedia page", river: "Any river that flows through it", mount: "Any mountain, peak or volcano", isle: "Any island that belongs to it",
  castle: "Any castle, château, palace or fortress", uni: "Any university", dish: "Any dish, snack, bread or dessert from that cuisine",
  fb: "Any professional footballer, men's or women's, any era", wr: "Any novelist, poet, playwright or author, any era", pa: "Any painter, any era",
  si: "Any singer, any genre, any era", ac: "Any film or TV actor or actress", club: "Any professional football club, past or present",
  song: "Any song or single they recorded", film: "Any feature film they directed", book: "Any novel, story, play or poem",
  paint: "Any painting by them", comp: "Any piece: symphony, opera, concerto, sonata…", car: "Any car model, past or present",
  team: "Any player from any era, even for one season", char: "Any character, major or minor", rhyme: "Any English word that rhymes",
  end: "Any English word", wd: "Any English word",
  tx: "Any kind (e.g. owl) or species, common or scientific name", nat: "Any wild mammal, bird, reptile or amphibian seen there: a kind (tortoise) or a species",
};
for (const p of out) { const fam = p.id.split("-")[0]; if (HINTS[fam]) p.h = HINTS[fam]; }

export default out;
