#!/usr/bin/env node
// Step 2 of `npm run timeline`: turn data/timeline.json into what the tunnel page (v5.8+) loads.
//
//   data/tunnel.json  the curated store (data/events.json, untouched) plus the pipeline's events, Billboard #1s,
//                     the most notable births and deaths as normal cards, and one roll-up card per month for
//                     everyone else born or who died that month. Same record shape as data/events.json.
//   data/people.json  everyone in the roll-ups, by month, loaded by the page only when a roll-up or search needs it.
//
// Regenerated from scratch on every run, so reruns are safe. 1990 is dropped (the tunnel runs 1980-1989).
// Notability = number of Wikipedia language editions (Wikidata sitelinks), fetched 50 ids at a time and cached in
// data/raw/wikidata/sitelinks.json.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RAW = path.join(ROOT, "data/raw");
const OFFLINE = process.argv.includes("--offline");
const UA = `Rewind80sTimeline/1.0 (1980s timeline data pipeline${process.env.TIMELINE_CONTACT ? "; " + process.env.TIMELINE_CONTACT : ""}) node-fetch`;
const N_DEATHS = 120, N_BIRTHS = 60; // notable people shown as normal cards
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fold = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
const words = (s) => fold(s).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
const STOP = new Set(("a an the of in on at to for and or is are was were be been by with from as its it his her their into over " +
  "after first new out up off that this which who has have had he she they them than then also during following becomes become became").split(" "));
