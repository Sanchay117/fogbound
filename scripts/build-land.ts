// Works out which squares are land, from Natural Earth's public domain 1:50m land shapes.
// Antarctica is left out: the free satellite mosaic has no usable pictures there.
import { writeFileSync } from "node:fs";
import { CELLS, centre, colsInRow, rowOf, setBit } from "../shared/grid.ts";

const SRC = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson";
const geo = (await (await fetch(SRC)).json()) as any;
type Ring = [number, number][];
const polys: { box: number[]; rings: Ring[] }[] = [];
for (const f of geo.features) {
  const list: Ring[][] = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const rings of list) {
    const xs = rings[0].map((p) => p[0]);
    const ys = rings[0].map((p) => p[1]);
    polys.push({ rings, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  }
}
const inRing = (x: number, y: number, ring: Ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const isLand = (x: number, y: number) =>
  polys.some(
    ({ box, rings }) =>
      x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] &&
      inRing(x, y, rings[0]) && !rings.slice(1).some((h) => inRing(x, y, h)),
  );

const bits = new Uint8Array(Math.ceil(CELLS / 8));
let land = 0;
for (let c = 0; c < CELLS; c++) {
  const { lat, lon } = centre(c);
  if (lat < -60 || lat > 82) continue;
  const w = 360 / colsInRow(rowOf(c));
  let hits = 0;
  for (const dy of [-0.33, 0, 0.33]) for (const dx of [-0.33, 0, 0.33]) if (isLand(lon + dx * w, lat + dy)) hits++;
  if (hits >= 3) {
    setBit(bits, c);
    land++;
  }
}
writeFileSync(
  new URL("../shared/land.ts", import.meta.url),
  `// Made by scripts/build-land.ts from Natural Earth (public domain). Do not edit by hand.
export const LAND_SQUARES = ${land};
const packed = "${Buffer.from(bits).toString("base64")}";
export const LAND: Uint8Array = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
`,
);
console.log({ squares: CELLS, land });
