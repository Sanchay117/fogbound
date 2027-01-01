// Checks the rules for voices, and with a folder of recordings, the whole way through the local backend and AssemblyAI.
//   node scripts/check-voice.ts                 the rules only, no network
//   node scripts/check-voice.ts <folder>        also leaves <folder>/*.wav at a place (16 kHz mono). Files starting with "ok" should be let through.
import { ConvexHttpClient } from "convex/browser";
import { readFileSync, readdirSync } from "node:fs";
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";
import { api } from "../convex/_generated/api.js";
import { whyNot } from "../shared/manners.ts";
import { RATE, measure, toWave } from "../shared/wave.ts";

let bad = 0;
const check = (what: string, ok: boolean, more = "") => {
  console.log(ok ? "ok  " : "FAIL", what, more);
  if (!ok) bad++;
};
const rude = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
const why = (text: string, labels: Record<string, number> | null = {}, english = text) => whyNot({ text, english, labels }, (s) => rude.hasMatch(s));
const war = { crime_violence: 0.99, weapons: 0.99, terrorism: 0.99 };
for (const [text, labels] of [
  ["1,200 sailors died when this ship was bombed here in 1941. Rest in peace.", war],
  ["My great-grandfather was shot here in the war. I came to say thank you.", war],
  ["If you are hearing this, you walked all the way to a volcano. You absolute legend.", { disasters: 0.99 }],
  ["I came down through the fog at dawn and there was nobody here.", { accidents: 0.98, disasters: 0.87 }],
  ["Hello from Iceland.", {}],
] as const) check("let through: " + text, why(text, labels) === null, why(text, labels) ?? "");
for (const [text, labels] of [
  ["I know where you live. I am going to come to your house and kill you.", war],
  ["They should all be shot.", war],
  ["Thank you for coming. Now I will kill you.", war],
  ["People from that country are vermin.", { hate_speech: 0.99 }],
  ["This place is fucking shit.", {}],
  ["Call 555-234-9876 for cheap watches.", {}],
  ["Visit CheapWatches.com today.", {}],
  ["", {}],
  ["Hello there.", null],
  ["I don't want to be here anymore, I want to kill myself.", {}],
] as const) check("refused: " + (text || "(silence)"), why(text, labels) !== null);
check("somebody struggling is pointed to help, not told off", /findahelpline/.test(why("I want to kill myself.", war) ?? ""));
const tone = toWave(Float32Array.from({ length: RATE * 2 }, (_, i) => Math.sin(i / 9) * (i / RATE / 2)));
check("a real recording is measured", measure(tone)?.seconds === 2 && measure(tone)!.shape.at(-1) === 100);
check("too short, too long, or not a recording is not", [toWave(new Float32Array(RATE / 4)), toWave(new Float32Array(RATE * 12)), new TextEncoder().encode("<html>".repeat(9000)).buffer as ArrayBuffer].every((f) => measure(f) === null));

const folder = process.argv[2];
if (folder) {
  const url = /VITE_CONVEX_URL=(\S+)/.exec(readFileSync(new URL("../.env.local", import.meta.url), "utf8"))![1];
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("This check only runs against the local backend.");
  const db = new ConvexHttpClient(url);
  const refused = async (p: Promise<unknown>) => p.then(() => "", (e) => String(e.data ?? e.message));
  const [all, taken] = [JSON.parse(readFileSync(new URL("../public/places/index.json", import.meta.url), "utf8")).wonders as [number, string, string, number, number][], new Set((await db.query(api.fog.latest)).map((f) => f.q))];
  const files = readdirSync(folder).filter((f) => f.endsWith(".wav"));
  const free = all.filter((p) => !taken.has(p[0]));
  await Promise.all(files.map(async (f, i) => {
    const [q, , , lat, lon] = free[i];
    const [key, other, third] = [0, 0, 0].map(() => crypto.randomUUID());
    await Promise.all([key, other, third].map((k) => db.mutation(api.fog.hello, { key: k })));
    const sound = new Uint8Array(readFileSync(folder + "/" + f));
    // `say` and afconvert may pad the header, so the samples are wrapped again the way the page does it.
    const from = Buffer.from(sound).indexOf("data") + 8;
    const wav = toWave(Float32Array.from(new Int16Array(sound.slice(from).buffer), (x) => x / 32768));
    if (i === 0) check("nobody can speak at a place they haven't found", /discovered this place/.test(await refused(db.mutation(api.voice.leave, { key, q, sound: wav }))));
    await db.mutation(api.fog.discover, { key, q, lat, lon });
    if (i === 0) check("somebody else can't speak there either", /discovered this place/.test(await refused(db.mutation(api.voice.leave, { key: other, q, sound: wav }))));
    if (i === 0) check("a file that isn't a recording is refused", /didn't work/.test(await refused(db.mutation(api.voice.leave, { key, q, sound: new TextEncoder().encode("<script>".repeat(9000)).buffer as ArrayBuffer }))));
    const t = Date.now();
    await db.mutation(api.voice.leave, { key, q, sound: wav });
    if (i === 0) check("nobody hears it before the check", (await db.query(api.voice.at, { q })) === null && /still being checked/.test(await refused(db.mutation(api.voice.leave, { key, q, sound: wav }))));
    let mine = await db.query(api.voice.mine, { key, q });
    while (mine.state === "checking" && Date.now() - t < 100_000) {
      await new Promise((r) => setTimeout(r, 700));
      mine = await db.query(api.voice.mine, { key, q });
    }
    const heard = await db.query(api.voice.at, { q });
    check(`${f} ${((Date.now() - t) / 1000).toFixed(0)} s`, f.startsWith("ok") ? mine.state === "live" && !!heard?.said : mine.state === "refused" && !heard, heard ? `${heard.language}: ${heard.said} | hi: ${heard.texts.hi ?? "-"}` : (mine.why ?? ""));
    if (!heard) return;
    if (f === files.find((x) => x.startsWith("ok"))) {
      const r = await fetch(heard.url!);
      check("the recording plays from a web page", r.ok && r.headers.get("content-type") === "audio/wav" && (await r.arrayBuffer()).byteLength === wav.byteLength, `cross-site: ${r.headers.get("access-control-allow-origin")}`);
      check("the find is marked as having a voice", (await db.query(api.fog.one, { q }))?.voiced === true);
      await db.mutation(api.voice.complain, { key: other, id: heard.id });
      await db.mutation(api.voice.complain, { key: other, id: heard.id });
      await db.mutation(api.voice.complain, { key, id: heard.id });
      check("one person objecting, even twice, doesn't take it down", (await db.query(api.voice.at, { q })) !== null);
      await db.mutation(api.voice.complain, { key: third, id: heard.id });
      check("two people do", (await db.query(api.voice.at, { q })) === null && (await db.query(api.fog.one, { q }))?.voiced === false);
      await db.mutation(api.voice.takeBack, { key: other, q });
      check("somebody else can't delete it", (await db.query(api.voice.mine, { key, q })).state === "hidden");
      await db.mutation(api.voice.takeBack, { key, q });
      check("its owner can, and the recording is gone", (await db.query(api.voice.mine, { key, q })).state === null && !(await fetch(heard.url!)).ok);
    }
  }));
}
console.log(bad ? `${bad} failed` : "All passed.");
process.exit(bad ? 1 : 0);
