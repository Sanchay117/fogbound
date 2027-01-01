import { oops } from "./report.ts";
import { km, tileAt, tilesNear } from "../shared/grid.ts";

export type Place = { q: number; name: string; kind: string; lat: number; lon: number; roll: number; wiki: string; fact?: string };
type Row = [number, string, string, number, number, number, string | 0, string?];
const read = (r: Row): Place => ({ q: r[0], name: r[1], kind: r[2], lat: r[3], lon: r[4], roll: r[5], wiki: r[6] || r[1], fact: r[7] });

/** What a glint gives away before you reach it. Never the name. */
const HINTS: [RegExp, string][] = [
  [/shipwreck/, "Something sank here"], [/ghost town|abandoned|drowned town|erased town|failed city|vanished city/, "Somewhere people left"],
  [/lightning/, "Something in the sky"], [/burning|lava|volcano|caldera/, "Something with fire in it"], [/crater|explosion/, "A scar in the ground"], [/lighthouse/, "A light by the sea"],
  [/castle|fort|palace/, "Thick old walls"], [/archaeolog|ruin|ancient|pyramid|lost tower|stone jars|hand cave|desert drawings|viking/, "Something very old"],
  [/waterfall/, "The sound of falling water"], [/cave|underground|borehole/, "A way down"], [/hot spring|geyser|rainbow spring|acid/, "Something hot"],
  [/monaster|temple|mosque|cathedral|church|sacred|monk/, "Somewhere sacred"], [/observatory/, "Eyes on the sky"], [/spaceport/, "A way off the planet"],
  [/research|outpost/, "Scientists, far from home"], [/dam$|reservoir/, "A river held back"], [/statue/, "A giant figure"], [/prison/, "Somewhere people couldn't leave"],
  [/seed vault/, "Something locked away"], [/unclaimed|border|sea fort/, "A border that makes no sense"], [/nuclear|secret/, "Something behind a fence"], [/amusement/, "Screams, probably happy ones"], [/mine$/, "A hole people dug"], [/bridge/, "A way across"],
  [/glacier/, "Very old ice"], [/salt|dried|vanished sea|stranded port/, "Something dried up"], [/lake|lagoon|bay|fjord/, "Still water"], [/river|meeting/, "Moving water"],
  [/island|atoll|archipelago|lonely rock|sea stack/, "Land, with sea all round"], [/cape|peninsula/, "Where the land runs out"], [/oasis/, "Green in the sand"],
  [/desert|stones/, "A great deal of nothing"], [/park|reserve|tree/, "Something alive"], [/mountain|hills|plateau|arch|tower|valley|canyon|cliffs|dome|chimneys|terraces|spikes|steps|sinkhole|ring/, "A strange shape in the land"],
  [/town|city|village/, "Lights, and people"],
];
export const hint = (p: Place) => HINTS.find(([r]) => r.test(p.kind))?.[1] ?? "Something odd";

export class Places {
  total = 0;
  wonders: Place[] = [];
  private sizes: [number, number][] = [];
  private tiles = new Map<number, Place[]>();
  private asked = new Map<number, Promise<void>>();

  async load() {
    const d = (await (await fetch("/places/index.json")).json()) as { total: number; tiles: [number, number][]; wonders: Row[] };
    this.total = d.total;
    this.sizes = d.tiles;
    this.wonders = d.wonders.map(read);
  }
  private tile(t: number): Promise<void> {
    if (!this.sizes.some(([id]) => id === t)) return Promise.resolve();
    let p = this.asked.get(t);
    if (!p) {
      p = fetch(`/places/${t}.json`).then((r) => r.json()).then((rows: Row[]) => void this.tiles.set(t, rows.map(read)));
      p.catch((e) => (this.asked.delete(t), oops("places", e))); // try again next time
      this.asked.set(t, p);
    }
    return p;
  }
  async around(lat: number, lon: number) {
    await Promise.all(tilesNear(lat, lon, 4).map((t) => this.tile(t))).catch(() => {});
  }
  /** Places nearest first, out of what has been loaded. */
  near(lat: number, lon: number, within: number): { p: Place; away: number }[] {
    const out: { p: Place; away: number }[] = [];
    for (const t of tilesNear(lat, lon, 4))
      for (const p of this.tiles.get(t) ?? []) {
        if (Math.abs(p.lat - lat) * 111 > within) continue;
        const away = km(lat, lon, p.lat, p.lon);
        if (away <= within) out.push({ p, away });
      }
    return out.sort((a, b) => a.away - b.away);
  }
  /** Somewhere to start: one of the hand-written places at first, then anywhere at all. */
  async pick(skip: (q: number) => boolean, drops: number): Promise<Place> {
    const left = this.wonders.filter((p) => !skip(p.q));
    if (left.length && (drops < 3 || Math.random() < 0.4)) return left[Math.floor(Math.random() * left.length)];
    // Not weighted by how many places a tile has, or nearly every drop would be in Europe.
    for (let i = 0; i < 6; i++) {
      const t = this.sizes[Math.floor(Math.random() * this.sizes.length)][0];
      await this.tile(t).catch(() => {});
      const some = (this.tiles.get(t) ?? []).filter((p) => !skip(p.q));
      if (some.length) return some[Math.floor(Math.random() * some.length)];
    }
    return this.wonders[Math.floor(Math.random() * this.wonders.length)];
  }
  byId(q: number, lat: number, lon: number) {
    return this.tiles.get(tileAt(lat, lon))?.find((p) => p.q === q) ?? this.wonders.find((p) => p.q === q);
  }
}
