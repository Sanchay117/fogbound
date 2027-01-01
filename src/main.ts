import "@fontsource/averia-serif-libre/400.css";
import "@fontsource-variable/hanken-grotesk";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { Map as GlMap, Marker, setWorkerUrl, type PaddingOptions } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { ConvexError } from "convex/values";
import { PER_BLOCK, bearing, cellAt, km, squareAt, squaresNear, tileAt, tilesNear } from "../shared/grid.ts";
import { SETS, setOf } from "../shared/collections.ts";
import { STOPS, expedition, today } from "../shared/daily.ts";
import { ENOUGH } from "../shared/rules.ts";
import { Card, type Result } from "./card.ts";
import { FogLayer, Veil } from "./fog-layer.ts";
import { Glints } from "./glints.ts";
import { Net, type Find, type Lantern, type Logged, type Trip } from "./net.ts";
import { Places, hint, type Place } from "./places.ts";
import { postcard } from "./postcard.ts";
import { found as counted, oops, smoothness, timed } from "./report.ts";
import { Sky } from "./sky.ts";
import "./snow.ts";
import { TOTALS } from "../shared/totals.ts";
import { Mates, type Mate } from "./mates.ts";
import { VoiceBox } from "./voice.ts";
import { Sound } from "./sound.ts";
import { Where, conditions, far, paintWeather, type Weather } from "./where.ts";

setWorkerUrl(workerUrl);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const LAMP_KM = 7.5; // how far your own light reaches
const LIFT_KM = 7; // and how much of that stays clear for everyone
const LIFT_FROM = 8.8; // no clearing the planet from high up
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lonOf = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;

type View = "space" | "falling" | "ground" | "chart";
let view: View = "space";
let drifting = false;
let steering = false; // the visitor picked the direction
let heading = 0;
let drops = 0;
let flying: Place | null = null;
let pin: { lat: number; lon: number } | null = null;

const fog = new FogLayer();
const veil = new Veil($<HTMLCanvasElement>("veil"));
const sound = new Sound();
const sky = new Sky($<HTMLCanvasElement>("sky"), $("night"), calm, () => sound.thunder());
const places = new Places();
const where = new Where();
const loaded = places.load();
const net = new Net({
  levels: (list) => fog.setLevels(list),
  totals: tally,
  block: (block, open, slowly) => fog.open(block, open, slowly),
  finds: () => paintFinds(),
});

// ---------- the map ----------

const phone = () => innerWidth < 720;
/** What the words on the first screen leave for the planet on a phone. They may overlap its foot a little. */
const free = () => Math.max(innerHeight * 0.38, innerHeight - $("intro").offsetHeight - 58 + 14);
const spacePad = (): PaddingOptions =>
  phone() ? { top: 0, bottom: innerHeight - free(), left: 0, right: 0 } : { top: 0, bottom: 0, left: innerWidth * 0.36, right: 0 };
const groundPad = (): PaddingOptions => ({ top: 0, bottom: phone() ? 210 : 0, left: 0, right: 0 });
const cardPad = (): PaddingOptions => (phone() ? { top: 0, bottom: innerHeight * 0.66, left: 0, right: 0 } : { top: 0, bottom: 0, left: 0, right: 440 });
/** The planet fills the same space whichever latitude faces us: this projection draws it bigger away from the equator. */
const spaceZoom = (lat = 12) => {
  const room = phone() ? Math.min(innerWidth * 0.98, free()) : Math.min(innerWidth * 0.62, innerHeight);
  return Math.log2((room * 0.96 * Math.PI * Math.cos((lat * Math.PI) / 180)) / 512);
};
/** The zoom at which a circle of `radius` km fills `share` of the free part of the screen. */
const fit = (lat: number, radius: number, pad: PaddingOptions, share: number) => {
  const room = Math.min(innerWidth - (pad.left ?? 0) - (pad.right ?? 0), innerHeight - (pad.top ?? 0) - (pad.bottom ?? 0));
  return Math.min(13, Math.max(8.9, Math.log2((40075 * Math.cos((lat * Math.PI) / 180) * room * share) / (512 * radius * 2))));
};
const groundZoom = (lat: number) => fit(lat, LAMP_KM, groundPad(), 0.66);

const none = { type: "FeatureCollection" as const, features: [] };
const map = new GlMap({
  container: "map",
  attributionControl: false,
  renderWorldCopies: false,
  pixelRatio: Math.min(devicePixelRatio, 1.75),
  minZoom: -0.5,
  maxZoom: 13.4,
  maxPitch: 0,
  dragRotate: false,
  center: [24, 12],
  zoom: spaceZoom(),
  style: {
    version: 8,
    projection: { type: "globe" },
    sources: {
      earth: { type: "raster", tileSize: 256, maxzoom: 14, tiles: ["earth://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg"] },
      borders: { type: "geojson", data: none },
      labels: { type: "geojson", data: none },
      finds: { type: "geojson", data: none },
    },
    layers: [{ id: "earth", type: "raster", source: "earth", paint: { "raster-saturation": -0.2, "raster-contrast": -0.04, "raster-brightness-max": 0.97, "raster-fade-duration": 250 } }],
  },
});
map.touchZoomRotate.disableRotation();
map.on("error", (e) => oops("map", e.error));
map.on("webglcontextlost", () => {
  oops("map", new Error("The graphics card dropped the map"));
  // Phones do this when you switch apps. The map rebuilds itself afterwards, all but the fog, so that goes back in here.
  map.once("style.load", () => {
    if (map.getLayer("borders") && !map.getLayer("fog")) map.addLayer(fog, "borders");
    for (const [id, data] of shown) setData(id, data);
  });
});
map.setPadding(spacePad());
map.getCanvas().after($("night"), $("sky")); // above the ground, below the lanterns, so those shine at night
if (import.meta.env.DEV) Object.assign(window, { map, net, places, where, fog, sound, look: () => ({ view, drifting, flying, drops }) });
const shown = new Map<string, unknown[]>(); // what each source holds, in case it changes while the map has no graphics
const setData = (id: string, features: unknown[]) => {
  shown.set(id, features);
  if (map.style) (map.getSource(id) as unknown as { setData(d: unknown): void } | undefined)?.setData({ type: "FeatureCollection", features });
};

