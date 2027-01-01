import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { namesFor } from "./names.ts";
import { BANDS, CELLS, PER_BLOCK, bandEnd, bandOf, bandStart, getBit, km, setBit, squareCentre, squaresNear, tileAt } from "../shared/grid.ts";
import { ENOUGH, FINDS_PER_REGION, SQUARES_PER_REGION } from "../shared/rules.ts";
import { STOPS, expedition, today } from "../shared/daily.ts";
import { nickname } from "./words.ts";

const BURST = 400; // small squares a visitor can clear straight away
const PER_SECOND = 6; // and how fast that refills
const REACH_KM = 130; // squares must be close to where the visitor says they are
const FIND_EVERY_MS = 2000;
const STEP = 20; // squares cleared in a block before the view from space hears about it again
const OTHERS = 255; // after 254 people in one block, the rest share a number

export const need = async (ctx: MutationCtx, key: string) => {
  const me = await ctx.db.query("explorers").withIndex("by_key", (q) => q.eq("key", key)).unique();
  if (!me) throw new ConvexError("Say hello first.");
  return me;
};
const taken = (pace: Doc<"paces">, now: number) => {
  const day = today(now);
  return pace.today?.day === day ? pace.today : { day, finds: {}, squares: {} };
};
const paceOf = async (ctx: MutationCtx, me: Doc<"explorers">) => {
  const had = await ctx.db.query("paces").withIndex("by_explorer", (q) => q.eq("explorer", me._id)).unique();
  if (had) return had;
  const { squares = 0, finds = 0, foundAt = 0, allowance = BURST, allowanceAt = Date.now(), today } = me;
  return (await ctx.db.get(await ctx.db.insert("paces", { explorer: me._id, squares, finds, foundAt, allowance, allowanceAt, today })))!;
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
      return { id: old._id, nick: old.nick, chosen: !!(await ctx.db.query("names").withIndex("by_explorer", (q) => q.eq("explorer", old._id)).unique()) };
    }
    const nick = nickname(Math.random(), Math.random());
    const id = await ctx.db.insert("explorers", { key, nick, seenAt: now });
    return { id, nick, chosen: false };
  },
});

/** Opens squares, and tells the view from space once enough has changed. Returns the new ones. */
async function open(ctx: MutationCtx, me: Doc<"explorers">, wanted: { block: number; i: number }[], most: number, finds = new Map<number, number>()) {
  const byBlock = new Map<number, number[]>();
  for (const { block, i } of wanted) byBlock.set(block, [...(byBlock.get(block) ?? []), i]);
  let fresh = 0;
  const news = new Map<number, { block: number; level: number; added: number }[]>();
  for (const [block, list] of byBlock) {
    const doc = await ctx.db.query("blocks").withIndex("by_block", (q) => q.eq("block", block)).unique();
    const bits = doc ? new Uint8Array(doc.bits.slice(0)) : new Uint8Array(PER_BLOCK / 8);
    const who = doc ? new Uint8Array(doc.who.slice(0)) : new Uint8Array(PER_BLOCK);
    const people = doc ? [...doc.people] : [];
    let count = doc?.count ?? 0;
    const before = count;
    let n = people.findIndex((p) => p.id === me._id);
    for (const i of list) {
      if (getBit(bits, i) || fresh >= most) continue;
      if (n < 0) n = people.length < OTHERS - 1 ? people.push({ id: me._id, nick: me.nick }) - 1 : OTHERS - 1;
      setBit(bits, i);
      who[i] = n + 1;
      count++;
      fresh++;
    }
    if (count === before) continue;
    let told = doc?.told ?? 0;
    if (told === 0 || count - told >= STEP || count === PER_BLOCK) {
      const band = bandOf(block);
      news.set(band, [...(news.get(band) ?? []), { block, level: Math.max(1, Math.round((count / PER_BLOCK) * 255)), added: count - told }]);
      told = count;
    }
    const row = { block, bits: bits.buffer, who: who.buffer, people, count, told };
    if (doc) await ctx.db.patch(doc._id, row);
    else await ctx.db.insert("blocks", row);
  }
  for (const band of new Set([...news.keys(), ...finds.keys()])) {
    const doc = await ctx.db.query("bands").withIndex("by_band", (q) => q.eq("band", band)).unique();
    const levels = doc ? new Uint8Array(doc.levels.slice(0)) : new Uint8Array(bandEnd(band) - bandStart(band));
    let squares = doc?.squares ?? 0;
    for (const x of news.get(band) ?? []) {
      levels[x.block - bandStart(band)] = x.level;
      squares += x.added;
    }
    const row = { band, levels: levels.buffer, squares, finds: (doc?.finds ?? 0) + (finds.get(band) ?? 0) };
    if (doc) await ctx.db.patch(doc._id, row);
    else await ctx.db.insert("bands", row);
  }
  return fresh;
}

