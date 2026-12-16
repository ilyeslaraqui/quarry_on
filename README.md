# Quarry On

Quarry On is a daily trivia game set down a mine, where rare answers score the most. You get 7 prompts a day, 25 seconds each, and the same prompts as everyone else. Every accepted answer cracks open a stone, from common Copper up to the prompt's one hidden Diamond. The stones you find stay embedded in the rock wall as you descend, so the deep, rare ones only show up if you've earned them. Rarer stones take you deeper. You can add friends to compare digs, and a bell curve shows where you sit against the world.

It's a web app that installs on your iPhone's Home Screen and opens full-screen like a normal app. You don't need the App Store, a Mac or an Apple developer account. Hosting is free on Vercel, with a free Supabase database.

Until you add Supabase keys, the app runs in **Demo mode**. You can play it straight away, but the other miners are simulated on your phone.

---

## Set up (about 20 minutes)

### 1. Create the database (Supabase)

1. Sign up at **supabase.com**, click **New project**, give it a name (e.g. `quarry-on`), set a database password and pick the **London** region.
2. When it's ready, open **SQL Editor → New query**. Paste the whole contents of `supabase/schema.sql` and click **Run**. You should see "Success". If you set the database up with an older version, just run the new file again: it upgrades in place and keeps your data.
3. Go to **Authentication → Sign In / Providers** and switch on **Allow anonymous sign-ins**. Players then don't need an email or password: their account is tied to the app on their phone.

### 2. Connect the app to it

