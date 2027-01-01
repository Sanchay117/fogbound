// The Earth cut into blocks about 111 km wide: one-degree rows, each split into fewer
// columns near the poles so every block covers a similar area. Each block holds 20 by 20
// squares about 5.5 km wide, which are what people actually clear.
export const ROWS = 180;
export const BANDS = 18;
const ROWS_PER_BAND = ROWS / BANDS;

const cols: number[] = [];
const offsets: number[] = [];
let total = 0;
for (let r = 0; r < ROWS; r++) {
  const mid = ((-89.5 + r) * Math.PI) / 180;
  const c = Math.max(1, Math.round(360 * Math.cos(mid)));
  cols.push(c);
  offsets.push(total);
  total += c;
}
export const CELLS = total;
export const colsInRow = (r: number) => cols[r];

const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

export function cellAt(lat: number, lon: number): number {
  const r = Math.min(ROWS - 1, Math.max(0, Math.floor(lat + 90)));
  const c = Math.min(cols[r] - 1, Math.floor(((wrapLon(lon) + 180) / 360) * cols[r]));
  return offsets[r] + c;
}

export function rowOf(cell: number): number {
  let lo = 0;
  let hi = ROWS - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (offsets[m] <= cell) lo = m;
    else hi = m - 1;
  }
  return lo;
}

export function centre(cell: number): { lat: number; lon: number } {
  const r = rowOf(cell);
  return { lat: -89.5 + r, lon: ((cell - offsets[r] + 0.5) / cols[r]) * 360 - 180 };
}

export const bandOf = (cell: number) => Math.floor(rowOf(cell) / ROWS_PER_BAND);
export const bandStart = (band: number) => offsets[band * ROWS_PER_BAND];
export const bandEnd = (band: number) =>
  band === BANDS - 1 ? CELLS : offsets[(band + 1) * ROWS_PER_BAND];
export const bandBytes = (band: number) => Math.ceil((bandEnd(band) - bandStart(band)) / 8);

export const getBit = (bits: Uint8Array, i: number) => (bits[i >> 3] & (1 << (i & 7))) !== 0;
export const setBit = (bits: Uint8Array, i: number) => {
  bits[i >> 3] |= 1 << (i & 7);
};

const R = 6371;
export function km(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const p = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * p) / 2) ** 2 +
    Math.cos(aLat * p) * Math.cos(bLat * p) * Math.sin(((bLon - aLon) * p) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// ---------- the small squares inside a block ----------

export const SIDE = 20;
export const PER_BLOCK = SIDE * SIDE;
/** One small square: which block it is in, and where in that block. */
export const squareAt = (lat: number, lon: number): { block: number; i: number } => {
  const block = cellAt(lat, lon);
  const r = rowOf(block);
  const x = ((wrapLon(lon) + 180) / 360) * cols[r] - (block - offsets[r]);
  const y = lat + 90 - r;
  const at = (v: number) => Math.min(SIDE - 1, Math.max(0, Math.floor(v * SIDE)));
  return { block, i: at(y) * SIDE + at(x) };
};
export const squareCentre = (block: number, i: number): { lat: number; lon: number } => {
  const r = rowOf(block);
  return {
    lat: -90 + r + (Math.floor(i / SIDE) + 0.5) / SIDE,
    lon: ((block - offsets[r] + ((i % SIDE) + 0.5) / SIDE) / cols[r]) * 360 - 180,
  };
};
/** Every small square whose middle is within `radius` km. */
export function squaresNear(lat: number, lon: number, radius: number): { block: number; i: number }[] {
  const out: { block: number; i: number }[] = [];
  const seen = new Set<number>();
  const dy = 1 / SIDE / 1.5;
  const n = Math.ceil(radius / 111.2 / dy);
  for (let y = -n; y <= n; y++) {
    const la = lat + y * dy;
    if (Math.abs(la) >= 89) continue;
    const dx = dy / Math.cos((la * Math.PI) / 180);
    for (let x = -n; x <= n; x++) {
      const lo = wrapLon(lon + x * dx);
      if (km(lat, lon, la, lo) > radius) continue;
      const s = squareAt(la, lo);
      const id = s.block * PER_BLOCK + s.i;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(s);
    }
  }
  return out;
}

// ---------- ten-degree tiles, for loading places a piece at a time ----------

export const tileAt = (lat: number, lon: number) =>
  Math.min(17, Math.max(0, Math.floor((lat + 90) / 10))) * 36 + Math.min(35, Math.floor((wrapLon(lon) + 180) / 10));
/** The tiles within `reach` degrees, for looking over the edge of the one you are in. */
export function tilesNear(lat: number, lon: number, reach = 2): number[] {
  const wide = reach / Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const out = new Set<number>();
  for (const a of [-reach, 0, reach]) for (const o of [-wide, 0, wide]) out.add(tileAt(Math.max(-89.9, Math.min(89.9, lat + a)), wrapLon(lon + o)));
  return [...out];
}

/** Which way one point lies from another, in degrees clockwise from north. */
export function bearing(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const p = Math.PI / 180;
  const d = (bLon - aLon) * p;
  const y = Math.sin(d) * Math.cos(bLat * p);
  const x = Math.cos(aLat * p) * Math.sin(bLat * p) - Math.sin(aLat * p) * Math.cos(bLat * p) * Math.cos(d);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