const ready = new Promise<void>((r) => map.once("style.load", () => r()));
const halo = { "text-halo-color": "rgba(240,244,243,.92)", "text-halo-width": 1.6 };
void ready.then(() => {
  map.addLayer(fog);
  // Borders and names only show on the way out, when the question is "where am I?".
  map.addLayer({ id: "borders", type: "line", source: "borders", paint: { "line-color": "#16282d", "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.8, 8, 1.6], "line-opacity": ["interpolate", ["linear"], ["zoom"], 2.5, 0, 3.3, 0.6, 7.5, 0.6, 9, 0] } });
  map.addLayer({
    id: "labels", type: "symbol", source: "labels", minzoom: 2.9, maxzoom: 9,
    layout: {
      "text-field": ["get", "name"], "text-font": ["case", ["get", "land"], ["literal", ["Averia Serif Libre"]], ["literal", ["Hanken Grotesk Variable"]]],
      "text-size": ["case", ["get", "land"], 19, 13], "text-max-width": 7, "text-padding": 6, "symbol-sort-key": ["get", "rank"],
    },
    paint: { "text-color": "#16282d", ...halo },
  });
  map.addLayer({
    id: "finds", type: "circle", source: "finds",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, ["case", ["get", "wonder"], 2.6, 1.8], 9, 5.5], "circle-color": "#ffb43c", "circle-blur": 0.25,
      "circle-stroke-color": "rgba(255,243,214,.9)", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 1, 0.6, 9, 2],
    },
  });
  // A ring around the ones where somebody left their voice, like a sound going out.
  map.addLayer({
    id: "voices", type: "circle", source: "finds", filter: ["get", "voiced"],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 4.5, 9, 13], "circle-color": "rgba(0,0,0,0)",
      "circle-stroke-color": "#ffcf7a", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 1, 0.9, 9, 2.2], "circle-stroke-opacity": 0.85,
    },
  }, "finds");
  map.addLayer({
    id: "find-names", type: "symbol", source: "finds", minzoom: 4.5,
    layout: { "text-field": ["get", "name"], "text-font": ["Averia Serif Libre"], "text-size": ["interpolate", ["linear"], ["zoom"], 5, 13, 11, 19], "text-max-width": 8, "text-anchor": "bottom", "text-offset": [0, -0.6], "symbol-sort-key": ["-", ["get", "at"]] },
    paint: { "text-color": "#16282d", ...halo },
  });
});

const mapped = where.load().then(async () => {
  await ready;
  setData("borders", where.countries.flatMap((c) => c.rings.map((r) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: r } }))));
  setData("labels", [
    ...where.countries.map((c) => ({ type: "Feature", properties: { name: c.name, land: true, rank: c.rank }, geometry: { type: "Point", coordinates: c.at } })),
    ...where.cities.slice(0, 900).map((c, i) => ({ type: "Feature", properties: { name: c.name, land: false, rank: 4 + i / 90 }, geometry: { type: "Point", coordinates: [c.lon, c.lat] } })),
  ]);
});

// ---------- what everyone shares ----------

function tally() {
  const n = net.finds;
  const others = mates?.list.length ?? 0;
  $("tally").textContent = places.total
    ? `${n ? `${n.toLocaleString("en")} of ${places.total.toLocaleString("en")} places found so far.` : `${places.total.toLocaleString("en")} places, and nobody has found one yet.`}${others ? ` ${others === 1 ? "One other person is" : `${others} others are`} out there now. Tap a lantern to join them.` : n ? " Tap a light on the globe to visit one." : ""}`
    : "";
}
void loaded.then(tally);
void net.start().then(() => (showLamps(), showMe())).catch((e) => {
  oops("hello", e);
  $("tally").textContent = "Can't reach the others right now. Trying again…";
});

