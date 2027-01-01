import { ConvexClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { oops } from "./report.ts";
import { BANDS, bandStart, getBit } from "../shared/grid.ts";

export type Find = FunctionReturnType<typeof api.fog.latest>[number];
export type Logged = FunctionReturnType<typeof api.fog.logbook>[number];
export type Lantern = FunctionReturnType<typeof api.fog.lanterns>[number];
export type Trip = FunctionReturnType<typeof api.fog.expeditionToday>;
export type Voice = NonNullable<FunctionReturnType<typeof api.voice.at>>;
export type MyVoice = FunctionReturnType<typeof api.voice.mine>;
type Block = { who: Uint8Array; people: { id: string; nick: string }[] };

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

/** Keeps a limited number of live subscriptions, dropping the ones not needed for longest. */
class Watching {
  private live = new Map<number, () => void>();
  constructor(private most: number, private begin: (id: number) => () => void, private end?: (id: number) => void) {}
  need(ids: Iterable<number>) {
    for (const id of ids) {
      const stop = this.live.get(id);
      this.live.delete(id);
      this.live.set(id, stop ?? this.begin(id)); // newest last
    }
    for (const [id, stop] of this.live) {
      if (this.live.size <= this.most) break;
      stop();
      this.live.delete(id);
      this.end?.(id);
    }
  }
}

export class Net {
  private client = new ConvexClient(import.meta.env.VITE_CONVEX_URL);
  private key = myKey();
  me: { id: string; nick: string; chosen: boolean } | null = null;
  /** How clear each block is, 0 to 255. */
  levels = new Map<number, number>();
  squares = 0;
  finds = 0;
  private bands: { squares: number; finds: number }[] = Array.from({ length: BANDS }, () => ({ squares: 0, finds: 0 }));
  private blocks = new Map<number, Block>();
  private tiles = new Map<number, Find[]>();
  private blockWatch: Watching;
  private tileWatch: Watching;

  constructor(private on: {
    levels: (list: [number, number][]) => void;
    totals: () => void;
    block: (block: number, open: number[], slowly: boolean) => void;
    finds: () => void;
  }) {
    this.blockWatch = new Watching(160, (block) => {
      let first = true;
      return this.client.onUpdate(api.fog.block, { block }, (b) => {
        if (b) {
          const bits = new Uint8Array(b.bits);
          const open: number[] = [];
          for (let i = 0; i < bits.length * 8; i++) if (getBit(bits, i)) open.push(i);
          this.blocks.set(block, { who: new Uint8Array(b.who), people: b.people });
          this.on.block(block, open, !first);
        }
        first = false;
      }) as unknown as () => void;
    });
    this.tileWatch = new Watching(9, (tile) => this.client.onUpdate(api.fog.findsIn, { tile }, (list) => {
      this.tiles.set(tile, list);
      this.on.finds();
    }) as unknown as () => void);
  }

  async start() {
    for (let band = 0; band < BANDS; band++)
      this.client.onUpdate(api.fog.band, { band }, (b) => {
        if (b) {
          const fresh: [number, number][] = [];
          new Uint8Array(b.levels).forEach((level, i) => {
            const block = bandStart(band) + i;
            if (level > (this.levels.get(block) ?? 0)) {
              this.levels.set(block, level);
              fresh.push([block, level]);
            }
          });
          this.bands[band] = b;
          this.squares = this.bands.reduce((n, x) => n + x.squares, 0);
          this.finds = this.bands.reduce((n, x) => n + x.finds, 0);
          if (fresh.length) this.on.levels(fresh);
        }
        this.on.totals();
      });
    this.me = await this.client.mutation(api.fog.hello, { key: this.key });
  }
  watchBlocks(blocks: Iterable<number>) {
    this.blockWatch.need(blocks);
  }
  watchTiles(tiles: Iterable<number>) {
    this.tileWatch.need(tiles);
  }
  /** Every find in the tiles being watched. */
  nearbyFinds = () => [...this.tiles.values()].flat();
  /** Who first lifted the fog from one small square. Undefined while nobody has, as far as we know. */
  discoverer(block: number, i: number): { id: string; nick: string } | undefined {
    const b = this.blocks.get(block);
    if (!b || !b.who[i]) return undefined;
    return b.people[b.who[i] - 1] ?? { id: "", nick: "an earlier explorer" };
  }
  onLatest(f: (n: Find[]) => void) {
    return this.client.onUpdate(api.fog.latest, {}, f);
  }
  onLogbook(f: (n: Logged[]) => void) {
    return this.client.onUpdate(api.fog.logbook, { key: this.key }, f);
  }
  onLanterns(f: (n: Lantern[]) => void) {
    // Asks again each minute for the last two or three, so the server never reads lanterns long gone out.
    let stop: { unsubscribe(): void } | null = null;
    const ask = () => {
      const old = stop;
      stop = this.client.onUpdate(api.fog.lanterns, { since: (Math.floor(Date.now() / 60_000) - 2) * 60_000 }, f);
      old?.unsubscribe();
    };
    ask();
    setInterval(ask, 60_000);
  }
  /** One found place, for a link somebody sent. */
  one(q: number) {
    return this.client.query(api.fog.one, { q });
  }
  onExpedition(day: number, f: (t: Trip) => void) {
    return this.client.onUpdate(api.fog.expeditionToday, { key: this.key, day }, f);
  }
  lift(lat: number, lon: number, squares: number[]) {
    return this.client.mutation(api.fog.clear, { key: this.key, lat, lon, squares });
  }
  discover(q: number, lat: number, lon: number) {
    return this.client.mutation(api.fog.discover, { key: this.key, q, lat, lon });
  }
  /** Changes the name on everything this visitor found. Returns what went wrong, if anything did. */
  async rename(name: string): Promise<string | null> {
    try {
      const nick = await this.client.mutation(api.names.rename, { key: this.key, name });
      if (this.me) this.me = { ...this.me, nick, chosen: true };
      return null;
    } catch (e) {
      if (!(e instanceof ConvexError)) oops("rename", e);
      return e instanceof ConvexError ? String(e.data) : "That didn't save. Try again.";
    }
  }
  /** What the discoverer said at a place, and what becomes of it. Both give back the way to stop watching. */
  onVoice(q: number, f: (v: Voice | null) => void): () => void {
    const w = this.client.onUpdate(api.voice.at, { q }, f);
    return () => w.unsubscribe();
  }
  onMyVoice(q: number, f: (v: MyVoice) => void): () => void {
    const w = this.client.onUpdate(api.voice.mine, { key: this.key, q }, f);
    return () => w.unsubscribe();
  }
  /** Returns what went wrong, if anything did. */
  async leaveVoice(q: number, sound: ArrayBuffer): Promise<string | null> {
    try {
      await this.client.mutation(api.voice.leave, { key: this.key, q, sound });
      return null;
    } catch (e) {
      if (!(e instanceof ConvexError)) oops("voice", e);
      return e instanceof ConvexError ? String(e.data) : "That didn't send. Try again.";
    }
  }
  takeBack(q: number) {
    return this.client.mutation(api.voice.takeBack, { key: this.key, q });
  }
  complain(id: Voice["id"]) {
    return this.client.mutation(api.voice.complain, { key: this.key, id });
  }
  move(lat: number, lon: number) {
    return this.client.mutation(api.fog.move, { key: this.key, lat, lon });
  }
}
