#!/bin/sh
# Run from the repo root after hn_build.py: adds one source per year.
set -e
while read y ids; do
  python3 tools/enrich/add_source.py tools/enrich/hn$y.txt tools/enrich/hn$y-media.json \
    --source historic-newspapers-$y --name "Historic Newspapers: A Year in History, timeline of $y events" \
    --url "https://www.historic-newspapers.com/en-ca/blogs/article/$y-timeline" --quality 2 --timeline 1980s --dupes "$ids"
done < tools/enrich/hn-dupes.txt
