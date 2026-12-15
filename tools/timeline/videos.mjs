#!/usr/bin/env node
// Step 3 of `npm run timeline`: give cards without a video a YouTube video, where a good one can be found.
//
// For every card in data/tunnel.json with no YouTube media (roll-ups and births skipped) it searches YouTube once,
// picks the best result by strict rules, checks the video can be embedded (oEmbed), and adds it to media[].
//   #1 songs         "<artist> <song> official video": title must contain the song and the artist (title or channel)
//   films            "<film> <year> trailer": title must contain the film and "trailer"
//   TV series        "<show> intro": title must contain the show and intro / opening / theme / trailer
//   video games      "<game> <year> commercial": title must contain the game and commercial / trailer / ad
//   songs (article)  as #1 songs, artist from the card text when known
//   deaths           "<name> dies <year>": title must contain the surname and a death word
//   other events     "<headline> <year>": at least two keywords shared with the card and an archive word or the year
// Lyric videos, covers, reactions, karaoke, Shorts and anything over 40 minutes are never picked.
// Search results and oEmbed checks are cached in data/raw/youtube/, so reruns (and --offline) cost nothing.
// Picks are listed in reports/videos.txt for review; tools/timeline/video-overrides.json can force or block a pick:
//   { "<card id>": "<11-char video id>" | null }

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIR = path.join(ROOT, "data/raw/youtube");
const OFFLINE = process.argv.includes("--offline");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ");
const norm = (s) => " " + fold(s).replace(/[^a-z0-9]+/g, " ").trim() + " ";
const STOP = new Set(("a an the of in on at to for and or is are was were be been by with from as its it his her their into over after " +
  "first new out up off that this which who has have had he she they them than then also during following becomes become became " +
  "no s us uk 1 2 3 one two three world").split(" "));
const keys = (s) => new Set(norm(s).trim().split(" ").filter((w) => w.length > 2 && !STOP.has(w) && !/^19\d\d$/.test(w)).map((w) => w.replace(/(?<=...)s$/, "")));
const BAD = /\b(lyrics?|lyric video|cover|reaction|reacts?|karaoke|instrumental|remix|tutorial|lesson|8d audio|slowed|sped up|nightcore|#shorts|shorts|tiktok|1 hour|10 hours|ai generated|minecraft|roblox|fortnite|asmr|coins?|banknotes?|stamps?|numismatic\w*|unboxing|recreat\w*|recreated|simulat\w*|iracing|codered\w*|gran turismo|game ?play|let.s play)\b/i;
const ARCHIVE = /\b(news|report|footage|archive|archival|broadcast|coverage|bbc|itn|cbs|nbc|abc|cnn|pbs|documentary|1980s?|198\d|live|tv|clip|retro|history|historic|vintage|newsreel|commercial|trailer|interview)\b/i;
const DEATH = /\b(dies|died|dead|death|funeral|obituary|tribute|killed|assassinat\w*|shot|murder\w*|memorial|passes away|passed away|rip)\b/i;

fs.mkdirSync(path.join(DIR, "search"), { recursive: true });
const jfile = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")); } catch { return d; } };
const OEMBED = jfile("oembed.json", {}), DESC = jfile("descriptions.json", {}), OVR = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, "tools/timeline/video-overrides.json"), "utf8")); } catch { return {}; } })();
const saveCaches = () => { fs.writeFileSync(path.join(DIR, "oembed.json"), JSON.stringify(OEMBED)); fs.writeFileSync(path.join(DIR, "descriptions.json"), JSON.stringify(DESC)); };

