LIGHT TAG AR starter repository

Files:
- worker.js: Cloudflare Worker + Durable Object class.
- wrangler.jsonc: GAME_ROOM binding and SQLite migration.
- index.html: browser client with local camera preview and opt-in nearby matching.

This is a starter demo, not production-ready or unlimited scale. GPS coordinates are sent to the Worker for distance matching but are not sent to other players. Do not publish your home location; only play with people who knowingly opt in. Camera preview stays on the device.

Deploy the Worker using Wrangler with wrangler.jsonc so the Durable Object migration is applied. Host index.html separately on Cloudflare Pages over HTTPS. In the page, enter wss://YOUR-WORKER.workers.dev/ws.
