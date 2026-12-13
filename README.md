# 1980s time tunnel

A 3D page that flies from 1980 to 1989 through every event in the store, plus the store itself.

## Files
- `index.html` — the tunnel page (three.js r128). It reads the two data files below.
- `data/events.json` — the events, one per line. Each has `id`, `date`, `precision` (day, month or year), `cat`,
  `title`, `text`, `image` (null for now: photo placeholders), `prov` (which source set each field),
  `sources` (every source that reports it, with its ref) and `history` (replaced versions).
- `data/sources.json` — the sources, each with a `quality` from 1 (weak) to 5 (authoritative).
- `tools/ingest.py` — adds a new source and merges it.
- `reports/` — one report per ingest: added, upgraded, corroborated, conflicts.
- `inbox/` — drop new source files here.

Categories: w World & politics, m Music, s Film & TV, p Sports, t Science & tech, c Crime, d Disasters, o Business & oddities.

## Adding a source
    python3 tools/ingest.py inbox/wikipedia-1983.json --source wiki-1983 \
      --name "Wikipedia, 1983 in the United States" --kind web --url https://en.wikipedia.org/wiki/1983_in_the_United_States --quality 4
    python3 tools/ingest.py inbox/file.json --source wiki-1983 --dry-run   # preview first

Input: `.json` array of {date, cat, title, text, ref?, image?, match?}, `.csv` with those headers,
or `.txt` lines `date|cat|title|text|ref`. `match` forces a merge into an existing event id.

Merge rule: an incoming record matches an event by date (within ~45 days, wider for month or year dates)
and title-word overlap. A field is replaced only when the new source's quality is higher than the source
that set it (or the field is empty, or the new date is more exact at equal quality). The old value goes
into `history`. Unmatched records become new events. Then republish index.html + data/ to the artifact.

## Seed
475 events from Weird History, "Timeline: The 80s" (quality 2), ingested 2026-12-11.
Artifact: 1980s time tunnel (slug in project memory).

## Rewind v5: real content (2026-12-13)
Every event now carries real content; the page no longer links to the seed video or its timestamps.
Event fields added:
- `timeline`: which timeline the event belongs to ("1980s"). Timelines are listed in `data/timelines.json`,
  so new decades or themes can be added as more files and ingested with `tools/ingest.py --timeline <id>`.
- `summary`: the original one-line note; `text`: a 2-3 sentence description (shown as "What happened").
- `more`: `{label, url}`, usually the Wikipedia article (a Wikipedia search link when no article fits).
- `image`: a local file in images/ or a Wikimedia thumbnail URL; `imageCredit`: `{page, site}` file page for remote pictures.
- `media`: `[{type:"youtube", id, title, kind:"video"|"music"}]`, played in the side panel (youtube-nocookie embed,
  loaded only when Play is pressed, stopped when the panel closes or changes). All ids were checked to allow embedding.
Counts: 475 events, 413 pictures, 352 videos or songs, 470 Wikipedia articles.
Sources added: wikipedia (quality 4), rewind-editorial (3, the descriptions), youtube (2).
How it was built: tools/enrich/ (media.tsv, texts.txt, apply.py). apply.py has already been applied; do not run it again.

## Versions
- 0.01: fixed 45° slice per category, fixed time scale. Frozen copy in versions/0.01 and its own artifact ("1980s time tunnel 0.01").
- 0.1 (main artifact): visible categories share the full circle (cards glide when filters change); elastic time
  (0.6 units per day + 7 units per visible event, spread over ±2 days) so busy weeks stretch; cards placed nearest
  their slice centre without touching any card within 11 units of depth. Playback moves at constant depth speed,
  so time slows through busy stretches.
- 0.2 (artifact "1980s night drive 0.2", files in versions/0.2): a different design. Night drive down a neon highway; events are
  roadside billboards (DOM buttons scaled by a hand-rolled perspective, no WebGL), road and sky on 2D canvas, controls on a
  car dashboard (VFD date, radio-dial year tuner, preset keys for categories). Same layout rules as 0.1, applied to the arch of
  sky above the road. Fonts are shipped as files in fonts/ (Tilt Neon, Barlow Condensed, Barlow, Orbitron, DSEG14; all OFL).

Version naming (Murat): 0.01, 0.02, 0.03 ... continue the first tunnel idea; 0.2, 0.21, 0.22 ... continue the night-drive design.
Each kept version gets its own artifact and a frozen copy in versions/.

## Rewind v5.2 (2026-12-13)
The panel opens with the event's video at the top (its YouTube thumbnail and a Play button) instead of the still; several
videos get tabs. Thumbnails: tools/fetch_posters.py -> images/yt/<id>.jpg (media[].poster). Locally the video plays in the
panel; on claude.ai artifacts (iframes blocked, max 512 files) Play opens YouTube, pictures are renamed i/<n>.jpg and
posters are packed into 4 sprite sheets s/<n>.jpg (media[].sprite = {src,i,cols,rows}).
Online: https://claude.ai/artifact/8cLXLRXY5S5NaZ9nZUPvBn

## Rewind v6.0 (2026-12-13) — branch rewind-v6
Play a video and its card grows out of the tunnel into a big screen (about half the view, left of the panel) and plays
inside it; close (X or Esc) and it shrinks back into the card. Start it from the panel's play button, or click the
selected card again. Several videos get tabs on the screen. The card is WebGL, so the screen is a DOM box placed over
the card's projected rectangle (cardRect) and animated to tvTarget().
Older versions stay playable on the site under versions/<n>/ (they share data/ and images/ through <base href="../../">):
https://mbaturay.github.io/80s/versions/v5.4/
Murat (Dec 13) went back to v5.4 (video inside the article, full-screen button) as the line to continue from. v6.0 is
kept on branch rewind-v6 / tag rewind-v6.0 and on the site at https://mbaturay.github.io/80s/versions/v6.0/
