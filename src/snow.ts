import { addProtocol } from "maplibre-gl";

// The satellite mosaic has thin dark outlines drawn across very bright snow, where its brightness
// overflowed. Snowy pictures get them painted over as they load. Everything else passes straight through.
const SIDE = 256;
const canvas = (n: number) => {
  const c = Object.assign(document.createElement("canvas"), { width: n, height: n });
  return c.getContext("2d", { willReadFrequently: true })!;
};
const small = canvas(16);
const full = canvas(SIDE);

/** Widest (or narrowest) value within `r` pixels, along rows and then columns. */
function spread(from: Uint8Array, r: number, best: (a: number, b: number) => number) {
  let a = from;
  for (const step of [1, SIDE]) {
    const out = new Uint8Array(a.length);
    for (let i = 0; i < a.length; i++) {
      const at = step === 1 ? i % SIDE : Math.floor(i / SIDE);
      let v = a[i];
      for (let k = -Math.min(r, at); k <= Math.min(r, SIDE - 1 - at); k++) v = best(v, a[i + k * step]);
      out[i] = v;
    }
    a = out;
  }
  return a;
}
export function mend(px: Uint8ClampedArray) {
  const low = new Uint8Array(px.length / 4);
  for (let i = 0; i < low.length; i++) low[i] = Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
  // Anything dark, thinner than five pixels and closed in by bright snow is one of those lines.
  const closed = spread(spread(low, 2, Math.max), 2, Math.min);
  let n = 0;
  for (let i = 0; i < low.length; i++)
    if (closed[i] > 228 && low[i] < closed[i] - 10) {
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = closed[i];
      n++;
    }
  return n;
}

addProtocol("earth", async ({ url }, stop) => {
  const r = await fetch(url.replace("earth://", "https://"), { signal: stop.signal });
  if (!r.ok) throw new Error(`The satellite pictures answered ${r.status}`);
  const pic = await createImageBitmap(await r.blob());
  small.drawImage(pic, 0, 0, 16, 16);
  const s = small.getImageData(0, 0, 16, 16).data;
  let bright = 0;
  for (let i = 0; i < s.length; i += 4) if (Math.min(s[i], s[i + 1], s[i + 2]) > 232) bright++;
  if (bright < 3 || pic.width !== SIDE) return { data: pic };
  full.drawImage(pic, 0, 0);
  const d = full.getImageData(0, 0, SIDE, SIDE);
  if (!mend(d.data)) return { data: pic };
  return { data: await createImageBitmap(d) };
});
