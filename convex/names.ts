import { ConvexError, v } from "convex/values";
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";
import type { Id } from "./_generated/dataModel";
import { mutation, type QueryCtx } from "./_generated/server";
import { need } from "./fog.ts";

const EVERY_MS = 3000;
export const rude = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
const TAKEN = /^(you|nobody|noone|everyone|somebody|anonymous|admin|moderator|fogbound|anearlierexplorer)$/;

/** Looks up what people call themselves now, asking once for each person. */
export function namesFor(ctx: QueryCtx) {
  const known = new Map<Id<"explorers">, Promise<string | undefined>>();
  return async (id: Id<"explorers">, madeUp: string) => {
    let p = known.get(id);
    if (!p) known.set(id, (p = ctx.db.query("names").withIndex("by_explorer", (q) => q.eq("explorer", id)).unique().then((n) => n?.nick)));
    return (await p) ?? madeUp;
  };
}

/** Puts a name of the visitor's choosing on everything they have found, past and future. */
export const rename = mutation({
  args: { key: v.string(), name: v.string() },
  handler: async (ctx, a) => {
    const me = await need(ctx, a.key);
    if (a.name.length > 100) throw new ConvexError("Keep it to 20 letters.");
    const nick = a.name.normalize("NFC").replace(/\s+/g, " ").trim();
    const plain = nick.normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
    if (plain.length < 2) throw new ConvexError("Use at least 2 letters.");
    if ([...nick].length > 20) throw new ConvexError("Keep it to 20 letters.");
    if (!/^[\p{L}\p{M}\p{N} .'’-]+$/u.test(nick)) throw new ConvexError("Letters, numbers and spaces only.");
    if (/\p{M}{3}/u.test(nick) || TAKEN.test(plain) || rude.hasMatch(nick) || rude.hasMatch(plain)) throw new ConvexError("Pick a different name.");
    const now = Date.now();
    const mine = await ctx.db.query("names").withIndex("by_explorer", (q) => q.eq("explorer", me._id)).unique();
    if (mine?.nick === nick) return nick;
    if (mine && now - mine.at < EVERY_MS) throw new ConvexError("Wait a few seconds, then try again.");
    const same = await ctx.db.query("names").withIndex("by_plain", (q) => q.eq("plain", plain)).first();
    if (same && same.explorer !== me._id) throw new ConvexError("Somebody already has that name.");
    if (mine) await ctx.db.patch(mine._id, { nick, plain, at: now });
    else await ctx.db.insert("names", { explorer: me._id, nick, plain, at: now });
    await ctx.db.patch(me._id, { nick });
    const lamp = await ctx.db.query("lamps").withIndex("by_explorer", (q) => q.eq("explorer", me._id)).unique();
    if (lamp) await ctx.db.patch(lamp._id, { nick });
    return nick;
  },
});
