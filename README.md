# twmap tile load test (demo)

A small proof of concept: **one simulated user** opens a map on the twmap **dev** site, zooms and pans, and
we measure how fast the vector tiles come back. It shows the method we plan to use to load test GIS map
services. It is not a capacity test of twmap.

Built with [Gatling](https://gatling.io) (JavaScript SDK, Apache-2.0), the tool our other load tests already use.

## What it tests

The twmap layer tile endpoint (OGC API – Tiles):

```
GET {TWMAP_URL}/api/ogc/collections/{layerId}/tiles/WebMercatorQuad/{z}/{y}/{x}?v=…
```

Note the order: **y before x**.

Each request travels through the api gateway, then NATS, then the `data` service, which builds the tile live
in PostGIS (`ST_AsMVT`). The answer is a gzipped Mapbox Vector Tile, or `204` when the tile is empty.

The default layer is **แปลงที่ดินยะลา · POC**: 27,508 land parcels (polygons), uploaded as a file and stored in
PostGIS.

## How it works

1. **`prep.mjs`** (Node) signs in once and builds one map session: a list of moves (zoom level and map
   centre). For each move it works out which tiles a 1440×900 screen with 512 px tiles needs. It keeps only
   tiles the browser does not already have, the way a browser keeps tiles it loaded before. The result is
   written to `.local/session.json`.
2. **`src/tiles.gatling.js`** replays the session with one user. Each move's tiles go out together over at
   most 6 connections, like a browser.
   - **cold pass:** 3–5 s pause between moves. The server builds the tiles.
   - **warm pass:** the same tiles again with 0.5 s pauses, to see the gateway's tile cache.
3. **`stats.ts`** prints per-move timings from the Gatling log.

The session: open at z10, zoom in one level at a time to z18, pan, zoom back out, then zoom into a second
spot (z14 to z17). That is 146 tiles per pass. Edit `MOVES` in `prep.mjs` to change it.

## Setup

You need Node.js 26 and pnpm. The first Gatling run downloads Gatling's own bundle into `~/.gatling`.

```sh
pnpm install
cp .env.example .env    # then fill in TWMAP_USER and TWMAP_PASS
```

| Variable         | What it is                                                           |
| ---------------- | -------------------------------------------------------------------- |
| `TWMAP_URL`      | The site under test. **Dev only, never production.**                 |
| `TWMAP_USER`     | Test account email. Ask the team for the test account.               |
| `TWMAP_PASS`     | Its password                                                         |
| `TWMAP_LAYER_ID` | The layer to request tiles from (an OGC collection id)               |

If you change `TWMAP_LAYER_ID`, change `MOVES` too. The moves are coordinates inside the Yala layer, so on
another layer every tile comes back empty.

## Run

```sh
pnpm test                                   # sign in, build the session, run Gatling
node stats.ts target/gatling/<run>/simulation.log   # per-move timings
```

Gatling prints the path of its HTML report at the end: `target/gatling/<run>/index.html`.

`pnpm prep` and `pnpm gatling` run the two halves separately. The access token lasts **15 minutes**, so run
`prep` again if Gatling starts getting `401`.

## Reading the results

- **Look at each move's total time, not single tiles.** The `data` service builds only **2 tiles at a time**.
  After a zoom, tiles come back in pairs, so the last tile in line can show around 2 s even though building
  it took about 600 ms. A user sees the map fill in over the whole move.
- **Cold vs warm.** The gateway keeps a vector tile for **60 s**. A cache hit takes about 20 ms; a tile built
  in PostGIS takes 0.5–2 s. Always say which one a number is.
- **Leave more than 60 s between runs**, or the next "cold" pass is partly warm.
- **Very fast tiles (about 20 ms) on a cold pass** are most likely empty tiles (`204`) outside the layer.
- **Gatling's own HTTP cache is off on purpose** (`disableCaching()`). With it on, Gatling obeys
  `Cache-Control: max-age=300` and silently skips the warm pass.

### Example run, 2026-12-08 (one user, cold pass)

| Zoom             | Move total | Notes                                                         |
| ---------------- | ---------- | ------------------------------------------------------------- |
| z10–z11          | ~0.8 s     | The layer fits in 1–2 tiles; the rest are empty               |
| z12              | ~1.6 s     |                                                               |
| **z13–z15**      | 1.9–2.6 s  | **Slowest band:** every tile holds parcels with all fields    |
| z16–z17          | ~1.0 s     |                                                               |
| z18              | < 0.1 s    | Tiny tiles                                                    |

292 requests, 0 errors, 0 `429`s. On the replay, spot 1 was as slow as cold: its tiles were more than 60 s old,
past the gateway cache. Spot 2 came back in 12–25 ms.

## Rules on the shared dev site

- **One user, outside busy hours, or tell the team first.** Every tile anyone requests on dev waits for the
  same 2 slots, so a test slows colleagues' maps too. Postgres has been OOM-killed before by dense tiles at
  low zoom.
- **Read only.** The test only fetches tiles. Never edit the test account or any data.
- **Rate limits** are per user: tiles 800/s, sign-in 10 per minute. Don't sign in in a loop.
- **More users** (10 and up) are a separate decision. Agree the time and target with the team first.

## Secrets and personal data

- The account is only in `.env`, which git ignores. Never commit it or paste it anywhere.
- `.local/session.json` holds a **live access token** for up to 15 minutes after `prep`. It is git-ignored.
  Delete it when you are done: `rm .local/session.json`.
- The parcel layer contains owner names and title-deed numbers. Gatling does not save response bodies, and
  this project must never save tile contents or feature data.
- Reports in `target/` hold only move names and timings. They are git-ignored anyway.

## Limits of this demo

- It measures the **server**, not how fast the browser draws the map.
- It checks status codes (`200`/`204`), not tile contents. An empty or wrong tile still passes.
- It tests twmap's **live PostGIS tiles**. A service that serves tiles from a pre-built file (for example
  PMTiles) behaves differently: only `prep.mjs` (the requests it generates) would change. The method stays
  the same.

## Files

| File                   | Purpose                                                    |
| ---------------------- | ---------------------------------------------------------- |
| `prep.mjs`             | Sign in, compute the tiles for each move, write the session |
| `src/tiles.gatling.js` | The Gatling simulation (one user, cold and warm passes)    |
| `stats.ts`             | Per-move timings from `simulation.log`. It imports the log decoder from the GST `application` repo by an absolute path, so it needs that repo checked out (edit the path in its import) |
| `.env.example`         | The settings to copy into `.env`                           |
