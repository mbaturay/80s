#!/usr/bin/env node
// npm run timeline [-- --refresh | --offline]: both steps, sharing the command-line flags.
await import("./build.mjs");   // sources -> data/timeline.json
await import("./tunnel.mjs");  // data/timeline.json + data/events.json -> data/tunnel.json, data/people.json
