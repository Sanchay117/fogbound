// The opening of every place's Wikipedia article, twenty at a time and slowly (about an hour for all).
// Used to drop places with the wrong article or nothing to say. Kept in scripts/raw/, safe to stop and restart.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const at = (f: string) => new URL(f, import.meta.url);
const OUT = at("./raw/intros.jsonl");
const done = new Set<number>();
if (existsSync(OUT)) for (const l of readFileSync(OUT, "utf8").split("\n")) if (l) done.add(JSON.parse(l).q);
const index = JSON.parse(readFileSync(at("../public/places/index.json"), "utf8"));
const todo: { q: number; title: string }[] = [];
for (const [t] of index.tiles) for (const r of JSON.parse(readFileSync(at(`../public/places/${t}.json`), "utf8"))) if (!done.has(r[0])) todo.push({ q: r[0], title: r[6] || r[1] });
todo.sort((a, b) => ((a.q * 7919) % 100003) - ((b.q * 7919) % 100003)); // mixed up, so a part of it is a fair sample
console.log(todo.length, "to fetch");
let pause = 2000;
for (let i = 0; i < todo.length; i += 20) {
  const batch = todo.slice(i, i + 20);
  const u = "https://en.wikipedia.org/w/api.php?" + new URLSearchParams({ action: "query", prop: "extracts|pageimages", exintro: "1", explaintext: "1", exlimit: "20", piprop: "name", pilimit: "20", titles: batch.map((b) => b.title).join("|"), redirects: "1", format: "json", formatversion: "2", maxlag: "5" });
  const r = await fetch(u, { headers: { "User-Agent": "place-intros/0.1", "Accept-Encoding": "gzip" }, signal: AbortSignal.timeout(30000) }).catch(() => null);
  const d = r?.ok ? ((await r.json()) as any) : null;
  if (!d?.query) {
    const s = Number(r?.headers.get("retry-after")) || 20;
    pause = Math.min(6000, pause + 500);
    await new Promise((f) => setTimeout(f, s * 1000));
    i -= 20;
    continue;
  }
  const to = new Map<string, string>([...(d.query.normalized ?? []), ...(d.query.redirects ?? [])].map((x: any) => [x.from, x.to]));
  let out = "";
  for (const { q, title } of batch) {
    let end = title;
    for (let k = 0; k < 4 && to.has(end); k++) end = to.get(end)!;
    const p = d.query.pages.find((x: any) => x.title === end);
    out += JSON.stringify({ q, asked: title, title: end, text: p?.extract ?? "", photo: p?.pageimage ?? "" }) + "\n";
  }
  appendFileSync(OUT, out);
  if (i % 2000 === 0) console.log(i, "pause", pause);
  await new Promise((f) => setTimeout(f, pause));
}
console.log("done");