let latest: Find[] = [];
const mine = new Map<number, Logged>();
const found = new Set<number>(); // by anybody, as far as we know
const full = new Set<number>(); // regions where this visitor has made their ten discoveries today
function paintFinds() {
  const all = new Map([...latest, ...net.nearbyFinds(), ...mine.values()].map((f) => [f.q, f]));
  for (const q of all.keys()) found.add(q);
  const features = [...all.values()].map((f) => ({ type: "Feature", geometry: { type: "Point", coordinates: [f.lon, f.lat] }, properties: { q: f.q, name: f.name, at: f.at / 1e6, wonder: f.wonder, voiced: f.voiced } }));
  void ready.then(() => setData("finds", features));
}
const entry = (f: Find, by: string, go: () => void) => {
  const b = document.createElement("button");
  b.append(Object.assign(document.createElement("span"), { className: "title", textContent: f.name }), by);
  b.onclick = go;
  const li = document.createElement("li");
  li.append(b);
  return li;
};
let heardFrom = Infinity;
net.onLatest((list) => {
  const news = list.filter((f) => f.at > heardFrom && f.explorer !== net.me?.id);
  heardFrom = Math.max(heardFrom === Infinity ? 0 : heardFrom, ...list.map((f) => f.at));
  latest = list;
  paintFinds();
  $("latest").hidden = !list.length;
  $("latest-list").replaceChildren(...list.slice(0, 3).map((f) => entry(f, `${f.kind}, by ${f.explorer === net.me?.id ? "you" : f.nick}${f.voiced ? ", with a voice" : ""}`, () => visit(f))));
  if (news.length) tell(`${news[0].nick} just discovered ${news[0].name}`);
});
net.onLogbook((list) => {
  for (const f of list) mine.set(f.q, f);
  paintFinds();
  showMe();
  paintSets();
  $("log-list").replaceChildren(...list.map((f) => entry(f, `${f.kind}, ${f.first ? "discovered by you" : `discovered by ${f.nick}`}${f.voiced ? ", with a voice" : ""}`, () => {
    $<HTMLDialogElement>("log").close();
    visit(f);
  })));
});
/** Your name and how much you have found, in the corner. A press opens both. */
function showMe() {
  if (!net.me) return;
  const n = mine.size;
  const count = n ? `${n} ${n === 1 ? "find" : "finds"}` : "Change name";
  $("finds").hidden = false;
  $("me").textContent = net.me.nick;
  $("count").textContent = count;
  $("finds").setAttribute("aria-label", `You are ${net.me.nick}. ${n ? `${count}. See them, or change your name` : count}.`);
  $("log-title").textContent = n ? "Your finds" : "Your name";
  $("newest").hidden = !n;
}
const ONLY_FOUND = "You can only choose places somebody has found. Drop in to find new ones.";
let hush = 0;
function tell(text: string) {
  $("news").textContent = text;
  $("news").classList.add("on");
  clearTimeout(hush);
  hush = window.setTimeout(() => $("news").classList.remove("on"), 6000);
}

// ---------- other people ----------

let lanterns: Lantern[] = [];
let company: string | null = null; // who we are following
const greeted = new Set<string>();
const mates = new Mates(map, (m) => void join(m));
if (import.meta.env.DEV) Object.assign(window, { mates });
net.onLanterns((list) => ((lanterns = list), showLamps()));
setInterval(showLamps, 15_000);
function showLamps() {
  if (!net.me) return; // or our own lantern would look like someone else's
  const before = mates.list.length;
  mates.set(lanterns, net.me.id);
  if (mates.list.length !== before) tally();
}
/** Go where they are and keep up with them. */
async function join(m: Mate) {
  if (card.open || view === "falling") return;
  company = m.id;
  steering = false;
  flying = null;
  goal = null;
  const c = map.getCenter();
  if (view !== "ground" || km(c.lat, c.lng, m.to.lat, m.to.lon) > 90) await land(m.to.lat - 3 / 111.2, m.to.lon, true);
  else setDrift(true);
  if (company === m.id) tell(`Following ${m.nick}.`);
}
function part() {
  company = null;
}
/** Keeps up with whoever we follow, and says who else is close. */
function keepUp(lat: number, lon: number) {
  const b = $<HTMLButtonElement>("mate");
  const m = mates.get(company);
  if (company && !m) {
    part();
    tell("They have gone home. You are on your own again.");
  }
  if (m) {
    const away = km(lat, lon, m.to.lat, m.to.lon);
    if (!card.open && !busy && away > 90) void join(m);
    else if (away > 1) heading = (bearing(lat, lon, m.to.lat, m.to.lon) * Math.PI) / 180;
    if (calm && !card.open && away > 4) map.jumpTo({ center: [m.to.lon, m.to.lat - 2 / 111.2] });
    b.textContent = `Following ${m.nick}. Go my own way`;
    b.hidden = false;
    return;
  }
  const near = mates.nearest(lat, lon);
  b.hidden = !near || near.away > 400;
  if (b.hidden) return;
  b.textContent = `Follow ${near.m.nick}, ${far(near.away)} away`;
  if (near.away < 60 && !greeted.has(near.m.id)) {
    greeted.add(near.m.id);
    tell(`${near.m.nick} is exploring close by.`);
  }
}
$("mate").onclick = () => {
  if (company) return void part();
  const c = map.getCenter();
  const near = mates.nearest(c.lat, lonOf(c.lng));
  if (near) void join(near.m);
};

// ---------- collections, today's five, and links from friends ----------

const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const line = (cls: string, text: string) => Object.assign(document.createElement("span"), { className: cls, textContent: text });
function paintSets() {
  const have = new Map<string, number>();
  for (const f of mine.values()) have.set(setOf(f.kind), (have.get(setOf(f.kind)) ?? 0) + 1);
  $("sets").hidden = !have.size;
  const rows = [...have].sort((a, b) => b[1] - a[1]).map(([name, n]) => {
    const goal = [3, 10, 25, 50, 100, 250].find((g) => g > n) ?? TOTALS[name];
    const li = document.createElement("li");
    const bar = line("bar", "");
    bar.style.setProperty("--done", String(Math.min(1, n / goal)));
    li.append(line("title", name), line("sum", `${n} of ${(TOTALS[name] ?? 0).toLocaleString("en")}, ${goal - n} more to reach ${goal}`), bar);
    return li;
  });
  const left = SETS.length - [...have.keys()].filter((n) => n !== "Everything else").length;
  if (left > 0) rows.push(Object.assign(document.createElement("li"), { className: "rest", textContent: `${left} more kinds you haven't started.` }));
  $("set-list").replaceChildren(...rows);
}