const keyWords = (s) => new Set(words(s).filter((w) => !STOP.has(w) && w.length > 1).map((w) => w.replace(/(?<=..)s$/, "")));
const slug = (s) => words(s).join("-").slice(0, 60).replace(/-+$/, "");
const dayNo = (d) => { const p = d.split("-").map(Number); return Date.UTC(p[0], (p[1] || 7) - 1, p[2] || (p[1] ? 15 : 1)) / 864e5; };
const wikiTitle = (url) => url && decodeURIComponent(url.replace(/^https:\/\/en\.wikipedia\.org\/wiki\//, "")).replace(/_/g, " ");
const say = (s = "") => { console.log(s); log.push(s); };
const log = [];

const SRC = { "Wikipedia On This Day": "wikipedia-otd", "slashyear (Wikipedia year articles)": "slashyear",
  "Billboard Hot 100 (utdata/rwd-billboard-data)": "billboard-hot100" };
const NEW_SOURCES = [
  { id: "wikipedia-otd", name: "Wikipedia On This Day (Wikimedia feed, all 366 days)", kind: "web",
    url: "https://en.wikipedia.org/api/rest_v1/feed/onthisday/all/", quality: 4,
    notes: "Events, births and deaths 1980-1989, with Wikidata ids, articles and pictures. CC BY-SA 4.0. Built by npm run timeline." },
  { id: "slashyear", name: "slashyear bulk dump (sentences quoted from Wikipedia year articles)", kind: "web",
    url: "https://slashyear.com", quality: 3, notes: "Each entry links the Wikipedia revision it quotes. CC BY-SA 4.0. Built by npm run timeline." },
  { id: "billboard-hot100", name: "Billboard Hot 100 #1 runs (utdata/rwd-billboard-data)", kind: "data",
    url: "https://github.com/utdata/rwd-billboard-data", quality: 4, notes: "Consecutive weeks at #1 by the same song. Built by npm run timeline." },
];

// ---------- short card titles ----------
const SUBORD = /^(in|on|at|during|after|before|while|following|when|as|with|despite|since|under|amid|by|for|from|to|the first)\b/i;
function headline(s) {
  let t = s.replace(/\s+/g, " ").trim().replace(/\.$/, "");
  const m = t.match(/^([^:]{3,45}): (.+)$/);
  if (m && m[2].length >= 25) t = m[2];
  t = t[0].toUpperCase() + t.slice(1);
  if (t.length <= 62) return t;
  if (!SUBORD.test(t)) for (const sep of [" – ", "; ", ", "]) {
    const i = t.indexOf(sep);
    if (i >= 18 && i <= 62) return t.slice(0, i);
  }
  return t.slice(0, 60).replace(/\s+\S*$/, "").replace(/[,;:]$/, "") + "…";
}

// ---------- category for a person, from their Wikipedia description ----------
const PEOPLE_RULES = [
  ["c", /\b(criminal|murderer|serial killer|gangster|mobster|terrorist|drug lord|assassin)\b/],
  ["m", /\b(singer|musician|rapper|composer|songwriter|guitarist|drummer|bassist|pianist|band|conductor|dj|record producer|vocalist)\b/],
  ["s", /\b(actor|actress|film|director|filmmaker|comedian|television|tv|screenwriter|presenter|animator|youtuber|entertainer)\b/],
  ["p", /\b(footballer|player|athlete|boxer|racing|driver|cyclist|swimmer|tennis|golfer|wrestler|skater|skier|coach|sprinter|gymnast|jockey|cricketer|chess|olympic|basketball|baseball|hockey|football|runner|mixed martial)\b/],
  ["t", /\b(scientist|physicist|chemist|biologist|engineer|astronaut|cosmonaut|inventor|mathematician|computer|programmer|astronomer|physician|economist|psychologist)\b/],
  ["w", /\b(politician|president|prime minister|king|queen|monarch|emperor|leader|diplomat|activist|general|ruler|dictator|pope|cardinal|archbishop|princess|prince|chancellor|statesman|revolutionary|military)\b/],
  ["o", /\b(business\w*|entrepreneur|writer|author|novelist|poet|artist|painter|sculptor|photographer|philosopher|journalist|model|designer|architect|chef|magnate|executive|cartoonist|founder)\b/],
];
const personCat = (desc) => { const t = fold(desc || ""); for (const [c, re] of PEOPLE_RULES) if (re.test(t)) return c; return "w"; };

// ---------- picture credit for a Wikimedia thumbnail ----------
function credit(url) {
  const m = url && url.match(/\/wikipedia\/(commons|en)\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)\//) ||
    url && url.match(/\/wikipedia\/(commons|en)\/[0-9a-f]\/[0-9a-f]{2}\/([^/?]+)/);
  if (!m) return undefined;
  return m[1] === "commons" ? { page: `https://commons.wikimedia.org/wiki/File:${m[2]}`, site: "Wikimedia Commons", src: url }
    : { page: `https://en.wikipedia.org/wiki/File:${m[2]}`, site: "Wikipedia", src: url };
}

// ---------- On This Day page details (description, extract) from the raw cache ----------
function otdPages() {
  const map = new Map();
  const dir = path.join(RAW, "onthisday");
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const feed = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    for (const k of ["events", "births", "deaths"]) for (const e of feed[k] || []) {
      const p = (e.pages || [])[0];
      if (p?.wikibase_item && !map.has(p.wikibase_item)) map.set(p.wikibase_item, { description: p.description || "", extract: p.extract || "" });
    }
  }
  return map;
}

// ---------- Wikidata sitelink counts, cached ----------
async function sitelinks(ids) {
  const file = path.join(RAW, "wikidata/sitelinks.json");
  const have = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const missing = [...new Set(ids)].filter((q) => !(q in have)).sort();
  if (missing.length && OFFLINE) throw new Error(`${missing.length} Wikidata ids not cached and --offline was given`);
  if (missing.length) console.log(`  Wikidata: fetching sitelink counts for ${missing.length} people`);
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&props=sitelinks&format=json&ids=${batch.join("|")}`;
    for (let t = 0; ; t++) {
      const r = await fetch(url, { headers: { "User-Agent": UA } });
      const retry = r.status === 429 || r.status >= 500 || r.headers.get("retry-after");
      const j = r.ok ? await r.json() : null;
      if (j?.entities) {
        for (const q of batch) have[q] = Object.keys(j.entities[q]?.sitelinks || {}).filter((k) => k.endsWith("wiki")).length;
        break;
      }
      if (!retry && !(j?.error?.code === "maxlag") || t > 7) throw new Error(`Wikidata ${r.status} ${JSON.stringify(j?.error || "")}`);
      await sleep((Number(r.headers.get("retry-after")) || 2 ** t) * 1000);
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(have));
    await sleep(500);
    if ((i / 50) % 40 === 39) console.log(`  Wikidata: ${i + 50} done`);
  }
  return have;
}

// ---------- English Wikipedia page views for 2025, cached ----------
async function pageviews(titles) {
  const file = path.join(RAW, "wikidata/pageviews-2025.json");
  const have = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const missing = [...new Set(titles)].filter((t) => !(t in have)).sort();
  if (missing.length && OFFLINE) throw new Error(`${missing.length} page-view counts not cached and --offline was given`);
  if (missing.length) console.log(`  Wikimedia: fetching 2025 page views for ${missing.length} articles`);
  let n = 0;
  for (const t of missing) {
    const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(t.replace(/ /g, "_"))}/monthly/2025010100/2025123100`;
    for (let k = 0; ; k++) {
      const r = await fetch(url, { headers: { "User-Agent": UA } });
      if (r.ok) { have[t] = (await r.json()).items.reduce((s, i) => s + i.views, 0); break; }
      if (r.status === 404) { have[t] = 0; break; }
      if (k > 7) throw new Error(`page views ${r.status} for ${t}`);
      await sleep((Number(r.headers.get("retry-after")) || 2 ** k) * 1000);
    }
    if (++n % 25 === 0) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(have)); }
    if (n % 100 === 0) console.log(`  page views: ${n} done`);
    await sleep(200);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(have));
  return have;
}

