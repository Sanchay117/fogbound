// Checks every hand-written fact against its Wikipedia article, and gets the coordinates.
// Each line of wonders.txt ends with words the article has to contain.
// Ten articles to a request, so the whole list takes about 14 requests.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const here = (f: string) => new URL(f, import.meta.url);
const lines = readFileSync(here("./wonders.txt"), "utf8").trim().split("\n").map((l) => {
  const [title, kind, fact, ...must] = l.split("|");
  return { title, kind, fact, must };
});
const CACHE = here("./raw/wonder-articles.json");
type Article = { title: string; id?: string; lat?: number; lon?: number; text: string };
const have: Record<string, Article> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
const todo = lines.filter((w) => !have[w.title]).map((w) => w.title);
for (let i = 0; i < todo.length; i += 10) {
  const batch = todo.slice(i, i + 10);
  const u = "https://en.wikipedia.org/w/api.php?" + new URLSearchParams({
    action: "query", prop: "revisions|coordinates|pageprops", rvprop: "content", rvslots: "main", colimit: "50",
    ppprop: "wikibase_item", titles: batch.join("|"), redirects: "1", format: "json", formatversion: "2", maxlag: "5",
  });
  let r: Response | null = null;
  for (let tries = 0; tries < 5; tries++) {
    r = await fetch(u, { headers: { "User-Agent": "wonder-fact-checker/0.2", "Accept-Encoding": "gzip" } });
    if (r.ok) break;
    const s = Number(r.headers.get("retry-after")) || 15;
    console.log(`told to wait ${s} s (${r.status})`);
    await new Promise((f) => setTimeout(f, s * 1000));
  }
  if (!r?.ok) break;
  const q = ((await r.json()) as any).query ?? {};
  const to = new Map<string, string>();
  for (const x of [...(q.normalized ?? []), ...(q.redirects ?? [])]) to.set(x.from, x.to);
  for (const t of batch) {
    let end = t;
    for (let k = 0; k < 4 && to.has(end); k++) end = to.get(end)!;
    const p = (q.pages ?? []).find((x: any) => x.title === end);
    if (p?.revisions) have[t] = { title: p.title, id: p.pageprops?.wikibase_item, lat: p.coordinates?.[0]?.lat, lon: p.coordinates?.[0]?.lon, text: p.revisions[0].slots.main.content };
    else if (p?.missing) console.log("no such article:", t);
  }
  writeFileSync(CACHE, JSON.stringify(have));
  await new Promise((f) => setTimeout(f, 3000));
}
let missing = 0;
for (const w of lines) {
  const a = have[w.title];
  if (!a) { missing++; continue; }
  const lost = w.must.filter((m) => !new RegExp(m, "i").test(a.text));
  if (lost.length || a.lat === undefined) console.log(`${w.title} | ${a.lat === undefined ? "NO COORDS " : ""}not found: ${lost.join(" , ") || "-"}`);
}
console.log({ facts: lines.length, notFetched: missing });
