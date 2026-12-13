#!/usr/bin/env python3
"""Ingest a source into the 1980s time tunnel event store.

The store is two JSON files next to the page:
  data/sources.json  one record per source, with a quality score from 1 (weak) to 5 (authoritative)
  data/events.json   one record per event, each field tagged with the source it came from

Usage
  python3 tools/ingest.py FILE --source ID [--name NAME --kind KIND --url URL --quality N --notes TEXT]
                          [--dry-run] [--root DIR]

FILE can be
  .txt   pipe lines: date|cat|title|text[|ref]   (the original 6-field Weird History list also works:
         date|cat|title|text|key|seconds)
  .json  an array of objects with date, cat, title, text, and optional summary, ref, image, more
         ({"label", "url"}), media ([{"type": "youtube", "id", "title", "kind"}]), timeline, match
  .csv   the same fields as column headers

How merging works
  1. Each incoming record is matched to an existing event: by its explicit "match" id if it has one,
     otherwise by date (within a tolerance that depends on precision) plus title-word overlap.
  2. Matched: the source is added to the event's provenance list. Each field (date, cat, title, text,
     image) is replaced when the incoming source has a higher quality than the source that last set
     that field, or when the field is empty. Fields: date, cat, title, summary, text, image, more, media. A same-quality source can still sharpen a date from
     month or year precision to a day. Every replacement is kept in the event's history.
  3. Unmatched: a new event is added.
  4. A report of what was added, upgraded, corroborated and in conflict is written to reports/.
"""
import argparse, csv, datetime as dt, json, os, re, sys, unicodedata

CATS = {"w": "World & politics", "m": "Music", "s": "Film & TV", "p": "Sports",
        "t": "Science & tech", "c": "Crime", "d": "Disasters", "o": "Business & oddities"}
FIELDS = ["date", "cat", "title", "summary", "text", "image", "more", "media"]
STOP = set("a an the of in on at to for and or is are was were be by with from as its it his her their "
           "into over after first new us u s out up off".split())
TOL = {"day": 45, "month": 75, "year": 400}


def today():
    return dt.date.today().isoformat()


def parse_date(s):
    s = str(s).strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        return s, "day"
    if re.fullmatch(r"\d{4}-\d{2}", s):
        return s, "month"
    if re.fullmatch(r"\d{4}", s):
        return s, "year"
    raise ValueError(f"bad date {s!r}: use YYYY-MM-DD, YYYY-MM or YYYY")


def ordinal(d):
    p = [int(x) for x in d.split("-")]
    if len(p) == 1:
        p += [7, 1]
    elif len(p) == 2:
        p.append(15)
    return dt.date(*p).toordinal()


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def words(s):
    out = set()
    for w in re.findall(r"[a-z0-9]+", unicodedata.normalize("NFKD", s.lower())):
        if w in STOP or len(w) < 2:
            continue
        if len(w) > 4 and w.endswith("s"):
            w = w[:-1]
        out.add(w)
    return out


def similarity(a, b):
    A, B = words(a), words(b)
    if not A or not B:
        return 0.0
    return len(A & B) / min(len(A), len(B))


def read_records(path):
    ext = os.path.splitext(path)[1].lower()
    recs = []
    if ext == ".json":
        with open(path, encoding="utf-8") as f:
            recs = json.load(f)
    elif ext == ".csv":
        with open(path, encoding="utf-8", newline="") as f:
            recs = list(csv.DictReader(f))
    else:
        with open(path, encoding="utf-8") as f:
            for n, line in enumerate(f, 1):
                line = line.rstrip("\n")
                if not line.strip() or line.startswith("#"):
                    continue
                p = line.split("|")
                if len(p) == 6:  # original Weird History list: date|cat|title|text|key|seconds
                    recs.append({"date": p[0], "cat": p[1], "title": p[2], "text": p[3],
                                 "ref": f"t={p[5]}", "quote": p[4]})
                elif len(p) in (4, 5):
                    recs.append({"date": p[0], "cat": p[1], "title": p[2], "text": p[3],
                                 "ref": p[4] if len(p) == 5 else ""})
                else:
                    sys.exit(f"{path}:{n}: expected date|cat|title|text[|ref]")
    for r in recs:
        r["date"], r["precision"] = parse_date(r["date"])
        if r.get("cat") not in CATS:
            sys.exit(f"unknown category {r.get('cat')!r} in {r.get('title')!r}; use one of {', '.join(CATS)}")
    return recs


def load(path, default):
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return default