let goal: { q: number } | null = null; // the place somebody asked for. Its card opens even if they have been there before.
let five: Place[] = [];
let trip: Trip | null = null;
let day = 0;
let leaveDay: (() => void) | null = null;
/** Everyone gets the same five each day. Starts again at midnight UTC, even in a page left open. */
async function newDay() {
  if (day === today()) return;
  day = today();
  await loaded;
  five = expedition(day).flatMap((q) => places.wonders.find((p) => p.q === q) ?? []);
  leaveDay?.();
  leaveDay = net.onExpedition(day, (t) => {
    trip = t;
    paintTrip();
  }) as unknown as () => void;
}
void newDay();
setInterval(() => void newDay(), 60_000);
const nowOnTrip = async (q: number) => {
  const had = trip?.done ?? [];
  if (!had.includes(q)) tell(had.length + 1 === STOPS ? "That's all five for today." : `${had.length + 1} of today's five.`);
};
function paintTrip() {
  if (!trip || five.length < STOPS) return;
  const n = trip.done.length;
  $("today").hidden = false;
  $("today").textContent = n === STOPS ? "Today's five: all found" : n ? `Today's five: ${n} found, ${STOPS - n} to go` : "Or look for today's five";
  const hours = Math.ceil((86_400_000 - (Date.now() % 86_400_000)) / 3_600_000);
  $("trip-about").textContent = `Everyone on Earth is looking for the same five places today. New ones in ${hours} ${hours === 1 ? "hour" : "hours"}.`;
  $("trip-list").replaceChildren(...five.map((p) => {
    const li = document.createElement("li");
    const done = trip!.done.includes(p.q);
    li.className = done ? "done" : "";
    li.append(line("title", done ? p.name : hint(p)), done ? p.kind : "still hidden from you");
    return li;
  }));
  $("trip-best").replaceChildren(...(trip.best.length ? [Object.assign(document.createElement("h3"), { textContent: "Furthest today" }), ...trip.best.map((b) => Object.assign(document.createElement("p"), { textContent: `${b.you ? "You" : b.nick}, ${b.done} of ${STOPS}` }))] : []));
  $("trip-go").hidden = n === STOPS;
  $("trip-go").textContent = n ? "Go to the next one" : "Start";
}
$("today").onclick = () => (paintTrip(), $<HTMLDialogElement>("trip").showModal());
$("trip-shut").onclick = () => $<HTMLDialogElement>("trip").close();
$("trip-go").onclick = () => {
  $<HTMLDialogElement>("trip").close();
  const next = five.find((p) => !trip?.done.includes(p.q));
  if (next) void dropAnywhere(next);
};

let invited: Find | null = null;
const PITCH = $("pitch").textContent!;
/** A friend's link names one place. The first screen says so, and the button goes there. */
function greet() {
  $("pitch").textContent = invited ? `${invited.nick} was the first to find ${invited.name}. Drop in and see it, then find something nobody has.` : PITCH;
  $("drop").textContent = invited ? "Take me there" : "Drop me somewhere";
}
const sentTo = Number(new URLSearchParams(location.search).get("at"));
if (Number.isSafeInteger(sentTo) && sentTo > 0) net.one(sentTo).then((f) => ((invited = f), greet())).catch((e) => oops("link", e));

// ---------- falling, drifting, going back up ----------

const show = (v: View) => (document.body.dataset.view = view = v);
const setDrift = (on: boolean) => {
  drifting = on && !calm;
  $("drift").textContent = drifting ? "Stop" : "Drift";
  $("drift").setAttribute("aria-pressed", String(drifting));
};
const card = new Card($("card"), () => void leaveCard(), () => openLog(true));

