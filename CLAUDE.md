# Track Rush

This is the editable source for the live Sovereign release (version 8, commit `7e8a1e6bb047875a2f4267550809d5d2f6105eaa`). Start with the existing garage, tracks and driving physics when making changes.

## Run the game locally

Use Node.js 24.22.3 or newer in the 24.x line. From the directory containing this file, run:

```sh
npm run dev
```

Open the address printed in the terminal. The default is http://localhost:4173/. The launcher rebuilds the game at startup. After editing, stop it with Ctrl+C and run the same command again. These commands use Node's built-in modules and work without installing npm packages.

```sh
npm test
```

This rebuilds the Worker, checks that it serves every browser asset byte-for-byte, and exercises a player session and Ranked queue using a temporary database. The smoke test runs independently of the development server.

## Where to edit

| Feature | Source |
| --- | --- |
| Homepage, menus, layout | `client/index.html` and the CSS files in `client/` |
| Steering, grip, handling and track geometry | `client/js/core.js` |
| Courses, scenery and car models | `client/js/worlds.js` |
| Rendering | `client/js/render.js` |
| Race flow, Garage controls, rewards and editor interactions | `client/js/game.js` |
| Pack contents, rarity weights and coin transactions | `client/js/collection.js` and `client/js/economy.js` |
| Ranked UI, shared input simulation and placement rules | `client/js/ranked-*.js` and `ranked.mjs` |
| Track Studio, owner verification and Sovereign tuning | `studio.mjs` and `client/js/studio-ui.js` |
| Leaderboards, ghosts, and Party | `client/js/online.js`, `backend.js`, `ghost-link.js` and `ghost-hub.js` (all under `client/js/`) |
| Database | `schema.sql` for a new local DB, `drizzle/` for the hosted migration history |
| Online server: anti-cheat checks, names, likes, published tracks, links | `api/rush.js` (Vercel function), `server/verify.mjs`, `server/endless.mjs`, `server/firestore.mjs` |
| Build | `build-sim.mjs` generates `sim.mjs`; `build-worker.mjs` creates `dist/server/index.js`; `build-rush-server.mjs` generates `server/rush-game.mjs` (the online checker's copy of the physics, tracks and name filter) |

The game uses classic browser scripts loaded by `client/index.html`. The browser and server build share simulation code. Existing vehicle and cosmetic indices are stored in players' saves and replays. Ranked uses standardized handling; Sovereign belongs to the verified owner and has separate solo times. There are 24 campaign tracks and 32 pack items in this release.

## Local and hosted services

To test Sovereign on your own computer, launch with `npm run dev -- --owner`. In **Track Editor → Owner setup key**, enter the local key created in `.local/owner-key.txt`, then open **Garage → Car**. This key applies only to your local development database.

The local server runs the Ranked and Studio Worker with a development SQLite database. Two separate browser profiles can queue against one another. Prices, purchases, garage unlocks, and solo saves live in the player's browser. Party needs a host that supplies the live room API. Public leaderboard and shared ghost sync use an external backend in production. The local launcher isolates those external services.

The source contains the game's existing two public gallery seed tracks. Private owner credentials, live player records, browser saves, deployment tokens and database backups are outside this export.

## Publishing a deliberate update

Leaderboard times are checked by `api/rush.js`: the browser records each run's controls (rounded to 1/1000, `recordControls` in `game.js`), and the server drives the run again with the same physics. Runs recorded by older game copies must still replay, so `npm test` replays fixed browser runs (`tools/fixtures/recorded-runs.json`); if a physics change breaks them, older handling needs a new handling version instead. After editing `core.js`, `worlds.js` tracks, the name filter or Endless rules, run `node build-rush-server.mjs`.

To keep Firebase reads low, the server also keeps summary documents: `boards/{key}` holds the top 100 of each leaderboard and `boards/_gallery` holds the newest player tracks with their like counts and record holders. The game reads those (plus the player's own `scores/{id}`) instead of every player's document. A missing summary is made on first request (`GET /api/rush?op=board&key=…` or `?op=gallery`). `tools/memory-db.mjs` is the in-memory database the server tests use.

The Netlify configuration publishes `client/` directly and installs `netlify/functions/ranked.mjs` as a same-origin relay. The relay points to the existing Track Rush Worker. On Windows, `Publish-to-Netlify.cmd` signs in through the official Netlify CLI and publishes to the Netlify project you select. Local development and tests do not deploy anything.

For backend changes, build and deploy the Worker separately with its D1 binding named `DB` and applicable migrations. `.openai/hosting.json` identifies the original hosted project. A new host needs its own database and owner secret. `README.md` documents the owner hash format. The production Firebase web configuration in `client/js/backend.js` is public client configuration. A separate deployment can use its own Firebase project.
