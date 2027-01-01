// How many places each collection has. Run after build-places.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { setOf } from "../shared/collections.ts";
const at = (f: string) => new URL(f, import.meta.url);
const n: Record<string, number> = {};
for (const l of readFileSync(at("./raw/places.jsonl"), "utf8").split("\n")) if (l) { const s = setOf(JSON.parse(l).kind); n[s] = (n[s] ?? 0) + 1; }
writeFileSync(at("../shared/totals.ts"), `// Written by scripts/count-sets.ts.\nexport const TOTALS: Record<string, number> = ${JSON.stringify(n, null, 2)};\n`);
console.log(n);