/** Falls through the fog and lands at a point. */
const land = (lat: number, lon: number, together = false) => {
  if (view === "falling") return Promise.resolve();
  if (!together) part();
  return timed("Drop through the fog", () => fall(lat, lon));
};
/** Lands right at a place that was picked by name: from a link, a list or the globe. */
function visit(f: { q: number; lat: number; lon: number }) {
  if (view === "falling") return;
  goal = f;
  void land(f.lat, f.lon);
}
async function fall(lat: number, lon: number) {
  await ready;
  if ((view as View) === "falling") return;
  setDrift(false);
  steering = false;
  flying = null;
  card.hide();
  drops++;
  sound.falling();
  void places.around(lat, lon);
  net.watchTiles(tilesNear(lat, lon, 4));
  const zoom = groundZoom(lat);
  const far = map.getZoom() > 4;
  show("falling");
  trail = null;
  if (calm) map.jumpTo({ center: [lon, lat], zoom, padding: groundPad() });
  else {
    if (far) {
      ramp(1, 700);
      await wait(700);
      map.jumpTo({ center: [lon - 14, Math.max(-60, Math.min(70, lat - 5))], zoom: 3, padding: groundPad() });
    }
    map.easeTo({ center: [lon, lat], zoom: 4.6, padding: groundPad(), duration: far ? 1200 : 2100, easing: (t) => t * t * (3 - 2 * t) });
    if (!far) {
      await wait(1000);
      ramp(1, 1000);
    }
    await wait(1150);
    map.jumpTo({ center: [lon, lat], zoom: zoom - 1.2 });
    await Promise.race([new Promise((r) => map.once("idle", r)), wait(1000)]);
    map.easeTo({ zoom, duration: 3200, easing: (t) => 1 - (1 - t) ** 3 });
    ramp(0, 2000);
    await wait(1300);
  }
  show("ground");
  pin = { lat, lon };
  lift();
  look(true);
  void settle();
}
async function settle() {
  await wait(calm ? 0 : 2600);
  smoothness(() => view === "ground");
  if (view === "ground" && !flying && !card.open) setDrift(true);
}
/** Starts a few kilometres short of something, so there is a glint to follow. */
async function dropAnywhere(near?: Place) {
  $<HTMLButtonElement>("drop").disabled = true;
  await loaded;
  goal = near ?? null;
  const p = near ?? await places.pick((p) => found.has(p.q) || full.has(tileAt(p.lat, p.lon)), drops);
  $<HTMLButtonElement>("drop").disabled = false;
  const way = ((phone() ? -25 + Math.random() * 50 : 20 + Math.random() * 60) * Math.PI) / 180;
  const off = (phone() ? 9.5 : 10.5) + Math.random();
  const lat = p.lat - (off * Math.cos(way)) / 111.2;
  await land(Math.max(-84, Math.min(84, lat)), lonOf(p.lon - (off * Math.sin(way)) / (111.2 * Math.cos((lat * Math.PI) / 180))));
}
/** Travels over the ground to a glint, clearing a path on the way. */
function follow(p: Place) {
  if (card.open) return;
  if (view !== "ground") return void land(p.lat, p.lon);
  const c = map.getCenter();
  const away = km(c.lat, c.lng, p.lat, p.lon);
  setDrift(false);
  part();
  steering = false;
  flying = p;
  const duration = calm ? 0 : Math.min(7500, Math.max(1300, 900 + away * 65));
  map.easeTo({ center: [c.lng + (((p.lon - c.lng + 540) % 360) - 180), p.lat], zoom: groundZoom(p.lat), duration, easing: (t) => t * t * (3 - 2 * t), essential: true });
}
function up() {
  setDrift(false);
  part();
  flying = null;
  card.hide();
  show("space");
  const c = map.getCenter();
  const lat = Math.max(-35, Math.min(35, c.lat));
  map.flyTo({ center: [c.lng, lat], zoom: spaceZoom(lat), padding: spacePad(), duration: calm ? 0 : 3000, essential: true });
}

// ---------- where am I? ----------

const pinEl = Object.assign(document.createElement("div"), { className: "pin", textContent: "You are here" });
const pinMark = new Marker({ element: pinEl, anchor: "bottom", opacityWhenCovered: "0" });
function toChart() {
  const c = map.getCenter();
  if (view === "ground") pin = { lat: c.lat, lon: lonOf(c.lng) };
  setDrift(false);
  part();
  flying = null;
  card.hide();
  show("chart");
  map.flyTo({ center: [c.lng, c.lat], zoom: 4.3, padding: groundPad(), duration: calm ? 0 : 2200, essential: true });
}
function backDown() {
  if (!pin) return up();
  show("ground");
  map.flyTo({ center: [pin.lon, pin.lat], zoom: groundZoom(pin.lat), padding: groundPad(), duration: calm ? 0 : 2200, essential: true });
  setTimeout(() => view === "ground" && !card.open && !flying && setDrift(true), calm ? 0 : 3200);
}

// ---------- reaching a place ----------

let busy = false;
let skipUntil = 0;
async function reach(p: Place) {
  busy = true;
  flying = null;
  setDrift(false);
  const c = map.getCenter();
  let r: Result;
  try {
    r = await net.discover(p.q, c.lat, lonOf(c.lng));
  } catch (e) {
    if (!(e instanceof ConvexError)) oops("discover", e, p); // a ConvexError only means "not yet"
    else if (e.data === ENOUGH) {
      full.add(tileAt(p.lat, p.lon));
      tell(ENOUGH);
    }
    skipUntil = Date.now() + 2500; // a moment later, try again
    busy = false;
    return;
  }
  const isMine = net.nearbyFinds().find((f) => f.q === p.q)?.explorer === net.me?.id || r.first;
  found.add(p.q);
  if (!r.again) counted(p.kind, r.first);
  seen.add(p.q);
  fog.roll(p.lat, p.lon, p.roll);
  if (!r.again) sound.chime(r.first);
  const set = setOf(p.kind);
  const have = new Set([...mine.values()].filter((f) => setOf(f.kind) === set).map((f) => f.q)).add(p.q).size;
  if (goal?.q === p.q) goal = null;
  const next = five.find((x) => x.q !== p.q && !trip?.done.includes(x.q));
  const onTrip = five.some((x) => x.q === p.q) && !!next;
  if (five.some((x) => x.q === p.q)) void nowOnTrip(p.q);
  card.show(p, r, isMine, net.me, {
    voice: new VoiceBox(p, isMine, net, sound, tell),
    tally: ` (your ${nth(have)} of ${(TOTALS[set] ?? 0).toLocaleString("en")} ${set.toLowerCase()})`,
    next: onTrip ? () => (card.hide(), void dropAnywhere(next)) : undefined,
    send: (fact, shot) => void postcard(p, r.first && net.me ? net.me.nick : r.nick, fact, shot, where).catch((e) => oops("postcard", e, p)),
  });
  const pad = cardPad();
  map.easeTo({ center: [c.lng + (((p.lon - c.lng + 540) % 360) - 180), p.lat], zoom: fit(p.lat, p.roll, pad, 0.96), padding: pad, duration: calm ? 0 : 3000, easing: (t) => 1 - (1 - t) ** 3, essential: true });
  busy = false;
}
const seen = new Set<number>(); // opened this visit, so the card doesn't pop up again on its own
async function leaveCard() {
  card.hide();
  const c = map.getCenter();
  pin = { lat: c.lat, lon: lonOf(c.lng) };
  map.easeTo({ center: c, zoom: groundZoom(c.lat), padding: groundPad(), duration: calm ? 0 : 1400, essential: true });
  await wait(calm ? 0 : 1600);
  if (view === "ground" && !flying && !card.open) setDrift(true);
}

