#!/usr/bin/env python3
"""Build tools/enrich/hn<year>-media.json for the Historic Newspapers 1981-1989 events.

Inputs in tools/enrich/: hn1981.txt .. hn1989.txt (date|cat|title|wikiTitle|description),
hn-overrides.json (wikiTitle -> better article title, or null for none) and
hn-picks.json (row index across all nine files, in order -> YouTube video id).
Looks up the Wikipedia article, its lead picture and the video titles (needs web access).
Run from the repo root: python3 tools/enrich/hn_build.py
"""
import json, urllib.request, urllib.parse, os, time

D = "tools/enrich"
UA = "RewindTimeline/1.0 (personal timeline project; python-urllib)"
YEARS = range(1981, 1990)

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for n in range(8):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            if e.code == 429 and n < 7:
                time.sleep(int(e.headers.get("Retry-After") or 0) or 30 * (n + 1)); continue
            return e.code, b""
        except Exception:
            time.sleep(2)
    return 0, b""

ov = json.load(open(f"{D}/hn-overrides.json"))
picks = json.load(open(f"{D}/hn-picks.json"))
rows = []
for y in YEARS:
    for line in open(f"{D}/hn{y}.txt"):
        if line.strip():
            d, c, t, w, x = line.rstrip("\n").split("|")
            rows.append((y, t, ov[w] if w in ov else w))

titles = sorted({w for _, _, w in rows if w})
wk = {}
api = ("https://en.wikipedia.org/w/api.php?format=json&action=query&redirects=1&prop=pageimages"
       "&piprop=thumbnail|name&pithumbsize=500&pilicense=any&titles=")
for i in range(0, len(titles), 40):
    b = titles[i:i + 40]
    st, body = get(api + urllib.parse.quote("|".join(b))); time.sleep(1)
    if st != 200: raise SystemExit(f"Wikipedia batch {i // 40} failed: HTTP {st}")
    q = json.loads(body)["query"]
    norm = {n["from"]: n["to"] for n in q.get("normalized", [])}
    red = {n["from"]: n["to"] for n in q.get("redirects", [])}
    pages = {p["title"]: p for p in q["pages"].values()}
    for t in b:
        x = norm.get(t, t); x = red.get(x, x); p = pages.get(x)
        if p and "missing" not in p:
            wk[t] = (p["title"], (p.get("thumbnail") or {}).get("source"), p.get("pageimage"))
        else:
            wk[t] = None

yt = {}
for i, vid in picks.items():
    st, body = get("https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote("https://www.youtube.com/watch?v=" + vid))
    yt[int(i)] = [vid, json.loads(body)["title"]] if st == 200 else None

out = {y: {} for y in YEARS}
for i, (y, t, w) in enumerate(rows):
    m = wk.get(w) if w else None
    out[y][t] = {"wiki": m[0] if m else None, "img": m[1] if m else None, "file": m[2] if m else None, "yt": yt.get(i)}
for y in YEARS:
    json.dump(out[y], open(f"{D}/hn{y}-media.json", "w"), ensure_ascii=False, indent=0)
    v = out[y].values()
    print(y, len(out[y]), "wiki", sum(1 for m in v if m["wiki"]), "img", sum(1 for m in v if m["img"]), "yt", sum(1 for m in v if m["yt"]))
