#!/usr/bin/env python3
"""One-off enrichment of the 1980s store (Dec 2026): richer text, a "more" link, pictures and YouTube media.

Inputs next to this script:
  media.tsv  index<TAB>wikipedia title<TAB>image (T:/U: = thumb./upload.wikimedia.org/wikipedia/)<TAB>youtube id<TAB>caption
  texts.txt  index|description
Rows follow the order of data/events.json as it was on 2026-12-13 (475 events).
Local pictures already in images/ are kept. Source-video timestamps are dropped from sources.
"""
import json, os, urllib.parse, datetime as dt
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, "..", "..")
ep, sp = os.path.join(ROOT, "data", "events.json"), os.path.join(ROOT, "data", "sources.json")
events, sources = json.load(open(ep)), json.load(open(sp))
assert len(events) == 475
media = [l.rstrip("\n").split("\t") for l in open(os.path.join(HERE, "media.tsv"), encoding="utf-8")]
texts = dict(l.rstrip("\n").split("|", 1) for l in open(os.path.join(HERE, "texts.txt"), encoding="utf-8"))
TODAY = dt.date.today().isoformat()

def img_url(s):
    if s.startswith("T:"): return "https://thumb.wikimedia.org/wikipedia/" + s[2:]
    if s.startswith("U:"): return "https://upload.wikimedia.org/wikipedia/" + s[2:]
    return s

def file_page(url):
    # .../wikipedia/<project>/thumb/a/ab/File.jpg/960px-File.jpg  or  .../wikipedia/<project>/a/ab/File.jpg
    p = url.split("/wikipedia/", 1)[1].split("/")
    proj = p[0]; rest = p[1:]
    name = rest[3] if rest[0] == "thumb" else rest[2]
    host = "commons.wikimedia.org" if proj == "commons" else f"{proj}.wikipedia.org"
    return f"https://{host}/wiki/File:{name}", proj

for i, e in enumerate(events):
    idx, wiki, img, yt, cap = media[i]
    assert int(idx) == i
    old_text = e.get("text", "")
    e["timeline"] = "1980s"
    e["summary"] = old_text
    e["text"] = texts[str(i)]
    e.setdefault("prov", {})
    e["prov"]["summary"] = e["prov"].get("text", "weird-history-80s")
    e["prov"]["text"] = "rewind-editorial"
    # sources: keep provenance, drop the source video's timestamps and transcript snippets
    srcs = []
    for s in e.get("sources", []):
        s = {k: v for k, v in s.items() if not (s["src"] == "weird-history-80s" and k in ("ref", "quote"))}
        srcs.append(s)
    if wiki:
        url = "https://en.wikipedia.org/wiki/" + urllib.parse.quote(wiki, safe="()_,.'!&-–:")
        e["more"] = {"label": "Wikipedia: " + wiki.replace("_", " "), "url": url}
        e["prov"]["more"] = "wikipedia"
        srcs.append({"src": "wikipedia", "ref": url})
    else:
        q = urllib.parse.quote_plus(f"{e['title']} {e['date'][:4]}")
        e["more"] = {"label": "Search Wikipedia", "url": f"https://en.wikipedia.org/w/index.php?search={q}"}
    if not e.get("image") and img:
        u = img_url(img); page, proj = file_page(u)
        e["image"] = u
        e["imageCredit"] = {"page": page, "site": "Wikimedia Commons" if proj == "commons" else "Wikipedia"}
        e["prov"]["image"] = "wikipedia"
        e["history"].append({"field": "image", "old": None, "from": None, "to": "wikipedia", "at": TODAY})
    e["media"] = []
    if yt:
        e["media"].append({"type": "youtube", "id": yt, "title": cap, "kind": "music" if e["cat"] == "m" else "video"})
        e["prov"]["media"] = "youtube"
        srcs.append({"src": "youtube", "ref": f"https://www.youtube.com/watch?v={yt}"})
    e["sources"] = srcs

for s in sources:
    if s["id"] == "weird-history-80s":
        s["notes"] = "Seed list of events (titles, dates, short summaries). Timestamps into the video are no longer kept."
new = [
 {"id": "wikipedia", "name": "Wikipedia (articles and pictures)", "kind": "web", "url": "https://en.wikipedia.org", "quality": 4,
  "added": TODAY, "notes": "Article linked as each event's \"more\" link; lead picture used where no local picture exists."},
 {"id": "rewind-editorial", "name": "Rewind editorial descriptions", "kind": "editorial", "url": "", "quality": 3,
  "added": TODAY, "notes": "Short descriptions written for Rewind from the linked Wikipedia articles."},
 {"id": "youtube", "name": "YouTube (embeddable videos and songs)", "kind": "video", "url": "https://www.youtube.com", "quality": 2,
  "added": TODAY, "notes": "One embeddable video per event where a fitting one exists: official music videos, trailers, news footage."},
]
ids = {s["id"] for s in sources}
sources += [s for s in new if s["id"] not in ids]
for s in sources:
    s["events"] = sum(1 for e in events if any(x["src"] == s["id"] for x in e["sources"]))

with open(ep, "w", encoding="utf-8") as f:
    f.write("[\n" + ",\n".join(json.dumps(e, ensure_ascii=False, separators=(",", ":")) for e in events) + "\n]\n")
json.dump(sources, open(sp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("events", len(events), "images", sum(1 for e in events if e.get("image")), "media", sum(1 for e in events if e["media"]),
      "wiki", sum(1 for e in events if e["more"]["label"].startswith("Wikipedia")))
