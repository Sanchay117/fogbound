// Plays two visitors against the local backend, and tries the obvious ways to cheat.
import { ConvexHttpClient } from "convex/browser";
import { readFileSync } from "node:fs";
import { api } from "../convex/_generated/api.js";
import { expedition, today } from "../shared/daily.ts";
import { ENOUGH, FINDS_PER_REGION } from "../shared/rules.ts";
import { PER_BLOCK, bandOf, bandStart, getBit, km, squareAt, squaresNear } from "../shared/grid.ts";

const url = /VITE_CONVEX_URL=(\S+)/.exec(readFileSync(new URL("../.env.local", import.meta.url), "utf8"))![1];
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("This check only runs against the local backend.");
const db = new ConvexHttpClient(url);
let bad = 0;
const check = (what: string, ok: boolean) => {
  console.log(ok ? "ok  " : "FAIL", what);
  if (!ok) bad++;
};
const refused = async (p: Promise<unknown>) => p.then(() => "", (e) => String(e.data ?? e.message));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const key = crypto.randomUUID();
const other = crypto.randomUUID();
const [me, them] = await Promise.all([db.mutation(api.fog.hello, { key }), db.mutation(api.fog.hello, { key: other })]);
const ids = (lat: number, lon: number, r: number) => squaresNear(lat, lon, r).map((s) => s.block * PER_BLOCK + s.i);

// A fresh bit of the Pacific each time, so the check can be run again and again.
const lat = +(Math.random() * 30 - 40).toFixed(3);
const lon = +(-150 + Math.random() * 40).toFixed(3);
const here = squareAt(lat, lon);
const around = ids(lat, lon, 8);
const far = ids(50, 10, 3)[0];
const n = await db.mutation(api.fog.clear, { key, lat, lon, squares: [...around, far] });
check(`clears the ${around.length} squares around you, and not one across the world`, n === around.length);
check("a second visitor clears nothing new there", (await db.mutation(api.fog.clear, { key: other, lat, lon, squares: around })) === 0);
const b = (await db.query(api.fog.block, { block: here.block }))!;
check("the square says who discovered it", getBit(new Uint8Array(b.bits), here.i) && b.people[new Uint8Array(b.who)[here.i] - 1].id === me.id);
const band = await db.query(api.fog.band, { band: bandOf(here.block) });
check("the view from space hears about it", new Uint8Array(band!.levels)[here.block - bandStart(bandOf(here.block))] > 0);
let got = 0;
for (let i = 1; i < 14; i++) got += await db.mutation(api.fog.clear, { key: other, lat: lat + i, lon, squares: ids(lat + i, lon, 40).slice(0, 160) });
check(`a script can't race across the map (got ${got} of ${13 * 160})`, got > 0 && got <= 480);

const places = JSON.parse(`[${readFileSync(new URL("./raw/places.jsonl", import.meta.url), "utf8").trim().split("\n").join(",")}]`) as { q: number; tile: number; name: string; lat: number; lon: number }[];
let place = places[0];
for (let i = 0; i < 40; i++) {
  place = places[Math.floor(Math.random() * places.length)];
  if (!(await db.query(api.fog.findsIn, { tile: place.tile })).some((f) => f.q === place.q)) break;
}
check("can't find a place from far away", (await refused(db.mutation(api.fog.discover, { key, q: place.q, lat: -place.lat, lon: place.lon + (place.lon > 0 ? -90 : 90) }))).includes("close enough"));
check("can't find a made-up place", (await refused(db.mutation(api.fog.discover, { key, q: 1, lat, lon }))).includes("nothing like that"));
const [r1, r2] = await Promise.all([
  db.mutation(api.fog.discover, { key, q: place.q, lat: place.lat, lon: place.lon }),
  db.mutation(api.fog.discover, { key: other, q: place.q, lat: place.lat, lon: place.lon }),
]);
check(`two people reach ${place.name} at once, and only one discovered it`, r1.first !== r2.first && r1.nick === r2.nick);
const winner = r1.first ? me : them;
const find = (await db.query(api.fog.findsIn, { tile: place.tile })).find((f) => f.q === place.q);
check("it is on the shared map with the right name on it", find?.explorer === winner.id && find.visitors === 2);
const again = await db.mutation(api.fog.discover, { key, q: place.q, lat: place.lat, lon: place.lon });
check("coming back doesn't count twice", again.again && again.visitors === 2);
const second = places.find((p) => p.q !== place.q && km(p.lat, p.lon, place.lat, place.lon) > 500)!;
check("one find at a time", (await refused(db.mutation(api.fog.discover, { key, q: second.q, lat: second.lat, lon: second.lon }))).includes("One find"));
const s = squareAt(place.lat, place.lon);
const pb = (await db.query(api.fog.block, { block: s.block }))!;
check("the fog rolled back around the find", getBit(new Uint8Array(pb.bits), s.i));
const log = await db.query(api.fog.logbook, { key });
check("it is in your logbook", log.length === 1 && log[0].q === place.q && log[0].first === r1.first);
// One person can't take a whole region. Uses a visitor of its own, in the busiest region there is.
const greedy = crypto.randomUUID();
await db.mutation(api.fog.hello, { key: greedy });
const count = new Map<number, number>();
for (const p of places) count.set(p.tile, (count.get(p.tile) ?? 0) + 1);
const busy = [...count].sort((x, y) => y[1] - x[1])[0][0];
const known = new Set((await db.query(api.fog.findsIn, { tile: busy })).map((f) => f.q));
const open = places.filter((p) => p.tile === busy && !known.has(p.q)).slice(0, FINDS_PER_REGION + 1);
const said: string[] = [];
for (const p of open) {
  said.push(await refused(db.mutation(api.fog.discover, { key: greedy, q: p.q, lat: p.lat, lon: p.lon })));
  await wait(2050);
}
check(`${FINDS_PER_REGION} discoveries in one region in a day, and not one more`, said.slice(0, -1).every((x) => x === "") && said.at(-1) === ENOUGH);
const away = places.find((p) => p.tile !== busy && km(p.lat, p.lon, open[0].lat, open[0].lon) > 3000)!;
check("but they can carry on somewhere else", (await refused(db.mutation(api.fog.discover, { key: greedy, q: away.q, lat: away.lat, lon: away.lon }))) === "");

