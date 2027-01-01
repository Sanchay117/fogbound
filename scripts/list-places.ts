// Writes scripts/raw/places.jsonl for `npx convex import`, from the place files the page already uses.
// For a fresh copy of the project: no need to download everything from Wikidata again.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tileAt } from "../shared/grid.ts";

type Row = [q: number, name: string, kind: string, lat: number, lon: number, roll: number, wiki: string | 0, fact?: string];
const at = (f: string) => new URL(f, import.meta.url);
const read = (f: string) => JSON.parse(readFileSync(at(`../public/places/${f}.json`), "utf8"));
const index: { total: number; tiles: [number, number][] } = read("index");
const places = index.tiles.flatMap(([tile]) => read(String(tile)) as Row[]);
if (places.length !== index.total) throw new Error(`Expected ${index.total} places, found ${places.length}.`);
mkdirSync(at("./raw/"), { recursive: true });
writeFileSync(at("./raw/places.jsonl"), places.map(([q, name, kind, lat, lon, roll, , fact]) => JSON.stringify({ q, tile: tileAt(lat, lon), name, kind, lat, lon, roll, wonder: !!fact })).join("\n"));
console.log(`${places.length} places written to scripts/raw/places.jsonl`);
