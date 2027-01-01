// "Which country is this point in?" for the page and for the build scripts.
export type Country = { name: string; at: [number, number]; rank: number; rings: number[][][]; box: [number, number, number, number] };
export type City = { name: string; country: string; lat: number; lon: number };

export function countryAt(list: Country[], lat: number, lon: number): Country | null {
  for (const c of list) {
    const [w, s, e, n] = c.box;
    if (lon < w || lon > e || lat < s || lat > n) continue;
    let inside = false;
    // Holes are just more rings: crossing one flips the answer back.
    for (const r of c.rings)
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i];
        const [xj, yj] = r[j];
        if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    if (inside) return c;
  }
  return null;
}
