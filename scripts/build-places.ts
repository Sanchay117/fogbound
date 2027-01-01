// Turns the raw Wikidata downloads into the places people can find.
// Writes public/places/<tile>.json (ten-degree tiles, loaded as you go), public/places/index.json,
// and scripts/raw/places.jsonl for `npx convex import`, so the server can check every find.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { km, tileAt } from "../shared/grid.ts";

type Raw = { id: string; name: string; lat: number; lon: number; links: number; area?: number; wiki?: string };
// [how worth finding, smallest number of Wikipedias that must cover it, radius in km of fog a find rolls back]
const KINDS: Record<string, [number, number, number]> = {
  shipwreck: [5, 2, 7], "ghost-town": [5, 2, 7], "abandoned-village": [4.5, 2, 7], "impact-crater": [5, 4, 12], pyramid: [5, 4, 7], spaceport: [5, 4, 10],
  cave: [4, 5, 7], "hot-spring": [4, 2, 7], geyser: [5, 3, 7], "natural-arch": [4, 2, 7], "ancient-city": [4, 7, 8], ruins: [3.6, 3, 7], "archaeological-site": [3.4, 6, 7],
  lighthouse: [3.6, 4, 7], castle: [2.6, 10, 7], fort: [2.6, 4, 7], palace: [2.2, 12, 7], monastery: [3, 8, 7], observatory: [4, 4, 7], "research-station": [5, 4, 9],
  waterfall: [3.8, 5, 7], "uninhabited-island": [4, 4, 9], atoll: [4, 4, 14], volcano: [4, 5, 12], stratovolcano: [4, 5, 14], caldera: [4.4, 3, 14],
  "salt-lake": [4.4, 4, 18], "river-delta": [4, 3, 24], canyon: [3.8, 4, 12], oasis: [4.4, 4, 9], desert: [3, 5, 26], glacier: [3, 6, 12], lagoon: [3, 5, 12],
  fjord: [3, 5, 14], cape: [2.6, 6, 8], plateau: [2.4, 6, 20], "national-park": [2.6, 8, 18], lake: [2.4, 12, 14], island: [2.4, 12, 12], mine: [3.8, 4, 8],
  dam: [2.4, 7, 8], bridge: [2, 14, 7], statue: [3.4, 6, 7], prison: [3.8, 5, 7], mosque: [1.8, 14, 7], "buddhist-temple": [2.4, 9, 7], "hindu-temple": [2.4, 9, 7],
  cathedral: [1.6, 18, 7], "nuclear-power-plant": [3.4, 6, 7], "amusement-park": [3, 9, 7], "mountain-range": [1.6, 14, 20], mountain: [2, 14, 9], peninsula: [1.8, 12, 16],
  archipelago: [2.6, 8, 16], bay: [1.6, 12, 14], reservoir: [1.8, 8, 12], "nature-reserve": [1.8, 6, 12], river: [1.2, 22, 9], valley: [1.8, 7, 12], town: [1, 24, 7], city: [1, 40, 9],
};
const at = (f: string) => new URL(f, import.meta.url);
const offworld = new Set<string>(JSON.parse(readFileSync(at("./offworld.json"), "utf8")));
type Place = { q: number; name: string; kind: string; lat: number; lon: number; roll: number; wiki: string; fact?: string; score: number };
const byId = new Map<number, Place>();
for (const file of readdirSync(at("./raw/"))) {
  const slug = file.replace(".json", "");
  const rule = KINDS[slug];
  if (!rule) continue;
  for (const r of JSON.parse(readFileSync(at("./raw/" + file), "utf8")) as Raw[]) {
    if (!r.wiki || r.links < rule[1] || offworld.has(r.id) || r.lat < -79 || r.lat > 82 || r.name.length > 52 || /^Q\d+$|[<>]/.test(r.name)) continue;
    const q = +r.id.slice(1);
    const score = rule[0] * Math.log2(2 + r.links);
    if ((byId.get(q)?.score ?? 0) >= score) continue;
    // A find rolls the fog back about as far as the thing itself reaches.
    const roll = Math.round(Math.min(45, Math.max(rule[2], r.area && r.area < 3e6 ? Math.sqrt(r.area) * 0.62 : 0)));
    byId.set(q, { q, name: r.name, kind: slug.replaceAll("-", " "), lat: r.lat, lon: r.lon, roll, wiki: r.wiki, score });
  }
}
// The hand-written ones, once their facts have been checked. These always stay.
const keep: Place[] = [];
let wonders = 0;
if (existsSync(at("./wonders.json")))
  for (const w of JSON.parse(readFileSync(at("./wonders.json"), "utf8"))) {
    const had = byId.get(w.q);
    byId.delete(w.q);
    keep.push({ q: w.q, name: w.name, kind: w.kind, lat: w.lat, lon: w.lon, roll: Math.max(w.roll ?? 0, had?.roll ?? 9), wiki: w.wiki, fact: w.fact, score: 1e6 });
    wonders++;
  }
// Thin out the crowded parts of the world: best first, nothing within 6 km of a better one, 14 to a one-degree box.
const near = new Map<string, Place[]>();
const box = (p: Place, dy = 0, dx = 0) => `${Math.floor(p.lat) + dy},${Math.floor(p.lon) + dx}`;
for (const p of keep) near.set(box(p), [...(near.get(box(p)) ?? []), p]);
for (const p of [...byId.values()].sort((a, b) => b.score - a.score)) {
  const mine = near.get(box(p)) ?? [];
  if (mine.length >= 14) continue;
  let crowded = false;
  for (let dy = -1; dy <= 1 && !crowded; dy++)
    for (let dx = -1; dx <= 1 && !crowded; dx++) crowded = (near.get(box(p, dy, dx)) ?? []).some((o) => km(p.lat, p.lon, o.lat, o.lon) < 6);
  if (crowded) continue;
  near.set(box(p), [...mine, p]);
  keep.push(p);
}
const tiles = new Map<number, Place[]>();
for (const p of keep) tiles.set(tileAt(p.lat, p.lon), [...(tiles.get(tileAt(p.lat, p.lon)) ?? []), p]);
rmSync(at("../public/places/"), { recursive: true, force: true });
mkdirSync(at("../public/places/"), { recursive: true });
const row = (p: Place) => [p.q, p.name, p.kind, p.lat, p.lon, p.roll, p.wiki === p.name ? 0 : p.wiki, ...(p.fact ? [p.fact] : [])];
for (const [t, list] of tiles) writeFileSync(at(`../public/places/${t}.json`), JSON.stringify(list.map(row)));
writeFileSync(at("../public/places/index.json"), JSON.stringify({ total: keep.length, tiles: [...tiles].map(([t, l]) => [t, l.length]), wonders: keep.filter((p) => p.fact).map(row) }));
writeFileSync(at("./raw/places.jsonl"), keep.map((p) => JSON.stringify({ q: p.q, tile: tileAt(p.lat, p.lon), name: p.name, kind: p.kind, lat: p.lat, lon: p.lon, roll: p.roll, wonder: !!p.fact })).join("\n"));
const tally: Record<string, number> = {};
for (const p of keep) tally[p.kind] = (tally[p.kind] ?? 0) + 1;
const sizes = [...tiles.values()].map((l) => JSON.stringify(l.map(row)).length).sort((a, b) => b - a);
console.log({ places: keep.length, wonders, tiles: tiles.size, biggestTileKB: Math.round(sizes[0] / 1024), middleTileKB: +(sizes[sizes.length >> 1] / 1024).toFixed(1) });
console.log(Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", "));
