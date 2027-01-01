import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { env, internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { need } from "./fog.ts";
import { namesFor, rude } from "./names.ts";
import { today } from "../shared/daily.ts";
import { whyNot } from "../shared/manners.ts";
import { measure } from "../shared/wave.ts";

const EACH_A_DAY = 10; // voices one person can leave in a day
const ALL_A_DAY = 300; // and everyone together, so nobody can use up the free hours
const ENOUGH_REPORTS = 2; // different people who have to object before a voice is taken down
const GIVE_UP_MS = 120_000;
// What AssemblyAI's check understands. Anything else can't be screened, so it isn't let through.
const SPOKEN = "English, Spanish, French, German, Italian, Portuguese, Dutch and Hindi";
const INTO = ["en", "es", "fr", "de", "pt", "it", "hi", "ja", "ko", "zh", "ar", "ru", "id", "tr"];

const voiceAt = (ctx: QueryCtx, q: number) => ctx.db.query("voices").withIndex("by_q", (x) => x.eq("q", q)).unique();
const findAt = (ctx: QueryCtx, q: number) => ctx.db.query("finds").withIndex("by_q", (x) => x.eq("q", q)).unique();

/** Takes a voice away, with its recording and what people said about it. */
async function wipe(ctx: MutationCtx, voice: Doc<"voices">) {
  if (voice.sound) await ctx.storage.delete(voice.sound);
  for (const c of await ctx.db.query("complaints").withIndex("by_voice", (x) => x.eq("voice", voice._id)).take(50)) await ctx.db.delete(c._id);
  await ctx.db.delete(voice._id);
  await mark(ctx, voice.q, false);
}
/** Lists and the map say which finds have a voice without reading this table. */
async function mark(ctx: MutationCtx, q: number, voiced: boolean) {
  const find = await findAt(ctx, q);
  if (find && !!find.voiced !== voiced) await ctx.db.patch(find._id, { voiced });
}

/** The person who discovered a place leaves their voice there. Nobody else hears it until it has been checked. */
export const leave = mutation({
  args: { key: v.string(), q: v.number(), sound: v.bytes() },
  handler: async (ctx, a) => {
    const me = await need(ctx, a.key);
    if (!env.ASSEMBLY_API_KEY) throw new ConvexError("Voices aren't switched on here.");
    const find = await findAt(ctx, a.q);
    if (!find || find.explorer !== me._id) throw new ConvexError("Only the person who discovered this place can leave their voice here.");
    const wave = measure(a.sound);
    if (!wave) throw new ConvexError("That recording didn't work. Try again.");
    const old = await voiceAt(ctx, a.q);
    if (old?.state === "checking") throw new ConvexError("Your last one is still being checked.");
    const day = today(Date.now());
    const left = (who?: Id<"explorers">) => ctx.db.query("voiceDays").withIndex("by_explorer", (x) => x.eq("explorer", who).eq("day", day)).unique();
    const [count, mine] = [await left(), await left(me._id)];
    if ((mine?.count ?? 0) >= EACH_A_DAY) throw new ConvexError("That's enough talking for today. Come back tomorrow.");
    if ((count?.count ?? 0) >= ALL_A_DAY) throw new ConvexError("A lot of people have left their voice today. Come back tomorrow.");
    for (const [row, explorer] of [[count, undefined], [mine, me._id]] as const)
      if (row) await ctx.db.patch(row._id, { count: row.count + 1 });
      else await ctx.db.insert("voiceDays", { day, explorer, count: 1 });
    if (old) await wipe(ctx, old);
    const sound = await ctx.storage.store(new Blob([a.sound], { type: "audio/wav" }));
    const id = await ctx.db.insert("voices", { q: a.q, explorer: me._id, sound, seconds: wave.seconds, shape: wave.shape, state: "checking" });
    await ctx.scheduler.runAfter(0, internal.voice.check, { id });
    await ctx.scheduler.runAfter(GIVE_UP_MS, internal.voice.settle, { id, why: "The check took too long. Try again." });
  },
});

export const waiting = internalQuery({
  args: { id: v.id("voices") },
  handler: async (ctx, { id }) => {
    const voice = await ctx.db.get(id);
    return voice?.state === "checking" ? (voice.sound ?? null) : null;
  },
});

/** Has AssemblyAI write the recording down, say what kind of talk it is, and translate it. Then the rules decide. */
export const check = internalAction({
  args: { id: v.id("voices") },
  handler: async (ctx, { id }) => {
    const sound: Id<"_storage"> | null = await ctx.runQuery(internal.voice.waiting, { id });
    const blob = sound && (await ctx.storage.get(sound));
    if (!blob) return;
    let result: { why?: string; language?: string; said?: string; texts?: Record<string, string> };
    try {
      result = await listen(blob);
    } catch (e) {
      console.error("voice check", e);
      result = { why: "The check didn't work this time. Try again." };
    }
    await ctx.runMutation(internal.voice.settle, { id, ...result });
  },
});

async function listen(blob: Blob) {
  const call = async (path: string, init: RequestInit = {}) => {
    const r = await fetch("https://api.assemblyai.com/v2/" + path, { ...init, headers: { ...init.headers, authorization: env.ASSEMBLY_API_KEY! } });
    if (!r.ok) throw new Error(`AssemblyAI ${path.split("/")[0]} ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
  };
  const { upload_url } = await call("upload", { method: "POST", body: blob });
  let r = await call("transcript", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ audio_url: upload_url, language_detection: true, content_safety: true, speech_understanding: { request: { translation: { target_languages: INTO, formal: false } } } }),
  });
  const { id } = r as { id: string };
  try {
    for (const until = Date.now() + 90_000; !["completed", "error"].includes(r.status) && Date.now() < until; ) {
      await new Promise((ok) => setTimeout(ok, 1000));
      r = await call("transcript/" + id);
    }
  } finally {
    // They don't need to keep anybody's voice.
    await call("transcript/" + id, { method: "DELETE" }).catch((e) => console.error("voice clean-up", e));
  }
  if (/not supported for language/.test(r.error ?? "")) return { why: `We can only check voices in ${SPOKEN} so far.` };
  if (r.status !== "completed") throw new Error(`AssemblyAI ${r.status}: ${r.error}`);
  const said = String(r.text ?? "").trim().slice(0, 400);
  const language = String(r.language_code ?? "en").slice(0, 2);
  const texts: Record<string, string> = {};
  for (const [l, t] of Object.entries(r.translated_texts ?? {})) if (INTO.includes(l) && typeof t === "string") texts[l] = t.slice(0, 600);
  const why = whyNot({ text: said, english: language === "en" ? said : (texts.en ?? ""), labels: r.content_safety_labels?.status === "success" ? r.content_safety_labels.summary : null }, (s) => rude.hasMatch(s));
  return why ? { why } : { language, said, texts };
}

/** Lets a checked voice be heard, or throws the recording away and says why. */
export const settle = internalMutation({
  args: { id: v.id("voices"), why: v.optional(v.string()), language: v.optional(v.string()), said: v.optional(v.string()), texts: v.optional(v.record(v.string(), v.string())) },
  handler: async (ctx, { id, why, ...heard }) => {
    const voice = await ctx.db.get(id);
    if (voice?.state !== "checking") return;
    if (!why) {
      await ctx.db.patch(id, { state: "live", ...heard });
      return mark(ctx, voice.q, true);
    }
    if (voice.sound) await ctx.storage.delete(voice.sound);
    await ctx.db.patch(id, { state: "refused", why, sound: undefined });
  },
});

/** The voice left at a place, for everyone. */
export const at = query({
  args: { q: v.number() },
  handler: async (ctx, { q }) => {
    const x = await voiceAt(ctx, q);
    const find = x?.state === "live" ? await findAt(ctx, q) : null;
    if (!x?.sound || !find) return null;
    return { id: x._id, url: await ctx.storage.getUrl(x.sound), seconds: x.seconds, shape: x.shape, nick: await namesFor(ctx)(find.explorer, find.nick), language: x.language ?? "en", said: x.said ?? "", texts: x.texts ?? {} };
  },
});

/** What the discoverer sees while theirs is being checked, or if it couldn't be left. */
export const mine = query({
  args: { key: v.string(), q: v.number() },
  handler: async (ctx, { key, q }) => {
    const me = await ctx.db.query("explorers").withIndex("by_key", (x) => x.eq("key", key)).unique();
    const x = await voiceAt(ctx, q);
    return { on: !!env.ASSEMBLY_API_KEY, state: me && x?.explorer === me._id ? x.state : null, why: (me && x?.explorer === me._id && x.why) || null };
  },
});

export const takeBack = mutation({
  args: { key: v.string(), q: v.number() },
  handler: async (ctx, { key, q }) => {
    const me = await need(ctx, key);
    const voice = await voiceAt(ctx, q);
    if (voice?.explorer === me._id) await wipe(ctx, voice);
  },
});

/** Somebody who heard it thinks it shouldn't be here. */
export const complain = mutation({
  args: { key: v.string(), id: v.id("voices") },
  handler: async (ctx, { key, id }) => {
    const me = await need(ctx, key);
    const voice = await ctx.db.get(id);
    if (voice?.state !== "live" || voice.explorer === me._id) return;
    const said = await ctx.db.query("complaints").withIndex("by_voice", (x) => x.eq("voice", id)).take(ENOUGH_REPORTS);
    if (said.some((c) => c.explorer === me._id)) return;
    await ctx.db.insert("complaints", { voice: id, explorer: me._id });
    if (said.length + 1 < ENOUGH_REPORTS) return;
    await ctx.db.patch(id, { state: "hidden", why: "People asked us to take this one down." });
    await mark(ctx, voice.q, false);
  },
});

/** For whoever runs the game: `npx convex run voice:decide '{"q":1143307,"keep":false}'` */
export const decide = internalMutation({
  args: { q: v.number(), keep: v.boolean() },
  handler: async (ctx, { q, keep }) => {
    const voice = await voiceAt(ctx, q);
    if (!voice) return "There is no voice there.";
    if (!keep) return void (await wipe(ctx, voice));
    if (!voice.said || !voice.sound) return "That one never passed the check.";
    for (const c of await ctx.db.query("complaints").withIndex("by_voice", (x) => x.eq("voice", voice._id)).take(50)) await ctx.db.delete(c._id);
    await ctx.db.patch(voice._id, { state: "live", why: undefined });
    await mark(ctx, q, true);
  },
});