// ---------- every frame ----------

let rampFrom = 0;
let rampTo = 0;
let rampAt = 0;
let rampMs = 1;
function ramp(to: number, ms: number) {
  rampFrom = veil.density;
  rampTo = to;
  rampAt = performance.now();
  rampMs = ms;
}
const glints = new Glints($("glints"), map, follow);
let last = performance.now();
let avoid: { left: number; top: number; right: number; bottom: number }[] = [];
function frame(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (rampAt) {
    const t = Math.min(1, (now - rampAt) / rampMs);
    veil.density = rampFrom + (rampTo - rampFrom) * (t * t * (3 - 2 * t));
    if (t === 1) rampAt = 0;
  }
  veil.draw(now);
  const lit = (view === "ground" || view === "falling") && map.getZoom() > 7.5 ? LAMP_KM : 0;
  fog.lamp += (lit - fog.lamp) * Math.min(1, dt * 3);
  if (!calm && !map.isMoving()) {
    const c = map.getCenter();
    if (view === "space") map.setCenter([c.lng + dt * 2.4, c.lat]);
    else if (view === "ground" && drifting && !card.open) {
      // About 34 pixels a second, whatever the zoom. Faster to catch up with somebody, and still once beside them.
      const m = mates.get(company);
      const gap = m ? km(c.lat, c.lng, m.to.lat, m.to.lon) : 0;
      const pace = m ? Math.max(0, Math.min(4, (gap - 2) / 3)) : 1;
      const deg = (34 * pace * dt * 360) / (512 * 2 ** map.getZoom());
      map.setCenter([c.lng + Math.sin(heading) * deg, Math.max(-80, Math.min(80, c.lat + Math.cos(heading) * deg * Math.cos((c.lat * Math.PI) / 180)))]);
    }
  }
  mates.glide(dt);
  const pad = groundPad().bottom ?? 0;
  glints.place({ left: 34, top: 60, right: innerWidth - 34, bottom: innerHeight - pad - 46 }, avoid, view === "ground" && !card.open);
  const mid = map.getCenter();
  const spot = map.project(mid);
  const perKm = (512 * 2 ** map.getZoom()) / (40075 * Math.cos((mid.lat * Math.PI) / 180));
  sky.draw(dt, view === "ground" && map.getZoom() > 7.5, mid.lat, lonOf(mid.lng), spot.x, spot.y, LAMP_KM * perKm, card.open);
  map.triggerRepaint();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- a few times a second ----------

let trail: { lat: number; lon: number } | null = null;
const asked = new Map<number, number>();
/** Lifts the fog along the way travelled since last time. */
function lift() {
  if (view !== "ground" || map.getZoom() < LIFT_FROM) return void (trail = null);
  const c = map.getCenter();
  const at = { lat: c.lat, lon: lonOf(c.lng) };
  const from = trail && km(trail.lat, trail.lon, at.lat, at.lon) < 120 ? trail : at;
  trail = at;
  const steps = Math.ceil(km(from.lat, from.lon, at.lat, at.lon) / 3.5);
  const now = Date.now();
  const want = new Map<number, number[]>();
  let n = 0;
  for (let s = steps; s >= 0 && n < 150; s--) {
    const t = steps ? s / steps : 1;
    const lat = from.lat + (at.lat - from.lat) * t;
    const lon = lonOf(from.lon + ((((at.lon - from.lon + 540) % 360) + 360) % 360 - 180) * t);
    for (const { block, i } of squaresNear(lat, lon, LIFT_KM)) {
      const id = block * PER_BLOCK + i;
      if (fog.isOpen(block, i) || now - (asked.get(id) ?? 0) < 5000) continue;
      asked.set(id, now);
      want.set(block, [...(want.get(block) ?? []), i]);
      n++;
    }
  }
  if (!n) return;
  // Drawn straight away. The server's answer arrives a moment later and says the same.
  for (const [block, list] of want) fog.open(block, list, true);
  const ids = [...want].flatMap(([block, list]) => list.map((i) => block * PER_BLOCK + i));
  void net.lift(at.lat, at.lon, ids).catch((e) => e instanceof ConvexError || oops("lift", e));
}

/** Follows what is going on in the blocks on screen that anybody has been to. */
function watch() {
  const z = map.getZoom();
  if (z < 5.2 || view === "falling") return;
  const c = map.getCenter();
  const lon = lonOf(c.lng);
  const reach = Math.min(7, ((Math.hypot(innerWidth, innerHeight) / 2) * 360 * Math.cos((c.lat * Math.PI) / 180)) / (512 * 2 ** z));
  const near: [number, number][] = [];
  for (let y = -Math.ceil(reach); y <= Math.ceil(reach); y++)
    for (let x = -Math.ceil(reach); x <= Math.ceil(reach); x++) {
      const la = c.lat + y;
      if (Math.abs(la) > 89) continue;
      const b = cellAt(la, lonOf(lon + x / Math.max(0.1, Math.cos((la * Math.PI) / 180))));
      if (net.levels.has(b)) near.push([b, Math.hypot(x, y)]);
    }
  near.sort((a, b) => b[1] - a[1]); // nearest last, so they are dropped last
  net.watchBlocks([...near.slice(-120).map(([b]) => b), cellAt(c.lat, lon)]);
  net.watchTiles(tilesNear(c.lat, lon, 4));
}

let lookedAt = { lat: 99, lon: 999 };
let asOf = 0;
let weather: { lat: number; lon: number } | null = null;
let air: Weather | null = null;
let shore = 0;
/** The words in the corner: where this is, what it is like there now, and who cleared it. */
function look(force = false) {
  if (view !== "ground" && view !== "chart") return;
  const c = map.getCenter();
  const at = view === "chart" && pin ? pin : { lat: c.lat, lon: lonOf(c.lng) };
  if (view === "ground") {
    const s = squareAt(at.lat, at.lon);
    const by = net.discoverer(s.block, s.i);
    const text = by ? `This square was discovered by ${by.id === net.me?.id ? "you" : by.nick}.` : "";
    if ($("who").textContent !== text) $("who").textContent = text;
  }
  const moved = km(at.lat, at.lon, lookedAt.lat, lookedAt.lon);
  if (!force && (moved < 1.5 || Date.now() - asOf < 400)) return;
  asOf = Date.now();
  lookedAt = at;
  if (where.cities.length) {
    const d = where.describe(at.lat, at.lon);
    $("title").textContent = d.title;
    $("land").textContent = d.land ?? "Open sea";
    $("where-text").textContent = view === "chart" ? (pin ? "Back down" : "Back to space") : (d.land ?? "At sea");
    where.drawGlobe($<HTMLCanvasElement>("globe"), at.lat, at.lon);
    shore = where.sea(at.lat, at.lon);
  }
  if (!weather || km(at.lat, at.lon, weather.lat, weather.lon) > 45) {
    weather = at;
    const odd = where.oddities(at.lat, at.lon);
    $("odd").textContent = odd[Math.floor(Math.random() * odd.length)] ?? "";
    $("height").textContent = "";
    paintWeather($("now"), null);
    sky.set((air = null));
    conditions(at.lat, at.lon).then((w) => {
      if (weather !== at) return;
      paintWeather($("now"), w);
      sky.set((air = w));
      $("height").textContent = w?.height ? `, ${w.height}` : "";
    }).catch((e) => oops("weather", e));
  }
}
void mapped.then(() => look(true));

function tick() {
  if (view === "ground" && !map.isMoving() && map.getZoom() < 7.8) (show("chart"), look(true));
  else if (view === "chart" && !map.isMoving()) {
    if (map.getZoom() >= 8.8) {
      // Zooming in is a way back down, or to something already found. Fresh ground only comes from a drop.
      const c = map.getCenter();
      const known = [...latest, ...net.nearbyFinds(), ...mine.values()].find((f) => km(c.lat, c.lng, f.lat, f.lon) < 30);
      if (pin && km(c.lat, c.lng, pin.lat, pin.lon) < 60) {
        show("ground");
        pin = { lat: c.lat, lon: lonOf(c.lng) };
        map.easeTo({ padding: groundPad(), duration: 300 });
        look(true);
      } else if (known) void land(known.lat, known.lon);
      else {
        tell(ONLY_FOUND);
        map.easeTo({ zoom: 5.5, duration: calm ? 0 : 900 });
      }
    } else if (map.getZoom() < 2.6) up();
  } else if (view === "space" && !map.isMoving() && map.getZoom() > spaceZoom(map.getCenter().lat) + 1.4) {
    pin = null;
    show("chart");
    look(true);
  }
  if (view === "chart" && pin) pinMark.setLngLat([pin.lon, pin.lat]).addTo(map);
  else pinMark.remove();
  const chart = view === "chart";
  $("where-text").textContent = chart ? (pin ? "Back down" : "Back to space") : ($("land").textContent || "Where am I?");
  lift();
  watch();
  look();
  const wet = air?.icon === "rain" || air?.icon === "storm";
  sound.around(view === "ground" ? { wind: air?.wind ?? 8, rain: wet ? air!.amount : 0, snow: air?.icon === "snow" ? 1 : 0, sea: shore, high: false } : { wind: 0, rain: 0, snow: 0, sea: 0, high: true });
  if (view !== "ground") return;
  const c = map.getCenter();
  const lon = lonOf(c.lng);
  void places.around(c.lat, lon);
  const near = places.near(c.lat, lon, 420);
  const fresh = near.filter(({ p }) => p.q === goal?.q || (!found.has(p.q) && !mine.has(p.q) && !full.has(tileAt(p.lat, p.lon))));
  glints.set(fresh, c.lat, lon);
  keepUp(c.lat, lon);
  if (drifting && !company && !steering && fresh[0]) heading = (bearing(c.lat, lon, fresh[0].p.lat, fresh[0].p.lon) * Math.PI) / 180;
  if (!card.open) avoid = [$("ground"), $("where"), $("finds"), $("sound"), ...($("news").classList.contains("on") ? [$("news")] : [])].map((e) => e.getBoundingClientRect()).filter((r) => r.width).map((r) => ({ left: r.left - 20, right: r.right + 20, top: r.top - (phone() ? 36 : 26), bottom: r.bottom + (phone() ? 36 : 26) }));
  if (busy || card.open || Date.now() < skipUntil || map.getZoom() < LIFT_FROM) return;
  // Close enough to see it? Places you have been to only open again if you fly to them.
  const here = near.find(({ p, away }) => away < Math.max(2.4, Math.min(8, p.roll * 0.4)) && (p.q === goal?.q || (flying ? p.q === flying.q : !seen.has(p.q) && !mine.has(p.q))) && (found.has(p.q) || !full.has(tileAt(p.lat, p.lon))));
  if (here && !(flying && map.isMoving() && here.away > 1.2)) void reach(here.p);
  else if (flying && !map.isMoving()) flying = null;
}
setInterval(tick, 250);

let sent = "";
let sentAt = 0;
setInterval(() => {
  if (view !== "ground" || document.hidden) return;
  // Nobody around to see it move? Then now and then will do. Standing still also counts as being here.
  const since = Date.now() - sentAt;
  if (since < (mates.list.length ? 3500 : 14_000)) return;
  const c = map.getCenter();
  const at = `${c.lat.toFixed(2)},${c.lng.toFixed(2)}`;
  if (at === sent && since < 50_000) return;
  sent = at;
  sentAt = Date.now();
  void net.move(c.lat, lonOf(c.lng)).catch(() => {});
}, 4000);

// ---------- controls ----------

$("drop").onclick = () => {
  if (!invited) return void dropAnywhere();
  const place = invited;
  invited = null;
  history.replaceState(null, "", location.pathname);
  greet();
  visit(place);
};
$("again").onclick = () => void dropAnywhere();
$("up").onclick = up;
$("drift").onclick = () => {
  part();
  setDrift(!drifting);
};
const showSound = () => $("sound").setAttribute("aria-pressed", String(sound.on));
showSound();
$("sound").onclick = () => (sound.toggle(), showSound());
for (const ev of ["click", "keydown"] as const) addEventListener(ev, () => sound.start(), { once: true, capture: true });
$("where").onclick = () => (view === "chart" ? backDown() : toChart());
/** Everything you found, and the name others see on it. */
function openLog(naming = false) {
  const box = $<HTMLInputElement>("name");
  box.value = net.me?.nick ?? "";
  $("name-says").textContent = "";
  $<HTMLDialogElement>("log").showModal();
  if (naming) box.select();
  else $("log").querySelector<HTMLElement>(".go")?.focus();
}
$("finds").onclick = () => openLog(!mine.size);
$("naming").onsubmit = async (e) => {
  e.preventDefault();
  const says = $("name-says");
  says.textContent = "Saving…";
  const problem = await net.rename($<HTMLInputElement>("name").value);
  says.textContent = problem ?? `Done. Everyone now sees “Discovered by ${net.me!.nick}”.`;
  says.classList.toggle("bad", !!problem);
  if (!problem) {
    card.renamed(net.me!.nick);
    showMe();
  }
};
for (const ev of ["dragstart", "zoomstart"] as const)
  map.on(ev, (e) => {
    if (!(e as { originalEvent?: Event }).originalEvent) return;
    setDrift(false);
    part();
    flying = null;
  });
map.on("click", (e) => {
  if (view === "falling" || card.open) return;
  const hit = map.getLayer("finds") && map.queryRenderedFeatures([[e.point.x - 12, e.point.y - 12], [e.point.x + 12, e.point.y + 12]], { layers: ["finds", "find-names"] })[0];
  if (hit) {
    const [lon, lat] = (hit.geometry as unknown as { coordinates: [number, number] }).coordinates;
    void places.around(lat, lon).then(() => {
      const q = Number(hit.properties.q);
      const p = places.byId(q, lat, lon);
      if (p && view === "ground") follow(p);
      else visit({ q, lat, lon });
    });
  } else if (view === "space") void dropAnywhere();
  else if (view === "chart") tell(ONLY_FOUND);
});
addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]")) return; // the logbook or a photo has the keys
  if (e.key === "Escape" && card.open) return void leaveCard();
  const turn: Record<string, number> = { ArrowUp: 0, ArrowRight: Math.PI / 2, ArrowDown: Math.PI, ArrowLeft: -Math.PI / 2 };
  if (view === "ground" && !card.open && e.key in turn) {
    heading = turn[e.key];
    steering = true;
    part();
    flying = null;
    setDrift(true);
    e.preventDefault();
    e.stopPropagation();
  }
}, true);
new ResizeObserver(() => {
  if (phone() && view === "space" && !map.isMoving()) map.jumpTo({ zoom: spaceZoom(map.getCenter().lat), padding: spacePad() });
}).observe($("intro"));
addEventListener("resize", () => {
  if (view === "space") map.jumpTo({ zoom: spaceZoom(map.getCenter().lat), padding: spacePad() });
  else if (!card.open) map.setPadding(groundPad());
});