/** Lifts the fog around the visitor. `squares` are block * 400 + the square's place in it. */
export const clear = mutation({
  args: { key: v.string(), lat: v.number(), lon: v.number(), squares: v.array(v.number()) },
  handler: async (ctx, a) => {
    const me = await need(ctx, a.key);
    if (!onEarth(a.lat, a.lon)) throw new ConvexError("That is not on Earth.");
    const now = Date.now();
    const pace = await paceOf(ctx, me);
    const allowance = Math.min(BURST, pace.allowance + ((now - pace.allowanceAt) / 1000) * PER_SECOND);
    const wanted = [...new Set(a.squares)].slice(0, 160).flatMap((s) => {
      if (!Number.isInteger(s) || s < 0 || s >= CELLS * PER_BLOCK) return [];
      const at = { block: Math.floor(s / PER_BLOCK), i: s % PER_BLOCK };
      const c = squareCentre(at.block, at.i);
      return km(a.lat, a.lon, c.lat, c.lon) <= REACH_KM ? [at] : [];
    });
    const t = taken(pace, now);
    const region = String(tileAt(a.lat, a.lon));
    const had = t.squares[region] ?? 0;
    const fresh = await open(ctx, me, wanted, Math.min(Math.floor(allowance), Math.max(0, SQUARES_PER_REGION - had)));
    if (fresh) await ctx.db.patch(pace._id, { allowance: allowance - fresh, allowanceAt: now, squares: pace.squares + fresh, today: { ...t, squares: { ...t.squares, [region]: had + fresh } } });
    return fresh;
  },
});

/** Ticks a place off today's expedition, if it is one of the five. */
async function stop(ctx: MutationCtx, me: Doc<"explorers">, q: number, now: number) {
  const day = today(now);
  if (!expedition(day).includes(q)) return;
  const row = await ctx.db.query("expeditions").withIndex("by_explorer", (x) => x.eq("explorer", me._id).eq("day", day)).unique();
  if (row?.done.includes(q)) return;
  const done = [...(row?.done ?? []), q];
  if (row) await ctx.db.patch(row._id, { done, left: STOPS - done.length, at: now });
  else await ctx.db.insert("expeditions", { day, explorer: me._id, nick: me.nick, done, left: STOPS - 1, at: now });
}

/** Reaching a place. The first visitor ever is written down as its discoverer, and the fog rolls back. */
export const discover = mutation({
  args: { key: v.string(), q: v.number(), lat: v.number(), lon: v.number() },
  handler: async (ctx, a) => {
    const me = await need(ctx, a.key);
    const now = Date.now();
    const place = await ctx.db.query("places").withIndex("by_q", (q) => q.eq("q", a.q)).unique();
    if (!place) throw new ConvexError("There is nothing like that to find.");
    if (!onEarth(a.lat, a.lon) || km(a.lat, a.lon, place.lat, place.lon) > Math.max(10, place.roll * 0.6)) throw new ConvexError("You are not close enough yet.");
    const been = await ctx.db.query("visits").withIndex("by_explorer", (q) => q.eq("explorer", me._id).eq("q", a.q)).unique();
    const old = await ctx.db.query("finds").withIndex("by_q", (q) => q.eq("q", a.q)).unique();
    await stop(ctx, me, a.q, now);
    if (been && old) return { first: been.first, again: true, nick: await namesFor(ctx)(old.explorer, old.nick), visitors: old.visitors };
    const pace = await paceOf(ctx, me);
    if (now - pace.foundAt < FIND_EVERY_MS) throw new ConvexError("One find at a time.");
    await ctx.db.patch(pace._id, { foundAt: now, finds: pace.finds + 1 });
    if (old) {
      await ctx.db.patch(old._id, { visitors: old.visitors + 1 });
      await ctx.db.insert("visits", { explorer: me._id, q: a.q, find: old._id, first: false });
      return { first: false, again: false, nick: await namesFor(ctx)(old.explorer, old.nick), visitors: old.visitors + 1 };
    }
    const { q, tile, name, kind, lat, lon, wonder, roll } = place;
    const t = taken(pace, now);
    const had = t.finds[tile] ?? 0;
    if (had >= FINDS_PER_REGION) throw new ConvexError(ENOUGH);
    const find = await ctx.db.insert("finds", { q, tile, name, kind, lat, lon, wonder, explorer: me._id, nick: me.nick, visitors: 1 });
    await ctx.db.insert("visits", { explorer: me._id, q, find, first: true });
    const around = squaresNear(lat, lon, Math.min(45, roll));
    const fresh = await open(ctx, me, around, around.length, new Map([[Math.min(BANDS - 1, Math.max(0, Math.floor((lat + 90) / 10))), 1]]));
    await ctx.db.patch(pace._id, { squares: pace.squares + fresh, today: { ...t, finds: { ...t.finds, [tile]: had + 1 } } });
    return { first: true, again: false, nick: me.nick, visitors: 1 };
  },
});

