#!/bin/sh
# Build dist/ for hosts that block remote images and embedded players (claude.ai artifacts).
# Run tools/fetch_images.py first so every picture is a local file.
set -e
cd "$(dirname "$0")/.."
mkdir -p dist/data dist/images
sed 's/<html lang="en">/<html lang="en" data-noembed>/' index.html > dist/index.html
cp data/events.json data/sources.json data/timelines.json dist/data/
cp -R images/. dist/images/
tar -cf dist.tar dist
echo "built dist/ and dist.tar"
