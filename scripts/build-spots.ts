// Picks the single best place to land in every square and writes public/spots.json.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cellAt, getBit } from "../shared/grid.ts";
import { LAND, LAND_SQUARES } from "../shared/land.ts";

type Raw = { id: string; name: string; lat: number; lon: number; links: number; area?: number };
// How much each kind tends to show from above, at ten metres to the dot.
const SHOWS: Record<string, number> = {
  "impact-crater": 4, atoll: 4, "salt-lake": 4, caldera: 3.5, "river-delta": 3.5, stratovolcano: 3.5, volcano: 3.2, glacier: 3,
  lagoon: 3, oasis: 3, fjord: 3, canyon: 3, desert: 2.6, archipelago: 2.6, island: 2.4, lake: 2.4, reservoir: 2.4, peninsula: 2.2,
  "mountain-range": 2, "national-park": 2, plateau: 1.8, cape: 1.8, bay: 1.8, valley: 1.6, mountain: 1.6, mine: 1.6, "nature-reserve": 1.4,
  river: 1.3, city: 1, town: 0.7,
};
const dir = new URL("./raw/", import.meta.url);
const offworld = new Set<string>(JSON.parse(readFileSync(new URL("./offworld.json", import.meta.url), "utf8")));
const best = new Map<number, { score: number; row: [number, number, number, string, string, 1?] }>();
for (const [lat, lon, zoom, name, kind] of JSON.parse(readFileSync(new URL("./stars.json", import.meta.url), "utf8")))
  best.set(cellAt(lat, lon), { score: Infinity, row: [lat, lon, zoom, name, kind, 1] });
for (const file of readdirSync(dir)) {
  const slug = file.replace(".json", "");
  for (const r of JSON.parse(readFileSync(new URL(file, dir), "utf8")) as Raw[]) {
    if (offworld.has(r.id) || r.lat < -60 || r.lat > 82 || /^Q\d+$/.test(r.name) || r.name.length > 46) continue;
    const cell = cellAt(r.lat, r.lon);
    if (!getBit(LAND, cell)) continue;
    const score = (SHOWS[slug] ?? 1) * Math.log2(2 + r.links);
    if (score <= (best.get(cell)?.score ?? 0)) continue;
    const across = Math.sqrt(Math.min(40000, Math.max(30, r.area ?? (slug === "city" ? 300 : 120))));
    const zoom = Math.log2((40075 * Math.cos((r.lat * Math.PI) / 180) * 520) / (across * 512));
    best.set(cell, { score, row: [r.lat, r.lon, +Math.min(11.4, Math.max(8.6, zoom)).toFixed(1), r.name, slug.replaceAll("-", " ")] });
  }
}
const kinds = [...new Set([...best.values()].map((b) => b.row[4]))];
const rows = [...best.values()].map(({ row: [a, b, z, n, k, s] }) => (s ? [a, b, z, n, kinds.indexOf(k), 1] : [a, b, z, n, kinds.indexOf(k)]));
writeFileSync(new URL("../public/spots.json", import.meta.url), JSON.stringify({ kinds, rows }));
const tallied: Record<string, number> = {};
for (const b of best.values()) tallied[b.row[4]] = (tallied[b.row[4]] ?? 0) + 1;
console.log({ squaresWithASpot: rows.length, landSquares: LAND_SQUARES, share: +(rows.length / LAND_SQUARES).toFixed(3) });
console.log(Object.entries(tallied).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, n]) => `${k} ${n}`).join(", "));