let fetches = 0;
async function search(q) {
  const f = path.join(DIR, "search", crypto.createHash("sha1").update(q).digest("hex").slice(0, 16) + ".json");
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8")).r;
  if (OFFLINE) return [];
  for (let t = 0; t < 5; t++) {
    try {
      await sleep(900 + Math.random() * 600); fetches++;
      const r = await fetch("https://www.youtube.com/results?hl=en&gl=US&search_query=" + encodeURIComponent(q), { headers: { "User-Agent": UA, "Accept-Language": "en-US,en" } });
      if (r.status === 429 || r.status >= 500) { await sleep(30000 * (t + 1)); continue; }
      const h = await r.text(), m = h.match(/var ytInitialData = (\{.*?\});<\/script>/s);
      if (!m) { await sleep(20000 * (t + 1)); continue; }
      const out = [];
      (function walk(o) {
        if (!o || typeof o !== "object" || out.length >= 12) return;
        if (o.videoRenderer) {
          const v = o.videoRenderer;
          out.push({ id: v.videoId, t: (v.title?.runs || []).map((x) => x.text).join(""), ch: v.ownerText?.runs?.[0]?.text || "",
            len: v.lengthText?.simpleText || "", live: !v.lengthText });
          return;
        }
        for (const k in o) walk(o[k]);
      })(JSON.parse(m[1]));
      if (!out.length && t < 2) { await sleep(5000); continue; } // an empty page is usually a hiccup: retry, and never cache it
      if (out.length) fs.writeFileSync(f, JSON.stringify({ q, r: out }));
      return out;
    } catch { await sleep(10000); }
  }
  return [];
}
async function embeddable(id) {
  if (id in OEMBED) return OEMBED[id];
  if (OFFLINE) return null;
  await sleep(150); fetches++;
  try {
    const r = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id), { headers: { "User-Agent": UA } });
    OEMBED[id] = r.status === 200 ? (await r.json()).title : false;
  } catch { return null; }
  return OEMBED[id];
}
async function descriptions(titles) {
  const need = [...new Set(titles)].filter((t) => !(t in DESC));
  if (OFFLINE) return;
  for (let i = 0; i < need.length; i += 50) {
    const part = need.slice(i, i + 50);
    const u = "https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=description&titles=" + encodeURIComponent(part.join("|"));
    let j = null;
    for (let t = 0; t < 8 && !j; t++) {
      const r = await fetch(u, { headers: { "User-Agent": "Rewind80sTimeline/1.0 (1980s timeline data pipeline)" } }); fetches++;
      if (r.ok) { try { j = await r.json(); } catch {} }
      if (!j) await sleep(Number(r.headers.get("retry-after")) * 1000 || 15000 * (t + 1));
    }
    if (!j) throw new Error("Wikipedia descriptions: still rate limited, try again later");
    const back = {};
    for (const x of j.query?.normalized || []) back[x.to] = x.from;
    for (const x of j.query?.redirects || []) back[x.to] = back[x.from] || x.from;
    for (const p of j.query?.pages || []) DESC[back[p.title] || p.title] = p.description || "";
    for (const t of part) if (!(t in DESC)) DESC[t] = "";
    saveCaches(); await sleep(1500);
  }
}
const secs = (s) => s.split(":").reduce((a, b) => a * 60 + Number(b), 0);
const has = (title, phrase) => norm(title).includes(norm(phrase));

