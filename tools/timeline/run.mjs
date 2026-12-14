#!/usr/bin/env node
// npm run timeline [-- --refresh | --offline]: all three steps, sharing the command-line flags.
await import("./build.mjs");   // sources -> data/timeline.json
await import("./tunnel.mjs");  // data/timeline.json + data/events.json -> data/tunnel.json, data/people.json
await import("./videos.mjs");  // YouTube videos for cards that have none (cached in data/raw/youtube/)
