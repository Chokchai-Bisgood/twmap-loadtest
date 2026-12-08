// Builds one map session for the Gatling run and logs in once.
// Writes .local/session.json: { baseUrl, cookie, steps: [{ name, tiles: [url...] }] }.
// Only the tiles a browser would newly fetch at each step are listed (it keeps what it already has).
import { mkdirSync, writeFileSync } from "node:fs";

// Settings come from .env (copy .env.example); nothing secret is written in this file.
process.loadEnvFile(".env");
const need = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is empty: set it in .env (see .env.example)`);
  return value;
};
const BASE = need("TWMAP_URL").replace(/\/+$/, "");
// The MOVES below are positions inside this layer's area; a different layer needs its own moves.
const LAYER = need("TWMAP_LAYER_ID");
const VIEW = { w: 1440, h: 900 }; // CSS px of the map
const TILE = 512; // MapLibre's vector tile size

// Map moves: [name, zoom, lon, lat]. Layer bbox 101.25–101.30 E, 6.51–6.58 N.
const MOVES = [
  // Spot 1, north-west part: open wide, zoom in one level at a time to z18, look around.
  ["open z10", 10, 101.276, 6.547],
  ["zoom z11", 11, 101.276, 6.547],
  ["zoom z12", 12, 101.275, 6.545],
  ["zoom z13", 13, 101.272, 6.548],
  ["zoom z14", 14, 101.27, 6.55],
  ["zoom z15", 15, 101.27, 6.555],
  ["zoom z16", 16, 101.268, 6.556],
  ["zoom z17", 17, 101.2675, 6.5565],
  ["zoom z18", 18, 101.2672, 6.5567],
  ["pan z18 east", 18, 101.2695, 6.5567],
  ["pan z18 north", 18, 101.2695, 6.5582],
  // Back out: a browser still holds these tiles (max-age 300), so most steps fetch nothing.
  ["zoom out z16", 16, 101.269, 6.557],
  ["zoom out z14", 14, 101.27, 6.553],
  ["zoom out z12", 12, 101.275, 6.545],
  // Spot 2, south-east part: a fresh area.
  ["s2 zoom z14", 14, 101.293, 6.522],
  ["s2 zoom z15", 15, 101.293, 6.522],
  ["s2 zoom z16", 16, 101.2935, 6.5215],
  ["s2 zoom z17", 17, 101.294, 6.521],
  ["s2 pan z17 west", 17, 101.2895, 6.521],
];

const toPx = (lon, lat, z) => {
  const size = TILE * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * size, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size];
};

function tilesInView(z, lon, lat) {
  const [cx, cy] = toPx(lon, lat, z);
  const out = [];
  for (let x = Math.floor((cx - VIEW.w / 2) / TILE); x <= Math.floor((cx + VIEW.w / 2) / TILE); x++)
    for (let y = Math.floor((cy - VIEW.h / 2) / TILE); y <= Math.floor((cy + VIEW.h / 2) / TILE); y++)
      out.push([z, x, y]);
  return out;
}

const login = await fetch(`${BASE}/api/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: need("TWMAP_USER"), password: need("TWMAP_PASS") }),
});
if (!login.ok) throw new Error(`login ${login.status}`);
const at = login.headers.getSetCookie().find((c) => c.startsWith("__Host-twmap_at="));
if (!at) throw new Error("no access-token cookie");
const cookie = at.split(";")[0];

// The tile template, with its ?v= cache buster, as the browser gets it.
const ts = await (await fetch(`${BASE}/api/ogc/collections/${LAYER}/tiles/WebMercatorQuad`, { headers: { cookie } })).json();
const template = ts.links.find((l) => l.rel === "item").href;

const seen = new Set();
const steps = MOVES.map(([name, z, lon, lat]) => {
  const fresh = tilesInView(z, lon, lat).filter(([tz, x, y]) => !seen.has(`${tz}/${x}/${y}`) && seen.add(`${tz}/${x}/${y}`));
  const tiles = fresh.map(([tz, x, y]) =>
    template.replace(BASE, "").replace("{tileMatrix}", tz).replace("{tileRow}", y).replace("{tileCol}", x),
  );
  return { name, tiles };
});

mkdirSync(".local", { recursive: true, mode: 0o700 });
writeFileSync(".local/session.json", JSON.stringify({ baseUrl: BASE, cookie, steps }, null, 2), { mode: 0o600 });
for (const s of steps) console.log(`${s.name.padEnd(14)} ${s.tiles.length} tiles`);
console.log(`total ${steps.reduce((n, s) => n + s.tiles.length, 0)} tiles; token valid ~15 min`);