// ---------- what to search for, and how to accept a result ----------
const wikiOf = (e) => { const u = e.more?.url || ""; return /\/wiki\//.test(u) ? decodeURIComponent(u.split("/wiki/")[1].split("#")[0]).replace(/_/g, " ") : null; };
function plan(e) {
  const y = e.date.slice(0, 4), w = wikiOf(e), d = (w && DESC[w]) || "", base = w ? w.replace(/\s*\([^)]*\)$/, "") : null;
  const bb = e.title.match(/^No\. 1: "(.+)", (.+)$/);
  if (bb) return song(bb[1], bb[2]);
  if (e.person) {
    if (e.person.kind !== "death") return null;
    const name = e.title.replace(/ dies$/, ""), last = name.split(" ").pop();
    return { kind: "death", q: `${name} dies ${y} news`, ok: (v) => has(v.t, last) && DEATH.test(v.t) };
  }
  if (base && (/\bfilm\b/i.test(d) || /\(film\)$/.test(w)))
    return { kind: "film", q: `${base} ${/\b(19\d\d)\b/.exec(d)?.[1] || ""} official trailer`.replace(/\s+/g, " "), ok: (v) => has(v.t, base) && /\btrailer|teaser\b/i.test(v.t) };
  if (base && /\b(television|tv) (series|program|programme|show|sitcom|drama|miniseries)|\bsitcom\b|\bsoap opera\b|\bgame show\b/i.test(d))
    return { kind: "tv", q: `${base} intro opening`, ok: (v) => has(v.t, base) && /\b(intro|opening|theme|title sequence|credits|trailer|promo)\b/i.test(v.t) };
  if (base && /\bvideo game\b/i.test(d))
    return { kind: "game", q: `${base} ${y} commercial`, ok: (v) => has(v.t, base) && /\b(commercial|trailer|advert|ad|tv spot|gameplay)\b/i.test(v.t) };
  if (base && /\bsong|single\b/i.test(d)) {
    const by = d.match(/by (.+?)$/i)?.[1]?.replace(/^(the )?(american|british|english|irish|scottish|canadian|australian|swedish|german)\s+(singer|band|rock band|group|musician|rapper|duo)\s*/i, "");
    return by ? song(base, by) : null;
  }
  return event(e, y, w);
}
function song(title, artist) {
  const main = artist.split(/\s+(?:and|&|featuring|feat\.?|with|x|duet)\s+|,\s*/i)[0].replace(/^the\s+/i, "");
  const t = title.replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+-\s+.*$/, "").trim();
  // any distinctive artist word counts ("Hall & Oates" for "Daryl Hall John Oates", "Steve Miller" for "The Steve Miller Band")
  const aw = norm(artist).trim().split(" ").filter((w) => w.length > 3 && !/^(band|with|duet|from|featuring|cocktail|orchestra)$/.test(w));
  const byArtist = (v) => has(v.t, main) || has(v.ch, main) || has(v.ch.replace(/vevo$/i, ""), main.replace(/\s+/g, "")) || aw.some((w) => has(v.t + " " + v.ch, w));
  return { kind: "song", music: true, q: `${main} ${t} official video`,
    ok: (v) => has(v.t, t) && byArtist(v) && !/\blive (at|in|on|from)\b|\(live\)|- live\b/i.test(v.t),
    rank: (v) => (/\bofficial\b/i.test(v.t) ? 2 : 0) + (/vevo|official|records/i.test(v.ch) || has(v.ch, main) ? 1 : 0) + (has(v.t, main) ? 1 : 0) };
}
// Generic words (offices, countries, the most-filmed leaders) never count toward a news match on their own.
const GENERIC = new Set(("president prime minister government united states state american soviet union ussr british britain kingdom " +
  "national international party leader people country announce announces sign signs kill kills killed jimmy carter ronald reagan " +
  "margaret thatcher city north south east west year years day news report").split(" ").map((w) => w.replace(/(?<=...)s$/, "")));