def dump_lines(path, items):
    """One record per line: diff-friendly and easy to read."""
    with open(path, "w", encoding="utf-8") as f:
        f.write("[\n" + ",\n".join(json.dumps(i, ensure_ascii=False, separators=(",", ":")) for i in items) + "\n]\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file")
    ap.add_argument("--source", required=True, help="short id, e.g. wiki-1983")
    ap.add_argument("--name"); ap.add_argument("--kind", default="web")
    ap.add_argument("--url", default=""); ap.add_argument("--notes", default="")
    ap.add_argument("--quality", type=int, choices=range(1, 6))
    ap.add_argument("--root", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    ap.add_argument("--timeline", default="1980s", help="timeline id for new events (see data/timelines.json)")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    sp, ep = os.path.join(a.root, "data", "sources.json"), os.path.join(a.root, "data", "events.json")
    sources, events = load(sp, []), load(ep, [])
    by_src = {s["id"]: s for s in sources}
    src = by_src.get(a.source)
    if not src:
        if not (a.name and a.quality):
            sys.exit("new source: give --name and --quality (1 weak ... 5 authoritative)")
        src = {"id": a.source, "name": a.name, "kind": a.kind, "url": a.url, "quality": a.quality,
               "added": today(), "notes": a.notes}
        sources.append(src); by_src[src["id"]] = src
    else:
        for k in ("name", "kind", "url", "notes"):
            if getattr(a, k) and k != "kind":
                src[k] = getattr(a, k)
        if a.quality:
            src["quality"] = a.quality
    q_new = src["quality"]
    qual = lambda sid: by_src.get(sid, {}).get("quality", 0)
    ids = {e["id"] for e in events}
    by_id = {e["id"]: e for e in events}
    touched = set()  # events created or matched in this run: one record each
    rep = {"added": [], "upgraded": [], "corroborated": [], "conflicts": []}

    for r in read_records(a.file):
        best, score = None, 0.0
        if r.get("match"):
            best = by_id.get(r["match"])
            if not best:
                sys.exit(f"match id {r['match']!r} not found")
        else:
            o, tol = ordinal(r["date"]), TOL[r["precision"]]
            for e in events:
                if e["id"] in touched:
                    continue
                if abs(ordinal(e["date"]) - o) > max(tol, TOL[e["precision"]]):
                    continue
                s = max(similarity(r["title"], e["title"]),
                        0.8 * similarity(r["title"] + " " + r.get("text", ""), e["title"] + " " + e["text"]))
                if s > score:
                    best, score = e, s
            if score < 0.6:
                best = None
        ref = {"src": src["id"]}
        if r.get("ref"): ref["ref"] = str(r["ref"])
        if r.get("quote"): ref["quote"] = r["quote"]

        if best is None:
            base = f"{r['date']}-{slug(r['title'])[:40]}".strip("-")
            eid, n = base, 2
            while eid in ids:
                eid, n = f"{base}-{n}", n + 1
            ids.add(eid)
            e = {"id": eid, "date": r["date"], "precision": r["precision"], "cat": r["cat"],
                 "title": r["title"], "summary": r.get("summary", ""), "text": r.get("text", ""),
                 "image": r.get("image") or None, "more": r.get("more") or None, "media": r.get("media") or [],
                 "timeline": r.get("timeline") or a.timeline,
                 "prov": {f: src["id"] for f in FIELDS if (r.get(f) or None) is not None},
                 "sources": [ref], "history": []}
            events.append(e); by_id[eid] = e; touched.add(eid)
            rep["added"].append(e["title"])
            continue

        e = best
        touched.add(e["id"])
        if not any(x["src"] == src["id"] for x in e["sources"]):
            e["sources"].append(ref)
        changed, was = [], e["title"]
        for f in FIELDS:
            v = r.get(f) or None
            if v is None or v == e.get(f):
                continue
            cur_q = qual(e["prov"].get(f)) if e.get(f) else -1
            sharper = f == "date" and q_new >= cur_q and \
                ["year", "month", "day"].index(r["precision"]) > ["year", "month", "day"].index(e["precision"])
            if q_new > cur_q or sharper:
                e["history"].append({"field": f, "old": e.get(f), "from": e["prov"].get(f),
                                     "to": src["id"], "at": today()})
                e[f] = v
                if f == "date":
                    e["precision"] = r["precision"]
                e["prov"][f] = src["id"]
                changed.append(f)
            elif f == "date" and abs(ordinal(v) - ordinal(e["date"])) > 1:
                rep["conflicts"].append(f"{e['title']}: {src['id']} says {v}, kept {e['date']} from {e['prov'].get('date')}")
        (rep["upgraded"] if changed else rep["corroborated"]).append(
            (f"{was} -> {e['title']}" if was != e["title"] else was) + (f" ({', '.join(changed)})" if changed else ""))

    events.sort(key=lambda e: (e["date"], e["id"]))
    for s in sources:
        s["events"] = sum(1 for e in events if any(x["src"] == s["id"] for x in e["sources"]))

    lines = [f"# Ingest {src['id']} ({src['name']}, quality {q_new}) on {today()}", ""]
    for k, v in rep.items():
        lines.append(f"## {k.capitalize()}: {len(v)}")
        lines += [f"- {x}" for x in v] + [""]
    text = "\n".join(lines)
    print(f"added {len(rep['added'])}, upgraded {len(rep['upgraded'])}, corroborated {len(rep['corroborated'])}, "
          f"conflicts {len(rep['conflicts'])}; store now holds {len(events)} events from {len(sources)} sources")
    if a.dry_run:
        print(text); return
    os.makedirs(os.path.join(a.root, "reports"), exist_ok=True)
    with open(os.path.join(a.root, "reports", f"{today()}-{src['id']}.md"), "w", encoding="utf-8") as f:
        f.write(text)
    with open(sp, "w", encoding="utf-8") as f:
        json.dump(sources, f, ensure_ascii=False, indent=1)
    dump_lines(ep, events)


if __name__ == "__main__":
    main()
