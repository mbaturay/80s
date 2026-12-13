#!/usr/bin/env python3
"""Download every remote event picture into images/web/ and point the event at the local copy.

Needed because hosts such as claude.ai artifacts block remote images. Safe to rerun: events that
already have a local image are skipped. The original URL is kept in imageCredit.src.
Run from the repo root: python3 tools/fetch_images.py
"""
import json, os, sys, time, urllib.request, urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EV = os.path.join(ROOT, "data", "events.json")
OUT = os.path.join(ROOT, "images", "web")
UA = "RewindTimeline/1.0 (personal timeline project; python-urllib)"

def get(url):
    for i in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 503):
                time.sleep(5 * (i + 1)); continue
            raise
    raise RuntimeError("rate limited: " + url)

def main():
    events = json.load(open(EV))
    os.makedirs(OUT, exist_ok=True)
    ok = fail = skip = 0
    for e in events:
        u = e.get("image") or ""
        if not u.startswith("http"):
            skip += 1; continue
        ext = os.path.splitext(u.split("?")[0])[1].lower()
        ext = ext if ext in (".jpg", ".jpeg", ".png", ".gif", ".webp") else ".jpg"
        if ext == ".jpeg": ext = ".jpg"
        rel = "images/web/%s%s" % (e["id"], ext)
        path = os.path.join(ROOT, rel)
        try:
            if not os.path.exists(path) or os.path.getsize(path) == 0:
                data = get(u)
                with open(path, "wb") as f: f.write(data)
                time.sleep(0.3)
            e.setdefault("imageCredit", {})["src"] = u
            e["image"] = rel
            ok += 1
        except Exception as x:
            fail += 1
            print("FAILED", e["id"], u, x, file=sys.stderr)
    with open(EV, "w") as f:
        f.write("[\n" + ",\n".join(json.dumps(e, ensure_ascii=False) for e in events) + "\n]\n")
    print("downloaded/linked %d, failed %d, already local %d" % (ok, fail, skip))

if __name__ == "__main__":
    main()
