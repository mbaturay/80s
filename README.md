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

## Timeline pipeline (data/timeline.json)
A re-runnable build that merges three outside sources into one file for 1980-1990:

    npm run timeline                 # fetches only what is missing from data/raw/
    npm run timeline -- --refresh    # fetch everything again
    npm run timeline -- --offline    # never fetch

Optional: `TIMELINE_CONTACT=you@example.com npm run timeline` adds a contact to the User-Agent sent to Wikimedia.

Sources (raw downloads cached in `data/raw/`, which git ignores):
1. slashyear bulk dump (`/dump/datapackage.json`, then `/dump/events.ndjson.gz`): sentences quoted from Wikipedia year
   articles. Its `section` sets the category; Births and Deaths become `b` and `x`.
2. Wikimedia On This Day (`/api/rest_v1/feed/onthisday/all/MM/DD`, all 366 days, about 1 request a second): events,
   births and deaths. Gives Wikidata ids, Wikipedia articles and pictures. Event categories come from keywords in the text.
3. Billboard Hot 100 (`data-out/hot-100-current.csv` from utdata/rwd-billboard-data), turned into #1 runs: consecutive
   chart weeks at #1 by the same song. A song that returns to #1 later gets a second entry.

Output entry: `{id, date ("YYYY" | "YYYY-MM" | "YYYY-MM-DD"), precision, year, category, title, summary, image?, wikidata?,
wikipedia?, sources: [{name, url}]}`. `category` uses the tunnel's codes (w m s p t c d o) plus `b` births and `x` deaths.
`data/timeline.sources.json` lists the sources, licenses and category names. `reports/timeline-build.txt` has the counts per
source, duplicates merged (with every merged pair), and the entries with only month or year precision.

Duplicates: first the same Wikidata id or Wikipedia article within the same kind (event, birth, death, song; events also need
the same date), then the same date plus a fuzzy title match. A merged entry keeps the sources of both.

Attribution: text, links and pictures from Wikipedia and Wikimedia (On This Day, and slashyear's quotes of Wikipedia) are
CC BY-SA 4.0. Credit Wikipedia contributors, link the article (each entry's `sources` url points at it), and share changes
under the same license. Pictures keep the license shown on their Wikimedia Commons file page.

### Step 2: the tunnel's file (data/tunnel.json, v5.8+)
`npm run timeline` then runs `tools/timeline/tunnel.mjs`, which writes what the page loads (1980-1989 only):
- `data/tunnel.json`: the curated store (`data/events.json`, never changed by the pipeline) plus the pipeline's events and
  Billboard #1s, in the same record shape. A pipeline entry that matches a curated event (same Wikipedia article within 2 days,
  or similar wording within a day; songs by title within 60 days) only adds its sources to that event.
- Births and deaths: the most notable people become normal cards in their field's category (shortlist of 300 by number of
  Wikipedia language editions, then ordered by 2025 English Wikipedia page views; 120 deaths and 60 births before duplicates).
  Everyone else is rolled up into one "Born in / Died in <month>" card per month (categories `b` and `x`, off by default).
- `data/people.json`: the names behind the roll-ups, loaded only when a roll-up opens or a search runs. Search finds them.
Older pages under versions/ keep reading `data/events.json`. Edit curated events with `tools/ingest.py` as before, then
rerun `npm run timeline -- --offline` to rebuild `data/tunnel.json`.

### Step 3: videos (v5.9+)
`tools/timeline/videos.mjs` then gives cards in `data/tunnel.json` that have no video a YouTube one, when a search finds a
match under strict rules: #1 songs get the official video, cards about a film get its trailer, TV series their intro,
deaths a news report, other events a clip whose title names the same year and shares at least two specific keywords.
Lyric videos, covers, reactions, Shorts and videos that cannot be embedded are never picked. Searches and checks are
cached in `data/raw/youtube/`, and every pick is listed in `reports/videos.txt` for review. To fix a pick, put
`{"<card id>": "<video id>"}` (or `null` to remove it) in `tools/timeline/video-overrides.json` and rerun with `--offline`.
Births and roll-up cards get no video.
Cards with a video but no picture use the video's thumbnail (`images/yt/`); `tools/timeline/picture-overrides.json` sets a
card's picture by hand.
