import { cellAt, km } from "../shared/grid.ts";

/** A place worth landing on. `star` marks the hand-picked ones a first visit starts with. */
export type Spot = { cell: number; lat: number; lon: number; zoom: number; name: string; kind: string; star: boolean };
type Row = [number, number, number, string, number, 1?];

export class Spots {
  all: Spot[] = [];
  private byCell = new Map<number, Spot>();
  async load() {
    const { kinds, rows } = (await (await fetch("/spots.json")).json()) as { kinds: string[]; rows: Row[] };
    this.all = rows.map(([lat, lon, zoom, name, k, star]) => ({ cell: cellAt(lat, lon), lat, lon, zoom, name, kind: kinds[k], star: !!star }));
    for (const s of this.all) if (!this.byCell.get(s.cell)?.star) this.byCell.set(s.cell, s);
  }
  in(cell: number) {
    return this.byCell.get(cell);
  }
  nearest(lat: number, lon: number): { spot: Spot; away: number } | null {
    let spot: Spot | null = null;
    let away = Infinity;
    for (const s of this.all) {
      if (Math.abs(s.lat - lat) * 111 > away) continue;
      const d = km(lat, lon, s.lat, s.lon);
      if (d < away) [spot, away] = [s, d];
    }
    return spot && { spot, away };
  }
  /** Fog first: somewhere nobody has been. Early drops use the hand-picked places. */
  pick(isClear: (cell: number) => boolean, drops: number): Spot {
    const fogged = this.all.filter((s) => !isClear(s.cell));
    const stars = fogged.filter((s) => s.star);
    const from = stars.length && (drops < 3 || Math.random() < 0.35) ? stars : fogged.length ? fogged : this.all;
    return from[Math.floor(Math.random() * from.length)];
  }
}
