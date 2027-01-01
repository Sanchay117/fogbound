import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { BANDS, CELLS, bandBytes, bandOf, bandStart, cellAt, centre, getBit, km, setBit } from "../shared/grid.ts";
import { LAND } from "../shared/land.ts";
import { checkName, nickname } from "./words.ts";

const BURST = 40; // squares a visitor can clear straight away
const PER_SECOND = 0.8; // and how fast that refills
const REACH_KM = 320; // squares must be close to where the visitor says they are
const HIDE_AFTER = 2; // reports before a name is hidden

const need = async (ctx: MutationCtx, key: string) => {
  const me = await ctx.db.query("explorers").withIndex("by_key", (q) => q.eq("key", key)).unique();
  if (!me) throw new ConvexError("Say hello first.");
  return me;
};
const onEarth = (lat: number, lon: number) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

export const hello = mutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    if (key.length < 20 || key.length > 64) throw new ConvexError("Bad key.");
    const now = Date.now();
    const old = await ctx.db.query("explorers").withIndex("by_key", (q) => q.eq("key", key)).unique();
    if (old) {
      await ctx.db.patch(old._id, { seenAt: now });
      return { id: old._id, nick: old.nick, cleared: old.cleared };
    }
    const nick = nickname(Math.random(), Math.random());
    const id = await ctx.db.insert("explorers", { key, nick, seenAt: now, cleared: 0, allowance: BURST, allowanceAt: now });
    return { id, nick, cleared: 0 };
  },
});

/** Lifts the fog from squares near the visitor. Tells them which ones they were first to. */
export const clear = mutation({
  args: { key: v.string(), lat: v.number(), lon: v.number(), cells: v.array(v.number()), near: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const me = await need(ctx, a.key);
    if (!onEarth(a.lat, a.lon)) throw new ConvexError("That is not on Earth.");
    const now = Date.now();
    let allowance = Math.min(BURST, me.allowance + ((now - me.allowanceAt) / 1000) * PER_SECOND);
    const here = cellAt(a.lat, a.lon);
    const first: number[] = [];
    const wanted = [...new Set(a.cells)].slice(0, 12).filter((c) => {
      if (!Number.isInteger(c) || c < 0 || c >= CELLS) return false;
      const m = centre(c);
      return km(a.lat, a.lon, m.lat, m.lon) <= REACH_KM;
    });
    const byBand = new Map<number, number[]>();
    for (const c of wanted) byBand.set(bandOf(c), [...(byBand.get(bandOf(c)) ?? []), c]);
    for (const [band, cells] of byBand) {
      const doc = await ctx.db.query("bands").withIndex("by_band", (q) => q.eq("band", band)).unique();
      const bits = doc ? new Uint8Array(doc.bits.slice(0)) : new Uint8Array(bandBytes(band));
      let land = doc?.land ?? 0;
      let changed = false;
      for (const c of cells) {
        const i = c - bandStart(band);
        if (getBit(bits, i) || allowance < 1) continue;
        allowance -= 1;
        setBit(bits, i);
        changed = true;
        if (getBit(LAND, c)) land++;
        first.push(c);
        await ctx.db.insert("squares", { cell: c, explorer: me._id, nick: me.nick, near: c === here ? a.near?.slice(0, 60) : undefined });
      }
      if (!changed) continue;
      if (doc) await ctx.db.patch(doc._id, { bits: bits.buffer, land });
      else await ctx.db.insert("bands", { band, bits: bits.buffer, land });
    }
    await ctx.db.patch(me._id, { lat: a.lat, lon: a.lon, seenAt: now, allowance, allowanceAt: now, cleared: me.cleared + first.length });
    return { first };
  },
});

/** Keeps the visitor's lantern in the right place on everyone's globe. */
export const move = mutation({
  args: { key: v.string(), lat: v.number(), lon: v.number() },
  handler: async (ctx, a) => {
    const me = await need(ctx, a.key);
    if (onEarth(a.lat, a.lon)) await ctx.db.patch(me._id, { lat: a.lat, lon: a.lon, seenAt: Date.now() });
  },
});

export const nameIt = mutation({
  args: { key: v.string(), cell: v.number(), name: v.string(), lat: v.number(), lon: v.number() },
  handler: async (ctx, a) => {
    const me = await need(ctx, a.key);
    const sq = await ctx.db.query("squares").withIndex("by_cell", (q) => q.eq("cell", a.cell)).unique();
    if (!sq || sq.explorer !== me._id) throw new ConvexError("Only the first person here can name it.");
    if (sq.namedAt) throw new ConvexError("This square already has a name.");
    const checked = checkName(a.name);
    if (!checked.ok) throw new ConvexError(checked.why);
    // Pin the name where they were looking, as long as that is inside the square.
    const spot = onEarth(a.lat, a.lon) && cellAt(a.lat, a.lon) === a.cell ? { lat: a.lat, lon: a.lon } : centre(a.cell);
    await ctx.db.patch(sq._id, { name: checked.name, namedAt: Date.now(), ...spot });
    return checked.name;
  },
});

export const report = mutation({
  args: { key: v.string(), cell: v.number() },
  handler: async (ctx, a) => {
    const me = await need(ctx, a.key);
    const sq = await ctx.db.query("squares").withIndex("by_cell", (q) => q.eq("cell", a.cell)).unique();
    if (!sq?.name) return;
    const mine = await ctx.db.query("reports").withIndex("by_cell", (q) => q.eq("cell", a.cell).eq("explorer", me._id)).unique();
    if (mine) return;
    await ctx.db.insert("reports", { cell: a.cell, explorer: me._id });
    await ctx.db.patch(sq._id, { reports: (sq.reports ?? 0) + 1 });
  },
});

export const band = query({
  args: { band: v.number() },
  handler: async (ctx, { band }) => {
    if (!Number.isInteger(band) || band < 0 || band >= BANDS) return null;
    const doc = await ctx.db.query("bands").withIndex("by_band", (q) => q.eq("band", band)).unique();
    return doc ? { bits: doc.bits, land: doc.land } : null;
  },
});

/** Names on the map, newest first. */
export const names = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("squares").withIndex("by_named", (q) => q.gt("namedAt", 0)).order("desc").take(1000);
    return rows
      .filter((r) => r.name && (r.reports ?? 0) < HIDE_AFTER)
      .map((r) => ({ cell: r.cell, lat: r.lat ?? centre(r.cell).lat, lon: r.lon ?? centre(r.cell).lon, name: r.name!, nick: r.nick, near: r.near, at: r.namedAt! }));
  },
});

/** Who was first to one square. */
export const square = query({
  args: { cell: v.number() },
  handler: async (ctx, { cell }) => {
    const r = await ctx.db.query("squares").withIndex("by_cell", (q) => q.eq("cell", cell)).unique();
    if (!r) return null;
    const shown = r.name && (r.reports ?? 0) < HIDE_AFTER ? r.name : undefined;
    return { cell, nick: r.nick, explorer: r.explorer, name: shown, named: !!r.namedAt, at: r._creationTime };
  },
});

/** The latest visitors. The page itself drops the ones not seen lately. */
export const lanterns = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("explorers").withIndex("by_seen").order("desc").take(40);
    return rows
      .filter((r) => r.lat !== undefined && r.lon !== undefined)
      .map((r) => ({ id: r._id, nick: r.nick, lat: r.lat!, lon: r.lon!, seenAt: r.seenAt }));
  },
});
