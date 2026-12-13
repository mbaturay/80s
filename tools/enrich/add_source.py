#!/usr/bin/env python3
"""Add a new source's events to data/events.json (pattern for future timelines and sources).

Inputs: a text file of new events  date|cat|title|wikiTitle|description  and a JSON file of media looked up for them
  {title: {"wiki": canonical title or null, "img": thumbnail url or null, "file": file name, "yt": [id, video title] or null}}
plus --dupes: ids of existing events this source also covers (they get the source added to their provenance).
New events get the same shape as the enriched ones: summary, text, more, image (+imageCredit), media, sources, prov.
Run tools/fetch_images.py and tools/fetch_posters.py afterwards to make pictures and posters local.
"""
import argparse, json, re, unicodedata, datetime, urllib.parse
ap = argparse.ArgumentParser()
ap.add_argument("events"); ap.add_argument("media")
ap.add_argument("--source", required=True); ap.add_argument("--name", required=True); ap.add_argument("--url", required=True)
ap.add_argument("--quality", type=int, default=2); ap.add_argument("--timeline", default="1980s")
ap.add_argument("--dupes", default="")
a = ap.parse_args()
today = datetime.date.today().isoformat()
E = json.load(open("data/events.json")); S = json.load(open("data/sources.json")); M = json.load(open(a.media))
ids = {e["id"] for e in E}
def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")
def wurl(t): return "https://en.wikipedia.org/wiki/" + urllib.parse.quote(t.replace(" ", "_"), safe="()_,'-.")
added = 0
for line in open(a.events, encoding="utf-8"):
    if not line.strip(): continue
    date, cat, title, wiki, text = line.rstrip("\n").split("|")
    eid = date + "-" + slug(title)
    if eid in ids: continue
    m = M.get(title, {})
    e = {"id": eid, "date": date, "precision": "day" if len(date) == 10 else "month", "cat": cat, "title": title,
         "text": text, "timeline": a.timeline, "summary": text.split(". ")[0].rstrip(".") + ".",
         "sources": [{"src": a.source}], "prov": {"date": a.source, "cat": a.source, "title": a.source, "text": "rewind-editorial", "summary": "rewind-editorial"}}
    if m.get("wiki"):
        e["more"] = {"label": "Wikipedia: " + m["wiki"], "url": wurl(m["wiki"])}
        e["sources"].append({"src": "wikipedia", "ref": e["more"]["url"]}); e["prov"]["more"] = "wikipedia"
    else:
        q = wiki if wiki else title
        e["more"] = {"label": "Search Wikipedia", "url": "https://en.wikipedia.org/w/index.php?search=" + urllib.parse.quote(q)}
    if m.get("img"):
        e["image"] = m["img"]; e["prov"]["image"] = "wikipedia"
        commons = "/wikipedia/commons/" in m["img"]
        e["imageCredit"] = {"page": ("https://commons.wikimedia.org/wiki/File:" if commons else "https://en.wikipedia.org/wiki/File:") + urllib.parse.quote(m.get("file") or "", safe="()_,'-."),
                            "site": "Wikimedia Commons" if commons else "Wikipedia"}
    e["media"] = []
    if m.get("yt"):
        e["media"].append({"type": "youtube", "id": m["yt"][0], "title": m["yt"][1], "kind": "music" if cat == "m" else "video"})
        e["sources"].append({"src": "youtube"}); e["prov"]["media"] = "youtube"
    E.append(e); ids.add(eid); added += 1
dup = 0
for e in E:
    if e["id"] in a.dupes.split(","):
        if not any(s.get("src") == a.source for s in e.get("sources", [])):
            e.setdefault("sources", []).append({"src": a.source}); dup += 1
E.sort(key=lambda e: (e["date"], e["id"]))
if not any(s["id"] == a.source for s in S):
    S.append({"id": a.source, "name": a.name, "kind": "web", "url": a.url, "quality": a.quality, "added": today,
              "notes": "Month-by-month list of the year's events. New events were written up in our own words and enriched with Wikipedia and YouTube.", "events": 0})
for s in S:
    if s["id"] == a.source: s["events"] = sum(1 for e in E if any(x.get("src") == a.source for x in e.get("sources", [])))
with open("data/events.json", "w") as f: f.write("[\n" + ",\n".join(json.dumps(e, ensure_ascii=False) for e in E) + "\n]\n")
json.dump(S, open("data/sources.json", "w"), ensure_ascii=False, indent=1)
print("added", added, "dupes tagged", dup, "total", len(E))
