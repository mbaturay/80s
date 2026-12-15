#!/usr/bin/env node
// Build data/timeline.json: one merged timeline of 1980-1990 from three sources.
//
//   1. slashyear bulk dump (sentences quoted from English Wikipedia year articles, CC BY-SA 4.0)
//   2. Wikimedia "On this day" feed, all 366 days: events, births, deaths (CC BY-SA 4.0)
//   3. Billboard Hot 100 #1 runs, from github.com/utdata/rwd-billboard-data
//
// Raw downloads are cached in data/raw/ (git-ignored); a rerun fetches nothing it already has.
//   npm run timeline                 build from cache, fetching only what is missing
//   npm run timeline -- --refresh    fetch everything again
//   npm run timeline -- --offline    never fetch; fail if something is missing
// Set TIMELINE_CONTACT (an email or URL) to add a contact to the User-Agent sent to Wikimedia.
//
// Output entry: { id, date, precision, year, category, title, summary, image?, wikidata?, wikipedia?, sources: [{name, url}] }
// category uses the tunnel's codes (w m s p t c d o) plus b (births) and x (deaths).

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RAW = path.join(ROOT, "data/raw");
const OUT = path.join(ROOT, "data/timeline.json");
const META = path.join(ROOT, "data/timeline.sources.json");
const REPORT = path.join(ROOT, "reports/timeline-build.txt");
const Y0 = 1980, Y1 = 1990;
const args = new Set(process.argv.slice(2));
const REFRESH = args.has("--refresh"), OFFLINE = args.has("--offline");
const UA = `Rewind80sTimeline/1.0 (1980s timeline data pipeline${process.env.TIMELINE_CONTACT ? "; " + process.env.TIMELINE_CONTACT : ""}) node-fetch`;
const OTD_DELAY_MS = 1000; // Wikimedia rate-limits fast anonymous clients (HTTP 429)

const SOURCES = {
  slashyear: { name: "slashyear (Wikipedia year articles)", url: "https://slashyear.com", license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/" },
  otd: { name: "Wikipedia On This Day", url: "https://en.wikipedia.org/api/rest_v1/feed/onthisday/all/", license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/" },
  billboard: { name: "Billboard Hot 100 (utdata/rwd-billboard-data)", url: "https://github.com/utdata/rwd-billboard-data",
    license: "Chart data from Billboard, compiled by the UT Data project", licenseUrl: "https://github.com/utdata/rwd-billboard-data" },
};
const CATS = { w: "World & politics", m: "Music", s: "Film & TV", p: "Sports", t: "Science & tech", c: "Crime",
  d: "Disasters", o: "Business & oddities", b: "Births", x: "Deaths" };
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const log = [];
const say = (s = "") => { log.push(s); console.log(s); };
const note = (s = "") => log.push(s); // report file only
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fetches = 0;

// ---------- fetching with a cache ----------
async function cached(file, url, { binary = false } = {}) {
  const p = path.join(RAW, file);
  if (!REFRESH && fs.existsSync(p)) return binary ? fs.readFileSync(p) : fs.readFileSync(p, "utf8");
  if (OFFLINE) throw new Error(`missing ${path.relative(ROOT, p)} and --offline was given`);
  let lastErr;
  for (let i = 0; i < 8; i++) {
    try {
      fetches++;
      const r = await fetch(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA } });
      if (r.status === 429 || r.status >= 500) {
        const wait = Number(r.headers.get("retry-after")) || 2 ** i;
        throw Object.assign(new Error(`${url} ${r.status}`), { wait: Math.max(wait, 2 ** i) * 1000 });
      }
      if (!r.ok) throw Object.assign(new Error(`${url} ${r.status}`), { fatal: true });
      const buf = Buffer.from(await r.arrayBuffer());
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p + ".part", buf);
      fs.renameSync(p + ".part", p); // only a complete, successful response lands in the cache
      return binary ? buf : buf.toString("utf8");
    } catch (e) {
      lastErr = e;
      if (e.fatal) break;
      console.log(`  ${e.message}, retrying`);
      await sleep(e.wait || 1000 * 2 ** i);
    }
  }
  throw lastErr;
}

// ---------- text helpers ----------
const STOP = new Set(("a an the of in on at to for and or is are was were be been by with from as its it his her their " +
  "into over after first new out up off that this which who has have had he she they them than then also during " +
  "following becomes become became being").split(" "));
