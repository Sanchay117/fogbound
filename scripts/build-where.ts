// Country shapes and well-known cities (both Natural Earth, public domain),
// for the border lines, the small globe and "how far is this from anywhere?".
import { writeFileSync } from "node:fs";
import { countryAt, type Country } from "../shared/shapes.ts";
const SRC = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson";
const geo = (await (await fetch(SRC)).json()) as any;
const r2 = (n: number) => Math.round(n * 100) / 100;
const thin = (ring: number[][]) => {
  const out: number[][] = [];
  for (const [x, y] of ring) {
    const l = out.at(-1);
    if (!l || Math.hypot(x - l[0], y - l[1]) > 0.13) out.push([r2(x), r2(y)]);
  }
  return out.length < 4 ? ring.map(([x, y]) => [r2(x), r2(y)]) : [...out.slice(0, -1), out[0]];
};
const NAMES: Record<string, string> = { "United States of America": "United States", "People's Republic of China": "China" };
const countries: Country[] = geo.features.map((f: any) => {
  const rings = (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).flatMap((p: number[][][]) => p.map(thin));
  const xs = rings.flat().map((p: number[]) => p[0]);
  const ys = rings.flat().map((p: number[]) => p[1]);
  const name = f.properties.NAME_EN ?? f.properties.NAME;
  return { name: NAMES[name] ?? name, at: [r2(f.properties.LABEL_X), r2(f.properties.LABEL_Y)], rank: f.properties.LABELRANK, rings, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
});
const towns = ((await (await fetch(SRC.replace("ne_50m_admin_0_countries", "ne_10m_populated_places_simple"))).json()) as any).features.map((f: any) => f.properties);
const cities = [];
const taken = new Set<string>();
for (const c of towns.sort((a: any, b: any) => a.scalerank - b.scalerank || b.pop_max - a.pop_max)) {
  const country = countryAt(countries, c.latitude, c.longitude)?.name;
  const spot = `${Math.round(c.latitude * 2)},${Math.round(c.longitude * 2)}`;
  if (c.scalerank > 7 || taken.has(spot) || /Station|Base/.test(c.name)) continue;
  taken.add(spot);
  cities.push([c.name.replace(/,\s+D\.C\.$/, ""), country ? countries.findIndex((x) => x.name === country) : -1, r2(c.latitude), r2(c.longitude)]);
}
const out = JSON.stringify({ countries, cities });
writeFileSync(new URL("../public/where.json", import.meta.url), out);
console.log(countries.length, "countries,", cities.length, "cities,", Math.round(out.length / 1024), "KB");