/** Keeps the visitor's lantern in the right place on everyone's globe. */
export const move = mutation({
  args: { key: v.string(), lat: v.number(), lon: v.number() },
  handler: async (ctx, a) => {
    const me = await need(ctx, a.key);
    if (!onEarth(a.lat, a.lon)) return;
    const row = { nick: me.nick, lat: a.lat, lon: a.lon, at: Date.now() };
    const lamp = await ctx.db.query("lamps").withIndex("by_explorer", (q) => q.eq("explorer", me._id)).unique();
    if (lamp) await ctx.db.patch(lamp._id, row);
    else await ctx.db.insert("lamps", { explorer: me._id, ...row });
  },
});

export const band = query({
  args: { band: v.number() },
  handler: async (ctx, { band }) => {
    const doc = await ctx.db.query("bands").withIndex("by_band", (q) => q.eq("band", band)).unique();
    return doc ? { levels: doc.levels, squares: doc.squares, finds: doc.finds } : null;
  },
});

export const block = query({
  args: { block: v.number() },
  handler: async (ctx, { block }) => {
    const doc = await ctx.db.query("blocks").withIndex("by_block", (q) => q.eq("block", block)).unique();
    if (!doc) return null;
    const called = namesFor(ctx);
    return { bits: doc.bits, who: doc.who, people: await Promise.all(doc.people.map(async (p) => ({ id: p.id, nick: await called(p.id, p.nick) }))) };
  },
});

const shown = (called: ReturnType<typeof namesFor>) => async (f: Doc<"finds">) => ({ q: f.q, name: f.name, kind: f.kind, lat: f.lat, lon: f.lon, nick: await called(f.explorer, f.nick), explorer: f.explorer, visitors: f.visitors, wonder: f.wonder, voiced: !!f.voiced, at: f._creationTime });

/** What has been found in one ten-degree tile. */
export const findsIn = query({
  args: { tile: v.number() },
  handler: async (ctx, { tile }) => Promise.all((await ctx.db.query("finds").withIndex("by_tile", (q) => q.eq("tile", tile)).take(2000)).map(shown(namesFor(ctx)))),
});

/** The newest finds anywhere, for the lights on the globe. */
export const latest = query({
  args: {},
  handler: async (ctx) => Promise.all((await ctx.db.query("finds").order("desc").take(150)).map(shown(namesFor(ctx)))),
});

/** The visitor's own logbook, newest first. */
export const logbook = query({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const me = await ctx.db.query("explorers").withIndex("by_key", (q) => q.eq("key", key)).unique();
    if (!me) return [];
    const rows = await ctx.db.query("visits").withIndex("by_explorer", (q) => q.eq("explorer", me._id)).collect();
    const out = [];
    const show = shown(namesFor(ctx));
    for (const r of rows.sort((a, b) => b._creationTime - a._creationTime).slice(0, 1000)) {
      const f = await ctx.db.get(r.find);
      if (f) out.push({ ...(await show(f)), first: r.first });
    }
    return out;
  },
});

/** One place somebody has found, for a link a friend sent. */
export const one = query({
  args: { q: v.number() },
  handler: async (ctx, { q }) => {
    const f = await ctx.db.query("finds").withIndex("by_q", (x) => x.eq("q", q)).unique();
    return f ? shown(namesFor(ctx))(f) : null;
  },
});

/** Today's expedition: how far this visitor is, and who got furthest soonest. */
export const expeditionToday = query({
  args: { key: v.string(), day: v.number() },
  handler: async (ctx, { key, day }) => {
    const me = await ctx.db.query("explorers").withIndex("by_key", (q) => q.eq("key", key)).unique();
    const mine = me && (await ctx.db.query("expeditions").withIndex("by_explorer", (q) => q.eq("explorer", me._id).eq("day", day)).unique());
    const rows = await ctx.db.query("expeditions").withIndex("by_rank", (q) => q.eq("day", day)).take(5);
    const called = namesFor(ctx);
    return {
      done: mine?.done ?? [],
      best: await Promise.all(rows.map(async (r) => ({ nick: await called(r.explorer, r.nick), done: r.done.length, you: r.explorer === me?._id }))),
    };
  },
});

/** Lanterns lit since a moment. Pages ask with the same round minute, so they share one answer. */
export const lanterns = query({
  args: { since: v.number() },
  handler: async (ctx, { since }) => {
    const rows = await ctx.db.query("lamps").withIndex("by_at", (q) => q.gt("at", since)).order("desc").take(40);
    return rows.map((r) => ({ id: r.explorer, nick: r.nick, lat: r.lat, lon: r.lon, seenAt: r.at }));
  },
});