// ---------- main ----------
const curated = read("data/events.json");
const timeline = read("data/timeline.json").filter((e) => e.year <= 1989);
const pages = otdPages();
say(`Tunnel build: ${curated.length} curated events, ${timeline.length} pipeline entries for 1980-1989`);

const kindOf = (e) => e.category === "b" ? "birth" : e.category === "x" ? "death"
  : e.sources.some((s) => SRC[s.name] === "billboard-hot100") ? "song" : "event";
const personName = (e) => e.title.replace(/^(Born|Died): /, "");
const toSources = (e) => e.sources.map((s) => ({ src: SRC[s.name] || s.name, ref: s.url }));

// curated index, for duplicate checks
const cur = curated.map((c) => ({ c, day: dayNo(c.date), wiki: (c.more?.url || "").toLowerCase(), kw: keyWords(`${c.title} ${c.text || ""} ${c.summary || ""}`),
  blob: " " + words(`${c.title} ${c.text || ""} ${c.summary || ""} ${wikiTitle(c.more?.url) || ""}`).join(" ") + " " }));
const near = (d, k) => cur.filter((x) => Math.abs(x.day - d) <= k);
function matchCurated(e, kind) {
  const d = dayNo(e.date), w = (e.wikipedia || "").toLowerCase();
  if (kind === "song") {
    const song = e.summary.match(/^"(.+?)" by /)?.[1] || "";
    const sw = words(song).join(" ");
    return sw.length > 3 && near(d, 60).find((x) => x.c.cat === "m" && x.blob.includes(" " + sw + " "));
  }
  if (kind === "birth" || kind === "death") {
    const n = words(personName(e)).join(" ");
    return near(d, 4).find((x) => (w && x.wiki === w) || (n.split(" ").length >= 2 && x.blob.includes(" " + n + " ")));
  }
  if (w) { const hit = near(d, 2).find((x) => x.wiki === w); if (hit) return hit; }
  const A = keyWords(e.summary);
  return near(d, 1).find((x) => {
    let s = 0; for (const t of A) if (x.kw.has(t)) s++;
    const small = Math.min(A.size, x.kw.size);
    return small && s >= Math.min(4, small) && s / small >= 0.45;
  });
}

const out = curated.map((c) => ({ ...c, sources: [...c.sources] }));
const outById = new Map(out.map((o) => [o.id, o]));
const used = new Set(out.map((o) => o.id));
const uid = (base) => { let id = base, n = 2; while (used.has(id)) id = `${base}-${n++}`; used.add(id); return id; };
const stats = { event: 0, song: 0, dupEvent: 0, dupSong: 0, dupPerson: 0, notableDeaths: 0, notableBirths: 0, rollups: 0, people: 0 };
const dupLog = [];
function addSourcesTo(o, e) {
  for (const s of toSources(e)) if (!o.sources.some((x) => x.src === s.src && x.ref === s.ref)) o.sources.push(s);
}
function record(e, kind, fields) {
  const src = toSources(e)[0].src;
  const o = { id: uid(`${e.date}-${slug(fields.title)}`), date: e.date, precision: e.precision, cat: fields.cat, title: fields.title,
    text: fields.text, summary: e.summary, timeline: "1980s", sources: toSources(e),
    prov: Object.fromEntries(["date", "cat", "title", "text", "summary", "more", "image"].map((f) => [f, src])), history: [], media: [] };
  if (fields.more) o.more = fields.more;
  if (e.image) { o.image = e.image; const cr = credit(e.image); if (cr) o.imageCredit = cr; }
  return o;
}

