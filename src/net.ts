import { ConvexClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { BANDS, CELLS, bandEnd, bandStart, getBit } from "../shared/grid.ts";

export type Square = FunctionReturnType<typeof api.fog.square>;
export type Named = FunctionReturnType<typeof api.fog.names>[number];
export type Lantern = FunctionReturnType<typeof api.fog.lanterns>[number];

const KEY = "fogbound.key";
function myKey(): string {
  try {
    const had = localStorage.getItem(KEY);
    if (had) return had;
    const made = crypto.randomUUID();
    localStorage.setItem(KEY, made);
    return made;
  } catch {
    return crypto.randomUUID(); // private windows: a visitor for this tab only
  }
}

export class Net {
  private client = new ConvexClient(import.meta.env.VITE_CONVEX_URL);
  private key = myKey();
  me: { id: string; nick: string } | null = null;
  /** Everything known to be clear, one byte per square. */
  clear = new Uint8Array(CELLS);
  land = 0;
  private bandLand = new Array(BANDS).fill(0);
  private seen = new Set<number>();

  async start(onClear: (cells: number[], slowly: boolean) => void, onReady: () => void) {
    for (let band = 0; band < BANDS; band++) {
      this.client.onUpdate(api.fog.band, { band }, (b) => {
        const first = !this.seen.has(band);
        this.seen.add(band);
        const fresh: number[] = [];
        if (b) {
          const bits = new Uint8Array(b.bits);
          for (let c = bandStart(band); c < bandEnd(band); c++)
            if (!this.clear[c] && getBit(bits, c - bandStart(band))) {
              this.clear[c] = 1;
              fresh.push(c);
            }
          this.bandLand[band] = b.land;
          this.land = this.bandLand.reduce((x, y) => x + y, 0);
        }
        if (fresh.length) onClear(fresh, !first);
        if (this.seen.size === BANDS) onReady();
      });
    }
    this.me = await this.client.mutation(api.fog.hello, { key: this.key });
  }
  onNames(f: (n: Named[]) => void) {
    return this.client.onUpdate(api.fog.names, {}, f);
  }
  onLanterns(f: (n: Lantern[]) => void) {
    return this.client.onUpdate(api.fog.lanterns, {}, f);
  }
  onSquare(cell: number, f: (s: Square) => void) {
    return this.client.onUpdate(api.fog.square, { cell }, f);
  }
  lift(lat: number, lon: number, cells: number[], near?: string) {
    return this.client.mutation(api.fog.clear, { key: this.key, lat, lon, cells, near });
  }
  move(lat: number, lon: number) {
    return this.client.mutation(api.fog.move, { key: this.key, lat, lon });
  }
  name(cell: number, name: string, lat: number, lon: number) {
    return this.client.mutation(api.fog.nameIt, { key: this.key, cell, name, lat, lon });
  }
  report(cell: number) {
    return this.client.mutation(api.fog.report, { key: this.key, cell });
  }
}