1. In Supabase, open **Project Settings → API** (on newer dashboards it's under **Data API / API Keys**).
2. Copy the **Project URL** and the **anon public** key.
3. Open `js/config.js` and paste them in:

```js
SUPABASE_URL: "https://abcdxyz.supabase.co",
SUPABASE_ANON_KEY: "eyJhbGciOi...",
```

It's fine for the anon key to be public. The database rules only let each player add their own answers for today, and you only see other people's answers after you've answered yourself.

### 3. Put it online (Vercel)

**Easiest way, with GitHub:**

1. Create a new repository on github.com, click **uploading an existing file** and drag in everything inside this folder (`index.html`, `css`, `js`, `icons`, `supabase`, etc.). Then commit.
2. On **vercel.com**, sign in with GitHub, click **Add New → Project** and import the repo.
3. Set Framework Preset to **Other**, leave the build settings empty, and click **Deploy**.
4. You get a URL like `fathom-yourname.vercel.app`. To ship a change later, edit the file on GitHub and Vercel redeploys automatically.

**Alternatively, with the command line:** in this folder run `npx vercel`, then `npx vercel --prod`.

### 4. Install it on your iPhone

Open your Vercel URL in **Safari**, tap **Share**, then **Add to Home Screen**.

### 5. Add friends

Open the **Friends** tab and tap **Invite friends**. This sends a link that adds you automatically when they open it. Friends can also type your 6-letter code. Once someone is added, you both see each other.

---

## How the game works

- **Daily dig:** the 7 prompts are the same for everyone and change at midnight London time. You get one attempt per day. If you leave mid-dig, that prompt counts as no answer. If you close the app, the clock keeps running.
- **Answers** are checked against the list for each prompt in `js/prompts.js`. Small typos (including swapped letters), plurals, accents and common short forms are accepted (e.g. "verstapen", "eagel", "prepus", "Kimi Raikkonen", "C#"). A more specific answer is worth more than the generic one: "snowy owl" is a better stone than "owl". If you type a specific version that isn't listed ("burrowing owl" before the build has run), you're offered the generic answer it contains rather than a rejection. If an answer isn't on the list, you can try another one before time runs out.
- **Stones:** every accepted answer is one fixed stone, based on how familiar it is. How many people typed it today doesn't matter, so scores are fair even when only a few friends play:

| Stone | Points | What it means |
|---|---|---|
| Copper | 10 | The first answer that comes to mind (top ~10% of the list, 3–12 answers) |
| Opal | 15 | Looks precious, but loads of miners find it (hand-picked "too clever" traps) |
| Sapphire | 30 | A solid answer that sits with the crowd (next ~55%) |
| Emerald | 60 | Uncommon, but still recognisable (next ~27%) |
| Ruby | 85 | A true deep cut (the obscure last ~8%, plus most Wikidata-only answers) |
| Diamond | 100 | Hidden gems: a hand-picked one, plus the rarest ~2% of real answers on lists of 300+ |

  Each point is worth 10 m, so a perfect dig reaches 7,000 m. The tier split lives in `TIER_SPLIT` in `js/engine.js`, and the gems and traps are in `FATHOM_SPECIALS` at the bottom of `js/prompts.js`.
- **Answer table:** after a dig, each prompt opens a full-screen table of every stone and its answers, with a search box (lists can run to thousands, shown 250 at a time). The deep stones stay hidden behind Reveal, and Diamonds are shown as letter tiles.
- **"Did you mean…?":** surnames, typos and short forms ask you to confirm the full answer before it's locked in.
- **Where you sit:** a bell curve compares your depth with other miners. Until 30 real players have finished the day's dig, it uses 10,000 simulated miners of mixed skill who, like real players, hunt for rare answers (an average dig is about 2,500 m, about 30% pass 2,900 m and about 1% pass 4,500 m, in line with where people usually land on Krillion). After that it uses the real players. Underneath is your rank among today's players. To avoid spoilers, friends' answers stay locked until you've finished.
- **Transitions:** a mine lift drops down the shaft between prompts, and each answer cracks open a rock to reveal its stone. Reduce motion in Settings turns this off.
- **Unlimited:** 7 random prompts, scored against all past daily answers. It doesn't count towards your stats.
- **Stats:** digs played, current and best streak, deepest and average depth, a breakdown of the stones you found, and a 90-day log.
- **Settings:** your name, depth units (metres/feet/fathoms), sound, auto-advance and reduced motion.

---

## Worldwide answers (Wikidata, GBIF + dictionaries)

**The `answers/` folder in this zip is already built** (December 2026), so you don't need to run anything: just deploy it with the rest of the app. Every prompt has its full worldwide list: about 6,000 mammals, 11,000 birds, 28,000 footballers, 18,000 painters and so on, with names in 24 languages. The folder is about 90 MB; phones only download the 7 lists for the day they play, and Vercel compresses them. Rebuild only if you change prompts (see below).

On top of the 70 hand-written prompts, the builder **generates around 290 more** from Wikidata, GBIF and the dictionaries, so the game has about 360 prompts. That's about seven weeks of daily digs before any prompt comes back, plus a big pool for practice. They come in families:

- **Places by country:** "Name a city or town in Morocco" for 14 big countries, football clubs (rivers, mountains, islands, castles and universities of one country were dropped as too niche)
- **People by country:** "Name a Moroccan footballer", writers, painters, singers, actors
- **Food:** "Name a dish from Japanese cuisine", plus sauces, soups, cakes, spices
- **Works:** "Name a song by Queen", "Name a film directed by Nolan", "Name a book or story by Victor Hugo", paintings, pieces, car models
- **Teams and worlds:** "Name a footballer who has played for Real Madrid", "Name a character from The Simpsons"
- **Wildlife by region (GBIF):** "Name a wild animal found in India", for 18 regions: any wild mammal, bird, reptile or amphibian seen there. The everyday kind counts ("tortoise", "owl"), and naming the species scores more. These use wild sightings only (research-grade iNaturalist records on GBIF, the global biodiversity database), so zoo animals and pets don't count
- **Animal and plant groups:** broad mixes rather than one narrow group: "a bird of prey or an owl", "an insect", "a reptile", "a sea creature", "a wild cat, wild dog, weasel, otter or badger", "a breed of dog, cat or horse", cacti, palms and orchids, mushrooms… The everyday word counts too ("owl", "crab", "tortoise")
- **Single categories:** volcanoes, constellations, Nobel winners, video games, airlines, dinosaurs, battles, UNESCO sites and more
- **Words:** "Name a word that rhymes with 'moon'", "Name a word ending in '-phobia'", palindromes

The families are defined in `tools/families.mjs`. Add a country or an artist to a list there and the next build makes the prompt. A generated prompt is left out if any of its Wikidata ids doesn't match the expected name, or if it ends up with fewer than 20 answers. If more than 500 prompts in total come through, the generated ones with the fewest answers are left out. A family can also combine several lists into one prompt (`kind: "union"`, listing the parts in `components`).

The hand-written lists in `js/prompts.js` cover the common answers. The builder adds everything else the world knows: every bridge, mountain, footballer, cheese or Pokémon on Wikidata, plus dictionary words for the word prompts. It also adds names in 24 Latin-script languages, from French, Spanish and German to Turkish, Indonesian, Swahili, Polish and Vietnamese ("Maroc", "pont Mohammed-VI", "Wien", "Harfang des neiges"), so friends from different countries can answer in their own language. Any of those is accepted, and "Did you mean…?" shows a short description, such as "cable-stayed bridge in Morocco".

**Run it yourself** (Node 18 or newer, nothing to install). From the project folder on your laptop:

```
node tools/build-answers.mjs
```

With ~500 prompts the first run takes **one to two hours**, because Wikidata is a free service and the builder paces its requests. Leave it running. If it stops, run it again and it picks up from its cache. It prints a line per prompt, like this:

```
p036  Name a famous bridge
    9,812 answers (+9,758 new, 41 matched) · copper 3 · sapphire 31 · emerald 410 · ruby 9,368 · 610 KB
    most familiar new: Akashi Kaikyō Bridge, Mohammed VI Bridge, …
```

Then commit the `answers/` folder and Vercel redeploys. The generated prompts appear in the game automatically. Expect the folder to be tens of MB, which is fine for GitHub and Vercel. Phones only download the 7 answer files for the day they play, a few hundred KB.

- **How answers get a stone:** every answer on a list is ranked by how many people read its Wikipedia page (English + French, last 60 days), which tracks what people actually know far better than counting language editions: Confiture beats Bar-le-duc jelly, Lambeth beats Finchley. Answers with no page fall back to the number of Wikipedia editions, below everything that has one. Hand-written answers Wikidata doesn't know keep their place in your order. Then stones go by rank: on lists under 150 answers ~10% Copper, ~55% Sapphire, ~27% Emerald, the rest Ruby; on longer lists a few Copper, ~8% Sapphire, ~15% Emerald, the rest Ruby, and the rarest ~2% become Diamonds on lists of 300+. Generated prompts also get one Diamond from the uncommon band. Gems and Opal traps in `FATHOM_SPECIALS` always win. The page views come from `quarry-on-pageviews.json.gz`, fetched in a browser (see below) and passed with `--views`.
- **Words:** "rhymes with cat" uses the CMU pronouncing dictionary. "Ends in -ology" and "q without u" use an English word list. Word frequency sets the stones.
- **Safety:** each prompt in `tools/sources.mjs` lists the Wikidata ids it relies on, with the word their name must contain. If one doesn't match, that prompt is skipped and keeps its hand-written list, rather than filling up with the wrong things. Prompts with no source (closed sets like F1 champions or Bond films, whose hand-written lists are already complete) keep their hand-written list. Body parts come from the Foundational Model of Anatomy ids on Wikidata, so every named organ, bone and muscle counts.
- **If Node can't reach Wikidata** (some networks block it), run the downloads in a browser instead: `node tools/build-answers.mjs --manifest` writes `tools/manifest.json`. Open https://api.gbif.org/v1/ in Chrome, open the developer console, paste in `tools/fetch-core.js` then `tools/browser-build.js`, and run `QB.start(<paste the contents of manifest.json>)`. `QB.status()` shows progress. When it's finished, `QB.save()` downloads `quarry-on-answers.json.gz`. Then `node tools/build-answers.mjs --raw quarry-on-answers.json.gz` builds the answer files from it with no network. For rarity by page views, also paste `tools/browser-views.js` in the same console; it downloads `quarry-on-pageviews.json.gz`. Add `--views quarry-on-pageviews.json.gz` to the build command. Without it, rarity falls back to counting Wikipedia language editions.
- **Options:** `--only p036,p040` rebuilds just those prompts. `--only 'city-*'` rebuilds a whole family. `--refresh` re-downloads instead of using the cache in `tools/.cache`.
- **Rebuild any time:** past digs keep their scores, because each answer's stone is saved when it's played.

To change where a prompt's answers come from, or add a source for a new prompt, edit `tools/sources.mjs`. Each entry is one Wikidata query pattern.

## French answers

French speakers can type answers in French. The hand-written lists have French names in `js/prompts-fr.js`, for example "pivoine" gives Peony, "Dark Vador" gives Darth Vader and "Rogue" gives Snape. Every list built from Wikidata also includes names in 24 Latin-script languages, French included, and the common names of animals and plants. To add more French names, edit `js/prompts-fr.js`. Each entry is `English answer=french name|other spelling`. An entry whose English name isn't on the list yet is added as a new answer, such as "Fete de la Musique" for festivals.

## Flags: "this stone looks wrong"

In any answer table, your own answer and every search result has a ⚑ button. Tap it, then pick "Should be rarer", "Should be more common" or "Not a real answer". When a search finds nothing, you can flag what you typed as a missing answer. Each player keeps one flag per answer; a new choice replaces the old one.

Flags are saved in the `flags` table in Supabase. **After updating to v12, run `supabase/schema.sql` again once** (SQL Editor → paste → Run; it's safe to re-run) so the table exists. To read them: Table Editor → flags, or in the SQL Editor:

```sql
select prompt_id, label, tier, kind, count(*) as n
from flags group by 1, 2, 3, 4 order by n desc;
```

Export that as CSV and send it over to fix the lists in a batch.

## Adding or editing prompts

Edit `js/prompts.js`. Each prompt is one line:

```js
{ id: "p071", q: "Name a type of cloud", a: "Cumulus;Cirrus;Stratus;Nimbus;Cumulonimbus;Altostratus;..." },
```

- List answers **from most to least familiar**. Position sets the stone: the first ~10% are Copper, the next ~55% Sapphire, the next ~27% Emerald and the last ~8% Ruby. These shares are calibrated on Krillion's results tables, where well-known answers like Fibula or Gouda are only worth 30.
- Add the prompt's gem and any traps to `FATHOM_SPECIALS` at the bottom of the file, and a one-line scope (what counts) to `FATHOM_HINTS`.
- Separate alternative spellings with `|`, e.g. `Aubergine|eggplant`. The first one is the name that's displayed.
- **Never change or reuse an `id`** once it has been played. Always add new ids at the end.
- With the generated prompts the bank holds up to 500, so dailies cycle roughly every 70 days. The best time to deploy prompt changes is just after midnight, because adding prompts reshuffles which prompts upcoming days get.

After deploying changes, bump `VERSION` in `sw.js` (e.g. `fathom-v2`) so phones fetch the new files.

## Files

```
index.html              app shell
css/app.css             all styling
js/config.js            your Supabase keys, launch date, time zone, seconds per prompt
js/prompts.js           prompt bank: 70 prompts with hand-written answers, gems, traps and scope lines
js/prompts-fr.js        French names for the hand-written answers ("pivoine", "Dark Vador", "Rogue"…)
answers/                worldwide answer lists made by the builder (one file per prompt)
tools/build-answers.mjs the Wikidata + dictionary builder
tools/sources.mjs       where each hand-written prompt's worldwide answers come from
tools/families.mjs      the ~290 generated prompts (families × countries, artists, clubs…)
js/engine.js            answer matching, rarity scoring, daily prompt selection
js/store.js             Supabase + Demo data layers
js/app.js               screens: home, dig, results, friends, stats, settings
supabase/schema.sql     tables, security rules and functions
sw.js, manifest.webmanifest, icons/   makes it installable and quick to open
```

## Good to know

- **Accounts are tied to the phone.** Deleting the app from your Home Screen or clearing Safari data loses that account. Adding email sign-in is the natural next step if you want accounts you can recover.
- **Free tiers:** Supabase pauses free projects after about a week with no activity, but daily play keeps it awake. A friend group won't come close to Vercel's or Supabase's free-tier limits.
- **Cheating:** a determined friend could look answers up within the 25 seconds. The database blocks replays, editing past answers and peeking at others' answers before you've played.
