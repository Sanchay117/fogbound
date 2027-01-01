// Wikidata also gives coordinates for places on the Moon, Mars and elsewhere. List them, so they can be left out.
import { writeFileSync } from "node:fs";
const ids = new Set<string>();
for (const q of ["Q55818", "Q8072", "Q159954", "Q150784", "Q75520", "Q8502", "Q46831", "Q39816", "Q169358", "Q185113", "Q23442"]) {
  const sparql = `SELECT ?item WHERE { ?item wdt:P31 wd:${q}; wdt:P376 ?b; wdt:P625 []. FILTER(?b != wd:Q2) }`;
  const res = await fetch("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(sparql), {
    headers: { "User-Agent": "landing-spots-builder/0.1", Accept: "application/sparql-results+json" },
  });
  if (!res.ok) { console.log(q, "failed", res.status); continue; }
  const rows = ((await res.json()) as any).results.bindings;
  rows.forEach((b: any) => ids.add(b.item.value.split("/").pop()));
  console.log(q, rows.length);
  await new Promise((r) => setTimeout(r, 1000));
}
writeFileSync(new URL("./offworld.json", import.meta.url), JSON.stringify([...ids]));
