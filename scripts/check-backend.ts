// Plays a second visitor against the local backend, and tries the obvious ways to cheat.
import { ConvexHttpClient } from "convex/browser";
import { readFileSync } from "node:fs";
import { api } from "../convex/_generated/api.js";
import { bandOf, bandStart, cellAt, getBit } from "../shared/grid.ts";

const url = /VITE_CONVEX_URL=(\S+)/.exec(readFileSync(new URL("../.env.local", import.meta.url), "utf8"))![1];
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("This check only runs against the local backend.");
const db = new ConvexHttpClient(url);
let bad = 0;
const check = (what: string, ok: boolean) => {
  console.log(ok ? "ok  " : "FAIL", what);
  if (!ok) bad++;
};
const refused = async (p: Promise<unknown>) => p.then(() => "", (e) => String(e.data ?? e.message));
const key = crypto.randomUUID();
const other = crypto.randomUUID();
const me = await db.mutation(api.fog.hello, { key });
await db.mutation(api.fog.hello, { key: other });
// A fresh bit of the Pacific each time, so the check can be run again and again.
const lat = +(Math.random() * 30 - 40).toFixed(3);
const lon = +(-150 + Math.random() * 40).toFixed(3);
const cell = cellAt(lat, lon);
const far = cellAt(50, 10);

const r1 = await db.mutation(api.fog.clear, { key, lat, lon, cells: [cell, far] });
check("clears the square underfoot", r1.first.includes(cell));
check("refuses a square on the other side of the world", !r1.first.includes(far));
const r2 = await db.mutation(api.fog.clear, { key: other, lat, lon, cells: [cell] });
check("a second visitor is not also first", r2.first.length === 0);
check("only the first visitor can name it", (await refused(db.mutation(api.fog.nameIt, { key: other, cell, name: "Mine now", lat, lon }))).includes("first person"));
check("refuses a rude name", (await refused(db.mutation(api.fog.nameIt, { key, cell, name: "sh1t island", lat, lon }))).includes("kinder"));
check("refuses a link", (await refused(db.mutation(api.fog.nameIt, { key, cell, name: "www.buy-now.com", lat, lon }))) !== "");
check("refuses markup", (await refused(db.mutation(api.fog.nameIt, { key, cell, name: "<b>hi</b>", lat, lon }))) !== "");
check("accepts other alphabets", (await db.mutation(api.fog.nameIt, { key, cell, name: "शांत सागर", lat, lon })) === "शांत सागर");
check("a name can't be changed later", (await refused(db.mutation(api.fog.nameIt, { key, cell, name: "Second try", lat, lon }))).includes("already"));
const names = await db.query(api.fog.names, {});
check("the name is on the shared map", names.some((n) => n.cell === cell));
check("nobody's secret key leaks", !JSON.stringify([names, await db.query(api.fog.lanterns, {}), await db.query(api.fog.square, { cell })]).includes(key));
const band = await db.query(api.fog.band, { band: bandOf(cell) });
check("the shared fog map agrees", getBit(new Uint8Array(band!.bits), cell - bandStart(bandOf(cell))));
await db.mutation(api.fog.report, { key: other, cell });
await db.mutation(api.fog.report, { key: other, cell });
check("one person can't hide a name alone", (await db.query(api.fog.square, { cell }))?.name !== undefined);
await db.mutation(api.fog.report, { key, cell });
check("two reports hide it", (await db.query(api.fog.square, { cell }))?.name === undefined);
let got = 0;
for (let i = 0; i < 12; i++) {
  const la = lat - 20 + i * 1.5;
  const cells = Array.from({ length: 12 }, (_, k) => cellAt(la + (k % 3) - 1, lon + Math.floor(k / 3) - 2));
  got += (await db.mutation(api.fog.clear, { key: other, lat: la, lon, cells })).first.length;
}
check(`a script can't race across the map (got ${got} of about 144)`, got > 0 && got <= 60);
console.log(bad ? `${bad} FAILED` : "all passed", "as", me.nick);
process.exit(bad ? 1 : 0);