// events and songs
for (const e of timeline) {
  const kind = kindOf(e);
  if (kind !== "event" && kind !== "song") continue;
  const hit = matchCurated(e, kind);
  if (hit) { addSourcesTo(outById.get(hit.c.id), e); stats[kind === "song" ? "dupSong" : "dupEvent"]++; dupLog.push(`${hit.c.date} ${hit.c.title}  <=  ${e.date} ${e.title}`); continue; }
  if (kind === "song") {
    const [, song, artist] = e.summary.match(/^"(.+?)" by (.+?) (?:reaches|returns to) No\. 1/) || [];
    out.push(record(e, kind, { cat: "m", title: `No. 1: "${song}", ${artist}`, text: e.summary,
      more: { label: `Wikipedia: Billboard Hot 100 number ones of ${e.year}`, url: `https://en.wikipedia.org/wiki/List_of_Billboard_Hot_100_number_ones_of_${e.year}` } }));
  } else {
    const yr = e.sources.find((s) => SRC[s.name] === "slashyear");
    const more = e.wikipedia ? { label: `Wikipedia: ${wikiTitle(e.wikipedia)}`, url: e.wikipedia }
      : yr ? { label: `Wikipedia: ${e.year}`, url: yr.url } : undefined;
    out.push(record(e, kind, { cat: e.category, title: headline(e.summary), text: e.summary, more }));
  }
  stats[kind]++;
}

// people: rank, pick the notable ones, roll up the rest by month
const people = timeline.filter((e) => e.category === "b" || e.category === "x");
const links = await sitelinks(people.filter((e) => e.wikidata).map((e) => e.wikidata));
const rank = (e) => (e.wikidata ? links[e.wikidata] || 0 : 0);
// Shortlist by language editions, then order the shortlist by English Wikipedia page views in 2025: sitelink counts
// alone favour a few people with many stub articles.
const SHORT = 300;
const shortlist = (cat) => people.filter((e) => e.category === cat && e.precision === "day" && e.wikidata && e.wikipedia)
  .sort((a, b) => rank(b) - rank(a) || a.date.localeCompare(b.date)).slice(0, SHORT);
