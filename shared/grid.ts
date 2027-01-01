// The Earth cut into squares about 111 km wide: one-degree rows, each split into
// fewer columns near the poles so every square covers a similar area.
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