// Today's expedition. A visitor of its own, so the rest doesn't get in the way.
const walker = crypto.randomUUID();
await db.mutation(api.fog.hello, { key: walker });
const five = expedition(today()).map((q) => places.find((p) => p.q === q)!);
check("today's five places are five different real ones, and tomorrow's are others", new Set(five.map((p) => p?.q)).size === 5 && five.every(Boolean) && expedition(today() + 1).join() !== expedition(today()).join());
for (const p of five.slice(0, 2)) {
  await db.mutation(api.fog.discover, { key: walker, q: p.q, lat: p.lat, lon: p.lon });
  await wait(2050);
}
await db.mutation(api.fog.discover, { key: walker, q: five[0].q, lat: five[0].lat, lon: five[0].lon });
const trip = await db.query(api.fog.expeditionToday, { key: walker, day: today() });
check("reaching two of them counts as two, and going back doesn't add one", trip.done.length === 2 && (trip.best.some((b) => b.you && b.done === 2) || (trip.best.length === 5 && trip.best.every((b) => b.done >= 2)))); // the board shows five, and earlier runs today may fill it
let lone = places[0];
for (const p of places.slice(-60)) if (!(await db.query(api.fog.findsIn, { tile: p.tile })).some((f) => f.q === p.q)) { lone = p; break; }
const linked = await db.query(api.fog.one, { q: five[0].q });
check("a link works for a found place, and not for one nobody has found", linked?.name === five[0].name && (await db.query(api.fog.one, { q: lone.q })) === null);

// Names.
const mine = `Ana ${Math.random().toString(36).slice(2, 8)}`;
await db.mutation(api.names.rename, { key, name: `  ${mine} ` });
await db.mutation(api.fog.move, { key, lat: place.lat, lon: place.lon });
const renamed = [(await db.query(api.fog.block, { block: here.block }))!.people.find((p) => p.id === me.id)?.nick, (await db.query(api.fog.lanterns, { since: Date.now() - 120_000 })).find((l) => l.id === me.id)?.nick];
if (r1.first) renamed.push((await db.query(api.fog.findsIn, { tile: place.tile })).find((f) => f.q === place.q)?.nick);
check("a new name shows on squares, finds and lanterns from before", renamed.every((x) => x === mine));
const old = await db.query(api.fog.lanterns, { since: Date.now() + 60_000 });
check("only lanterns lit since the moment asked for come back", old.length === 0);
check("nobody else can take it", (await refused(db.mutation(api.names.rename, { key: other, name: mine.toUpperCase() }))).includes("already has"));
const no = await Promise.all(["x", "a".repeat(21), "<b>hi</b>", "You", "f u c k", "sh1t"].map((name) => refused(db.mutation(api.names.rename, { key: other, name }))));
check("refuses names that are rude, empty, too long or code", no.every((x) => x !== ""));
await wait(50);
const all = JSON.stringify([await db.query(api.fog.latest, {}), await db.query(api.fog.lanterns, { since: Date.now() - 120_000 }), find, log, pb.people]);
check("nobody's secret key leaks", !all.includes(key) && !all.includes(other));
console.log(bad ? `${bad} FAILED` : "all passed", "as", me.nick, "and", them.nick);
process.exit(bad ? 1 : 0);
