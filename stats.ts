// Per-step timings from a Gatling simulation.log, using the GST repo's decoder (read only, imported by path).
import { readFileSync } from "node:fs";
import { decodeGatlingLog } from "/Users/chokchaibisgood/Documents/GitHub/GST/application/load-tests/src/gatling-log.ts";
const log = decodeGatlingLog(readFileSync(process.argv[2]));
const by = new Map<string, { t: number[]; start: number; end: number }>();
for (const r of log.requests) {
  const e = by.get(r.name) ?? { t: [], start: Infinity, end: 0 };
  e.t.push(r.endMs - r.startMs); e.start = Math.min(e.start, r.startMs); e.end = Math.max(e.end, r.endMs);
  by.set(r.name, e);
}
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)];
console.log("step".padEnd(20), "tiles", "  p50", "  max", " step wall (ms)");
for (const [name, e] of by) console.log(name.padEnd(20), String(e.t.length).padStart(5), String(pct(e.t, 50)).padStart(5), String(Math.max(...e.t)).padStart(5), String(e.end - e.start).padStart(8));
