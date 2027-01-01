// Downloads candidate landing spots from Wikidata (CC0), one kind at a time and slowly.
// Raw answers are kept in scripts/raw/ so this never has to run twice.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
const KINDS: Record<string, string> = {
  volcano: "Q8072", stratovolcano: "Q169358", caldera: "Q159954", "impact crater": "Q55818",
  lake: "Q23397", "salt lake": "Q935277", lagoon: "Q187223", reservoir: "Q131681",
  island: "Q23442", atoll: "Q42523", archipelago: "Q33837", peninsula: "Q34763",
  glacier: "Q35666", fjord: "Q45776", desert: "Q8514", oasis: "Q43742",
  "river delta": "Q43197", canyon: "Q150784", "mountain range": "Q46831", plateau: "Q75520",
  "national park": "Q46169", "nature reserve": "Q179049", bay: "Q39594", cape: "Q185113",
  shipwreck: "Q852190", "ghost town": "Q74047", "abandoned village": "Q350895", lighthouse: "Q39715", castle: "Q23413",
  "archaeological site": "Q839954", waterfall: "Q34038", cave: "Q35509", "hot spring": "Q177380", monastery: "Q44613",
  observatory: "Q62832", pyramid: "Q12516", spaceport: "Q194188", ruins: "Q109607", fort: "Q1785071", palace: "Q16560",
  "research station": "Q195339", dam: "Q12323", bridge: "Q12280", "natural arch": "Q1322005", geyser: "Q83471", statue: "Q179700",
  prison: "Q40357", mosque: "Q32815", "buddhist temple": "Q5393308", "hindu temple": "Q842402", cathedral: "Q2977",
  "nuclear power plant": "Q134447", "amusement park": "Q194195", "ancient city": "Q15661340", "uninhabited island": "Q17468533",
  river: "Q4022", mountain: "Q8502", town: "Q3957", city: "Q515", mine: "Q820477", valley: "Q39816",
};
const dir = new URL("./raw/", import.meta.url);
mkdirSync(dir, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
for (const [kind, q] of Object.entries(KINDS)) {
  const file = new URL(`${kind.replaceAll(" ", "-")}.json`, dir);
  if (existsSync(file)) continue;
  const min = ["bridge", "castle", "waterfall", "dam", "palace", "statue", "cathedral", "monastery", "cave"].includes(kind) ? 5 : ["shipwreck", "ghost town", "abandoned village", "ruins", "fort", "hot spring", "natural arch", "archaeological site"].includes(kind) ? 2 : ["town", "city", "mountain", "river", "lake", "island"].includes(kind) ? 8 : 4;
  const sparql = `SELECT ?item ?n ?c ?l ?area ?title WHERE {
    ?item wdt:P31 wd:${q}; wdt:P625 ?c; wikibase:sitelinks ?n. FILTER(?n >= ${min})
    ?item rdfs:label ?l. FILTER(LANG(?l) = "en")
    OPTIONAL { ?item wdt:P2046 ?area }
    OPTIONAL { ?page schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title }
  } LIMIT 12000`;
  const res = await fetch("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(sparql), {
    headers: { "User-Agent": "landing-spots-builder/0.1", Accept: "application/sparql-results+json" },
  }).catch((e) => ({ ok: false, status: String(e) }) as any);
  if (!res.ok) {
    console.log(kind, "failed", res.status);
    if (res.status === 429) await sleep(Number(res.headers.get("retry-after") ?? 30) * 1000);
    await sleep(2000);
    continue;
  }
  const rows = ((await res.json()) as any).results.bindings.map((b: any) => {
    const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(b.c.value);
    return m && {
      id: b.item.value.split("/").pop(), name: b.l.value, lat: +(+m[2]).toFixed(4), lon: +(+m[1]).toFixed(4),
      links: +b.n.value, area: b.area ? +b.area.value : undefined, wiki: b.title?.value,
    };
  }).filter(Boolean);
  writeFileSync(file, JSON.stringify(rows));
  console.log(kind, rows.length);
  await sleep(1500);
}
console.log("done");