function event(e, y, w) {
  const sentence = ((e.text || e.title).split(/(?<=[a-z0-9)"'])\. /)[0] || e.title).replace(/^\d{1,2}: /, "");
  const k = new Set([...keys(sentence + " " + (w && !/^19\d\d$/.test(w) ? w : ""))].filter((x) => !GENERIC.has(x)));
  if (k.size < 2) return null;
  const q = `${sentence.slice(0, 110).replace(/\s+\S*$/, "")} ${y}`;
  const hits = (t) => { const vk = keys(t); let n = 0; for (const x of k) if (vk.has(x)) n++; return n; };
  // the video's own date must be this year: the year in its title, or an AP Archive "SYND d m yy" stamp; no other year
  const yearOk = (t) => {
    const synd = t.match(/\bSYND\s+\d{1,2}\s+\d{1,2}\s+(\d{2})\b/);
    if (synd) return synd[1] === y.slice(2);
    const ys = [...t.matchAll(/\b(1[89]\d\d|20\d\d)\b/g)].map((m) => m[1]);
    return ys.includes(y) && ys.every((x) => x === y);
  };
  return { kind: "event", q, ok: (v) => yearOk(v.t) && hits(v.t + " " + v.ch) >= Math.min(3, Math.max(2, Math.ceil(k.size * 0.35))),
    rank: (v) => hits(v.t) + (/\b(news|archive|footage|report)\b/i.test(v.t + " " + v.ch) ? 1 : 0) };
}

// ---------- run ----------
const file = path.join(ROOT, "data/tunnel.json");
const cards = JSON.parse(fs.readFileSync(file, "utf8"));
const todo = cards.filter((e) => !e.rollup && !(e.media || []).some((m) => m.type === "youtube")).slice(0, Number(process.env.VIDEO_LIMIT) || Infinity);
await descriptions(todo.map(wikiOf).filter(Boolean));
saveCaches();
const rep = [], count = {}, kinds = {};
let i = 0;
for (const e of todo) {
  if (++i % 100 === 0) { saveCaches(); console.log(`  videos: ${i}/${todo.length} cards, ${fetches} fetches`); }
  let pick = null, p = null;
  if (e.id in OVR) {
    if (OVR[e.id]) pick = { id: OVR[e.id], t: (await embeddable(OVR[e.id])) || e.title };
  } else {
    p = plan(e);
    if (!p) continue;
    kinds[p.kind] = (kinds[p.kind] || 0) + 1;
    const res = (await search(p.q)).filter((v) => v.id && !v.live && secs(v.len) >= 20 && secs(v.len) <= 2400 && !BAD.test(v.t) && p.ok(v));
    if (p.rank) res.sort((a, b) => p.rank(b) - p.rank(a));
    for (const v of res.slice(0, 3)) { const ok = await embeddable(v.id); if (ok) { pick = v; break; } }
  }
  if (!pick) continue;
  e.media = [...(e.media || []), { type: "youtube", id: pick.id, title: pick.t, kind: e.cat === "m" || p?.music ? "music" : "video" }];
  e.sources = [...(e.sources || []), { src: "youtube", ref: `https://www.youtube.com/watch?v=${pick.id}` }];
  e.prov = { ...(e.prov || {}), media: "youtube-search" };
  const k = p ? p.kind : "override"; count[k] = (count[k] || 0) + 1;
  rep.push(`${k.padEnd(6)} ${e.id}\n       ${e.title}\n    -> ${pick.id}  ${pick.t}${pick.ch ? "  [" + pick.ch + "]" : ""}`);
}
// hand-picked pictures: { "<card id>": { image, imageCredit } }
const PICS = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/timeline/picture-overrides.json"), "utf8"));
for (const e of cards) if (PICS[e.id]) Object.assign(e, PICS[e.id], { prov: { ...(e.prov || {}), image: "hand-picked" } });
// cards with a video but no picture show the video's thumbnail, kept as a local file in images/yt/
let thumbs = 0;
for (const e of cards) {
  const v = (e.media || []).find((m) => m.type === "youtube");
  if (!v || e.image || e.rollup) continue;
  const rel = `images/yt/${v.id}.jpg`, abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) {
    if (OFFLINE) continue;
    try {
      const r = await fetch(`https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`); fetches++;
      if (!r.ok) continue;
      fs.writeFileSync(abs, Buffer.from(await r.arrayBuffer()));
      await sleep(100);
    } catch { continue; }
  }
  e.image = rel; v.poster = rel; thumbs++;
  e.imageCredit = { page: `https://www.youtube.com/watch?v=${v.id}`, site: "YouTube", src: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` };
  e.prov = { ...(e.prov || {}), image: "youtube-thumbnail" };
}
console.log(`  pictures from video thumbnails: ${thumbs}`);
saveCaches();
fs.writeFileSync(file, "[\n" + cards.map((o) => JSON.stringify(o)).join(",\n") + "\n]\n");
const total = Object.values(count).reduce((a, b) => a + b, 0);
const sum = [`Videos: ${todo.length} cards had none, searched ${Object.entries(kinds).map(([k, v]) => `${v} ${k}`).join(", ")}`,
  `  added ${total}: ${Object.entries(count).map(([k, v]) => `${v} ${k}`).join(", ")}  (${fetches} fetches)`,
  `  cards with a video now: ${cards.filter((e) => (e.media || []).some((m) => m.type === "youtube")).length} of ${cards.length}`];
sum.forEach((s) => console.log(s));
fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "reports/videos.txt"), sum.join("\n") + "\n\n" + rep.join("\n") + "\n");