const fold = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
const words = (s) => fold(s).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
const keyWords = (s) => new Set(words(s).filter((w) => !STOP.has(w) && w.length > 1).map((w) => w.replace(/(?<=..)s$/, "")));
const slug = (s) => words(s).join("-").slice(0, 60).replace(/-[^-]*$/, (m) => (m.length > 1 ? m : "")).replace(/-+$/, "");
const clean = (s) => s.replace(/\s+/g, " ").replace(/\s+([,.;:])/g, "$1").trim();
const wikiUrl = (title) => "https://en.wikipedia.org/wiki/" + encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/").replace(/%3A/g, ":").replace(/%2C/g, ",").replace(/%28/g, "(").replace(/%29/g, ")").replace(/%27/g, "'");
const stripUtm = (u) => u && u.replace(/\?utm_[^#]*$/, "");

function titleFrom(text, max = 90) {
  let t = clean(text).replace(/\.$/, "");
  if (t.length <= max) return t;
  for (const sep of [" – ", "; "]) {
    const i = t.indexOf(sep);
    if (i >= 25 && i <= max) return t.slice(0, i);
  }
  return t.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

// Subject from the text, for sources without a subject (On This Day events) or with a broad one.
const RULES = [
  ["m", /\b(albums?|singles?|songs?|band|singer|concert|music|musical|mtv|grammy|billboard|rock and roll|hip hop)\b/],
  ["s", /\b(films?|movies?|television|tv|series|sitcom|premieres?|broadcasts?|oscars?|academy awards?|emmy|episode|cinema|cartoon)\b/],
  ["p", /\b(olympics?|world cup|championships?|super bowl|world series|grand prix|tournament|wimbledon|marathon|nba|nfl|nhl|fifa|uefa|league|stanley cup|tour de france|boxing|heavyweight|cricket|rugby|grand slam|chess|football|soccer|basketball|baseball|hockey|golf|tennis|cyclist|athletics)\b/],
  ["d", /\b(earthquakes?|hurricane|typhoon|cyclone|floods?|flooding|eruption|erupts|tornado|crash(es|ed)?|derail\w*|explosion|famine|disaster|sinks|capsiz\w*|avalanche|tsunami|landslide|mudslide|fire kills|killing all)\b/],
  ["c", /\b(murder\w*|assassinat\w*|shot dead|kidnap\w*|hijack\w*|bombing|robbery|convicted|sentenced|serial killer|massacre|terrorist)\b/],
  ["t", /\b(launch(es|ed)?|spacecraft|satellite|space shuttle|nasa|computers?|software|microsoft|ibm|scientists?|discover\w*|vaccine|aids|hiv|virus|internet|nuclear reactor|probe|telescope)\b/],
  ["o", /\b(company|companies|stock market|founded|bankrupt\w*|merger|acquires|inflation|corporation|brand|toy|video game)\b/],
];
function classify(text, fallback = "w") {
  const t = fold(text);
  for (const [c, re] of RULES) if (re.test(t)) return c;
  return fallback;
}
const SECTION = { "Geopolitics & Diplomacy": "w", "Conflict & Security": "w", "Disasters & Accidents": "d",
  "Technology & Infrastructure": "t", "Crime & Justice": "c", "Science & Discovery": "t", "Climate & Environment": "d",
  "Economy & Finance": "o", "Health & Medicine": "t", "Exploration & Expansion": "t", "Religion & Belief": "w",
  Births: "b", Deaths: "x" };

function makeDate(y, m, d) {
  if (m && d) return { date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, precision: "day" };
  if (m) return { date: `${y}-${String(m).padStart(2, "0")}`, precision: "month" };
  return { date: String(y), precision: "year" };
}

// ---------- source 1: slashyear ----------
async function loadSlashyear() {
  const dp = JSON.parse(await cached("slashyear/datapackage.json", "https://slashyear.com/dump/datapackage.json"));
  const res = dp.resources.find((r) => r.name === "events");
  const url = new URL(res.path, "https://slashyear.com/dump/").href;
  const gz = await cached("slashyear/events.ndjson.gz", url, { binary: true });
  const out = [];
  for (const line of zlib.gunzipSync(gz).toString("utf8").split("\n")) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    if (r.year < Y0 || r.year > Y1) continue;
    let m = 0, d = 0;
    const md = (r.date || "").trim().match(/^([A-Za-z]+)(?:\s+(\d{1,2}))?$|^(\d{1,2})\s+([A-Za-z]+)$/);
    if (md) {
      m = MONTHS.indexOf(fold(md[1] || md[4])) + 1;
      d = m ? Number(md[2] || md[3] || 0) : 0;
    }
    const text = clean(r.text.replace(/^(?:[A-Z][a-z]+ \d{1,2}(?:\s*[–-]\s*(?:[A-Z][a-z]+ )?\d{1,2})?|\d{1,2}(?:\s*[–-]\s*\d{1,2})? [A-Z][a-z]+|[A-Z][a-z]+)(?:,? \d{4})?\s*(?:[–—:-]|&ndash;)\s*/, ""));
    if (!text) continue;
    // people also turn up under "Births"/"Deaths" headings of country articles, filed under another subject
    const sub = r.source_section || "";
    const kind = r.section === "Births" || /\bbirths?\b/i.test(sub) ? "birth" : r.section === "Deaths" || /\bdeaths?\b/i.test(sub) ? "death" : "event";
    let category = kind === "birth" ? "b" : kind === "death" ? "x" : SECTION[r.section] ?? (r.section === "Culture & Society" ? classify(text, "o") : classify(text));
    if (kind === "event" && category === "w") category = classify(text, "w");
    const person = kind === "event" ? null : text.split(/,|\(/)[0].trim();
    out.push({ src: "slashyear", kind, ...makeDate(r.year, m, d), year: r.year, category,
      title: person ? (kind === "birth" ? "Born: " : "Died: ") + person : titleFrom(text),
      summary: text, person, sources: [{ name: SOURCES.slashyear.name, url: r.source_url }] });
  }
  return out;
}

// ---------- source 2: Wikimedia On This Day ----------
async function loadOtd() {
  const out = [];
  const days = [];
  for (let m = 1; m <= 12; m++) for (let d = 1; d <= new Date(Date.UTC(2000, m, 0)).getUTCDate(); d++) days.push([m, d]);
  let i = 0;
  for (const [m, d] of days) {
    const mm = String(m).padStart(2, "0"), dd = String(d).padStart(2, "0");
    const file = `onthisday/${mm}-${dd}.json`;
    const had = !REFRESH && fs.existsSync(path.join(RAW, file));
    const feed = JSON.parse(await cached(file, `https://en.wikipedia.org/api/rest_v1/feed/onthisday/all/${mm}/${dd}`));
    if (!had) { await sleep(OTD_DELAY_MS); if (++i % 30 === 0) console.log(`  On This Day: fetched ${i} days`); }
    for (const kind of ["events", "births", "deaths"]) {
      for (const e of feed[kind] || []) {
        if (!(e.year >= Y0 && e.year <= Y1)) continue;
        const k = kind === "events" ? "event" : kind === "births" ? "birth" : "death";
        const page = (e.pages || [])[0];
        const text = clean(e.text);
        const person = k === "event" ? null : (page?.normalizedtitle || text.split(",")[0]).trim();
        const title = page?.titles?.canonical || page?.title;
        out.push({ src: "otd", kind: k, ...makeDate(e.year, m, d), year: e.year,
          category: k === "birth" ? "b" : k === "death" ? "x" : classify(text + " " + (page?.description || "")),
          title: person ? (k === "birth" ? "Born: " : "Died: ") + person.replace(/ \(.*\)$/, "") : titleFrom(text),
          summary: person ? text : text,
          image: stripUtm(page?.thumbnail?.source) || undefined,
          wikidata: page?.wikibase_item || undefined,
          wikipedia: title ? wikiUrl(title) : undefined,
          person: person && person.replace(/ \(.*\)$/, ""),
          sources: [{ name: SOURCES.otd.name, url: title ? wikiUrl(title) : `${SOURCES.otd.url}${mm}/${dd}` }] });
      }
    }
  }
  return out;
}

// ---------- source 3: Billboard Hot 100 #1 runs ----------
function parseCsv(text) {
  const rows = [];
  let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; }
    else if (c !== "\r") f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
async function loadBillboard() {
  const csv = await cached("billboard/hot-100-current.csv",
    "https://raw.githubusercontent.com/utdata/rwd-billboard-data/main/data-out/hot-100-current.csv");
  const NAMES = { "Daryl Hall John Oates": "Daryl Hall & John Oates" }; // the dataset drops this "&"
  const tops = parseCsv(csv).filter((r) => r.current_week === "1").map((r) => ({ ...r, performer: NAMES[r.performer] || r.performer })).sort((a, b) => a.chart_week.localeCompare(b.chart_week));
  const perWeek = new Set(tops.map((r) => r.chart_week));
  if (perWeek.size !== tops.length) throw new Error("Billboard: more than one #1 in a chart week");
  // A run is consecutive chart weeks at #1 by the same song. A song that returns to #1 later starts a new run.
  const runs = [];
  for (const r of tops) {
    const last = runs.at(-1);
    if (last && last.title === r.title && last.performer === r.performer) last.weeks++;
    else runs.push({ title: r.title, performer: r.performer, first: r.chart_week, weeks: 1 });
  }
  const out = [];
  for (const run of runs) {
    const year = Number(run.first.slice(0, 4));
    if (year < Y0 || year > Y1) continue;
    const again = runs.filter((x) => x.title === run.title && x.performer === run.performer && x.first < run.first).length;
    out.push({ src: "billboard", kind: "song", date: run.first, precision: "day", year, category: "m",
      title: `"${run.title}" by ${run.performer} hits No. 1`,
      summary: `"${run.title}" by ${run.performer} ${again ? "returns to" : "reaches"} No. 1 on the Billboard Hot 100 ` +
        `(chart week of ${run.first}) and stays there for ${run.weeks} week${run.weeks > 1 ? "s" : ""}.`,
      song: run.title, artist: run.performer, weeksAtNo1: run.weeks,
      sources: [{ name: SOURCES.billboard.name, url: SOURCES.billboard.url }] });
  }
  return out;
}

// ---------- merging ----------
// Pass 1: same Wikidata id or Wikipedia article, within the same kind (a person's birth never merges with
//         their death). On This Day event pages are only the first linked article, so events also need the same date.
// Pass 2: same date (a month or year date also matches the days inside it) + fuzzy title match, same kind.
function idKeys(e) {
  const scope = e.kind === "event" || e.kind === "song" ? `${e.kind}|${e.date}` : e.kind;
  const keys = [];
  if (e.wikidata) keys.push(`${scope}|q|${e.wikidata}`);
  if (e.wikipedia) keys.push(`${scope}|w|${decodeURIComponent(e.wikipedia).toLowerCase()}`);
  return keys;
}
function similar(a, b) {
  if (a.person || b.person) {
    const x = words(a.person || ""), y = words(b.person || "");
    if (!x.length || !y.length) return false;
    const sx = new Set(x), shared = y.filter((w) => sx.has(w)).length;
    return shared === Math.min(x.length, y.length) && shared >= 2 || x.join(" ") === y.join(" ");
  }
  const A = a._kw ||= keyWords(a.summary), B = b._kw ||= keyWords(b.summary);
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  const small = Math.min(A.size, B.size);
  return small > 0 && shared >= Math.min(3, small) && (shared / small >= 0.5 || shared / (A.size + B.size - shared) >= 0.35);
}
const contains = (a, b) => a.date !== b.date && (b.date.startsWith(a.date + "-") || a.date.startsWith(b.date + "-"));

function merge(all) {
  const entries = [], byKey = new Map(), byDay = new Map(), byMonth = new Map(), byYear = new Map();
  const merges = [];
  const push = (map, k, e) => (map.get(k) || map.set(k, []).get(k)).push(e);
  const index = (e) => {
    for (const k of idKeys(e)) if (!byKey.has(k)) byKey.set(k, e);
    push(byDay, e.date, e);
    if (e.precision !== "year") push(byMonth, e.date.slice(0, 7), e);
    push(byYear, String(e.year), e);
  };
  for (const e of all) {
    let hit = null, how = "";
    for (const k of idKeys(e)) if (byKey.has(k)) { hit = byKey.get(k); how = k.includes("|q|") ? "wikidata" : "wikipedia"; break; }
    if (!hit) {
      const same = (byDay.get(e.date) || []).filter((x) => x.kind === e.kind && x.src !== e.src);
      const wider = e.precision === "day" ? [...(byMonth.get(e.date.slice(0, 7)) || []), ...(byYear.get(String(e.year)) || [])]
        : e.precision === "month" ? byMonth.get(e.date) || [] : byYear.get(e.date) || [];
      const cands = [...same, ...wider.filter((x) => x.kind === e.kind && x.src !== e.src && contains(x, e))];
      hit = cands.find((x) => similar(x, e));
      if (hit) how = "date+title";
    }
    if (!hit) { entries.push({ ...e, members: [e.src] }); index(entries.at(-1)); continue; }
    merges.push({ how, a: hit, b: e });
    for (const s of e.sources) if (!hit.sources.some((x) => x.url === s.url && x.name === s.name)) hit.sources.push(s);
    hit.members.push(e.src);
    for (const f of ["wikidata", "wikipedia", "image"]) if (!hit[f] && e[f]) hit[f] = e[f];
    if (e.precision === "day" && hit.precision !== "day" || e.precision === "month" && hit.precision === "year")
      Object.assign(hit, { date: e.date, precision: e.precision });
    for (const k of idKeys(hit)) if (!byKey.has(k)) byKey.set(k, hit);
  }
  return { entries, merges };
}

// ---------- main ----------
const t0 = Date.now();
say(`Timeline build, years ${Y0}-${Y1}${REFRESH ? " (refresh)" : ""}${OFFLINE ? " (offline)" : ""}`);
const slash = await loadSlashyear();
const otd = await loadOtd();
const bb = await loadBillboard();
const counts = (list) => list.reduce((m, e) => ((m[e.kind] = (m[e.kind] || 0) + 1), m), {});
say("");
say("Read per source:");
say(`  slashyear        ${slash.length}  ${JSON.stringify(counts(slash))}`);
say(`  On This Day      ${otd.length}  ${JSON.stringify(counts(otd))}`);
say(`  Billboard #1s    ${bb.length} runs`);

// On This Day first (it carries Wikidata ids and pictures), then slashyear, then Billboard.
const ordered = [...otd, ...slash, ...bb];
const { entries, merges } = merge(ordered);

entries.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title) ||
  a.summary.localeCompare(b.summary));
const used = new Set();
const out = entries.map((e) => {
  let id = `${e.date}-${slug(e.title) || e.kind}`, n = 2;
  while (used.has(id)) id = `${e.date}-${slug(e.title)}-${n++}`;
  used.add(id);
  const o = { id, date: e.date, precision: e.precision, year: e.year, category: e.category, title: e.title, summary: e.summary };
  if (e.image) o.image = e.image;
  if (e.wikidata) o.wikidata = e.wikidata;
  if (e.wikipedia) o.wikipedia = e.wikipedia;
  o.sources = e.sources;
  return o;
});

const byHow = merges.reduce((m, x) => ((m[x.how] = (m[x.how] || 0) + 1), m), {});
const multi = entries.filter((e) => new Set(e.members).size > 1).length;
say("");
say(`Duplicates merged: ${merges.length}  ${JSON.stringify(byHow)}`);
say(`  entries backed by more than one source: ${multi}`);
const pairs = {};
for (const m of merges) { const k = [m.a.src, m.b.src].join(" + "); pairs[k] = (pairs[k] || 0) + 1; }
for (const [k, v] of Object.entries(pairs).sort()) say(`  ${k}: ${v}`);
say("");
say(`Output: ${out.length} entries`);
const prec = out.reduce((m, e) => ((m[e.precision] = (m[e.precision] || 0) + 1), m), {});
say(`  precision: day ${prec.day || 0}, month ${prec.month || 0}, year ${prec.year || 0}`);
const cats = out.reduce((m, e) => ((m[e.category] = (m[e.category] || 0) + 1), m), {});
say(`  categories: ${Object.keys(CATS).map((c) => `${c} ${cats[c] || 0}`).join(", ")}`);
const years = out.reduce((m, e) => ((m[e.year] = (m[e.year] || 0) + 1), m), {});
say(`  per year: ${Object.entries(years).map(([y, n]) => `${y} ${n}`).join(", ")}`);
say(`  with Wikidata ${out.filter((e) => e.wikidata).length}, with picture ${out.filter((e) => e.image).length}`);
say("");
note("Entries with only month precision:");
for (const e of out.filter((e) => e.precision === "month")) note(`  ${e.date}  ${e.title}`);
note("");
note("Entries with only year precision:");
for (const e of out.filter((e) => e.precision === "year")) note(`  ${e.date}  ${e.title}`);
note("");
note("Merged pairs (kept entry  <=  merged-in entry):");
for (const m of merges) note(`  [${m.how}] ${m.a.date} ${m.a.title}  <=  ${m.b.date} ${m.b.title} (${m.b.src})`);

fs.writeFileSync(OUT, "[\n" + out.map((o) => JSON.stringify(o)).join(",\n") + "\n]\n");
fs.writeFileSync(META, JSON.stringify({
  file: "data/timeline.json", years: [Y0, Y1], categories: CATS,
  sources: Object.values(SOURCES),
  attribution: "Text, pictures and links from Wikipedia and Wikimedia (On This Day, and slashyear's quotes of Wikipedia year " +
    "articles) are licensed CC BY-SA 4.0: credit Wikipedia contributors, link the article (the entry's sources url), and " +
    "share changes under the same license. Pictures keep the license on their Wikimedia Commons file page.",
}, null, 1) + "\n");
fs.mkdirSync(path.dirname(REPORT), { recursive: true });
fs.writeFileSync(REPORT, log.join("\n") + "\n");
console.log(`\nWrote ${path.relative(ROOT, OUT)} (${out.length}), ${path.relative(ROOT, META)}, ${path.relative(ROOT, REPORT)}. ` +
  `${fetches} network fetches, ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