const views = await pageviews([...shortlist("x"), ...shortlist("b")].map((e) => wikiTitle(e.wikipedia)));
const pv = (e) => views[wikiTitle(e.wikipedia)] || 0;
const pick = (cat, n) => shortlist(cat).sort((a, b) => pv(b) - pv(a) || rank(b) - rank(a) || a.date.localeCompare(b.date)).slice(0, n);
const notable = new Set();
for (const [cat, n] of [["x", N_DEATHS], ["b", N_BIRTHS]]) for (const e of pick(cat, n)) {
  const kind = cat === "x" ? "death" : "birth";
  const hit = matchCurated(e, kind);
  notable.add(e);
  if (hit) { addSourcesTo(outById.get(hit.c.id), e); stats.dupPerson++; dupLog.push(`${hit.c.date} ${hit.c.title}  <=  ${e.date} ${e.title}`); continue; }
  const name = personName(e), info = pages.get(e.wikidata) || {};
  const extract = (info.extract || "").split(/(?<=\.)\s+/).slice(0, 2).join(" ");
  const o = record(e, kind, { cat: personCat(info.description || e.summary), title: `${name} ${kind === "death" ? "dies" : "is born"}`,
    text: [e.summary.replace(/\.?$/, "."), extract].filter(Boolean).join(" "),
    more: e.wikipedia ? { label: `Wikipedia: ${wikiTitle(e.wikipedia)}`, url: e.wikipedia } : undefined });
  o.person = { kind, sitelinks: rank(e), views2025: pv(e) };
  out.push(o);
  stats[kind === "death" ? "notableDeaths" : "notableBirths"]++;
}
const byMonth = new Map();
for (const e of people) {
  const key = `${e.date.slice(0, 7)}|${e.category}`;
  (byMonth.get(key) || byMonth.set(key, []).get(key)).push(e);
}
const peopleOut = {};
for (const [key, list] of [...byMonth].sort(([a], [b]) => a.localeCompare(b))) {
  const [ym, cat] = key.split("|");
  if (ym.length !== 7) continue; // year-only people stay out of the monthly roll-ups
  list.sort((a, b) => rank(b) - rank(a) || a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  const [y, m] = ym.split("-").map(Number), born = cat === "b";
  const rid = `${ym}-${born ? "born" : "died"}-this-month`;
  peopleOut[rid] = list.map((e) => {
    const name = personName(e), note = e.summary.replace(/^[^,]*,\s*/, "").replace(/\s*\((born|died|d\.|b\.) [^)]*\)\s*$/, "");
    const p = { n: name, d: e.date.length === 10 ? Number(e.date.slice(8)) : 0 };
    if (note && note !== e.summary) p.t = note;
    if (e.wikipedia) p.w = wikiTitle(e.wikipedia);
    return p;
  });
  const top = list.slice(0, 3).map(personName);
  const pic = list.find((e) => e.image);
  const o = { id: rid, date: ym, precision: "month", cat, title: `${born ? "Born" : "Died"} in ${MONL[m - 1]} ${y}`,
    text: `${list.length} ${list.length === 1 ? "person" : "people"} with a Wikipedia article ${born ? "were born" : "died"} this month, ` +
      `among them ${top.length > 1 ? top.slice(0, -1).join(", ") + " and " + top.at(-1) : top[0]}.`,
    summary: `${born ? "Births" : "Deaths"}, ${MONL[m - 1]} ${y}`, timeline: "1980s",
    sources: [...new Set(list.flatMap((e) => toSources(e).map((s) => s.src)))].sort().map((src) => ({ src })),
    prov: { date: "wikipedia-otd", cat: "wikipedia-otd", title: "wikipedia-otd", text: "wikipedia-otd", summary: "wikipedia-otd" },
    history: [], media: [], rollup: { kind: born ? "birth" : "death", count: list.length } };
  if (pic) { o.image = pic.image; const cr = credit(pic.image); if (cr) o.imageCredit = cr; }
  out.push(o);
  used.add(rid);
  stats.rollups++; stats.people += list.length;
}

out.sort((a, b) => dayNo(a.date) - dayNo(b.date) || a.id.localeCompare(b.id));
fs.writeFileSync(path.join(ROOT, "data/tunnel.json"), "[\n" + out.map((o) => JSON.stringify(o)).join(",\n") + "\n]\n");
fs.writeFileSync(path.join(ROOT, "data/people.json"), JSON.stringify(peopleOut) + "\n");

// the page reads source names from data/sources.json; add the pipeline's sources once (other versions ignore them)
const sources = read("data/sources.json");
let changed = false;
for (const s of NEW_SOURCES) {
  const n = out.filter((o) => o.sources.some((x) => x.src === s.id)).length;
  const old = sources.find((x) => x.id === s.id);
  if (!old) { sources.push({ ...s, added: new Date().toISOString().slice(0, 10), events: n }); changed = true; }
  else if (old.events !== n) { old.events = n; changed = true; }
}
if (changed) fs.writeFileSync(path.join(ROOT, "data/sources.json"), JSON.stringify(sources, null, 1) + "\n");

say(`  new events ${stats.event}, new Billboard #1s ${stats.song}`);
say(`  already in the curated store (sources added, no new card): ${stats.dupEvent} events, ${stats.dupSong} songs, ${stats.dupPerson} people`);
say(`  notable people as cards: ${stats.notableDeaths} deaths, ${stats.notableBirths} births`);
say(`  roll-up cards: ${stats.rollups}, holding ${stats.people} people (data/people.json)`);
say(`  data/tunnel.json: ${out.length} cards`);
say("");
say("Top notable deaths: " + pick("x", 15).map((e) => `${personName(e)} (${rank(e)} wikis, ${Math.round(pv(e) / 1000)}k views)`).join(", "));
say("Top notable births: " + pick("b", 15).map((e) => `${personName(e)} (${rank(e)} wikis, ${Math.round(pv(e) / 1000)}k views)`).join(", "));
const rep = path.join(ROOT, "reports/tunnel-build.txt");
fs.writeFileSync(rep, log.join("\n") + "\n\nMatched to curated events (curated  <=  pipeline):\n" + dupLog.map((s) => "  " + s).join("\n") + "\n");
