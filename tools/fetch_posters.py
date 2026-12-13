#!/usr/bin/env python3
"""Download each YouTube video's thumbnail into images/yt/<id>.jpg and set media[].poster to it,
so the panel shows the video's own frame even on hosts that block remote images. Safe to rerun.
Run from the repo root: python3 tools/fetch_posters.py
"""
import json, os, sys, time, urllib.request, urllib.error
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EV = os.path.join(ROOT, "data", "events.json")
OUT = os.path.join(ROOT, "images", "yt")
UA = "RewindTimeline/1.0 (personal timeline project; python-urllib)"
def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r: return r.read()
events = json.load(open(EV)); os.makedirs(OUT, exist_ok=True); ok = fail = 0
for e in events:
    for m in e.get("media", []):
        if m.get("type") != "youtube": continue
        rel = "images/yt/%s.jpg" % m["id"]; path = os.path.join(ROOT, rel)
        try:
            if not os.path.exists(path) or os.path.getsize(path) == 0:
                for size in ("hqdefault", "mqdefault", "default"):
                    try: data = get("https://i.ytimg.com/vi/%s/%s.jpg" % (m["id"], size)); break
                    except urllib.error.HTTPError: data = None
                if not data: raise RuntimeError("no thumbnail")
                open(path, "wb").write(data); time.sleep(0.1)
            m["poster"] = rel; ok += 1
        except Exception as x:
            fail += 1; print("FAILED", e["id"], m["id"], x, file=sys.stderr)
with open(EV, "w") as f:
    f.write("[\n" + ",\n".join(json.dumps(e, ensure_ascii=False) for e in events) + "\n]\n")
print("posters %d, failed %d" % (ok, fail))
