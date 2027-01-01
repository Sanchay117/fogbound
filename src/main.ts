import "@fontsource/averia-serif-libre/400.css";
import "@fontsource/averia-serif-libre/400-italic.css";
import "@fontsource-variable/hanken-grotesk";
import "@fontsource/spline-sans-mono/400.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { Map as GlMap, Marker, setWorkerUrl, type PaddingOptions } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { ConvexError } from "convex/values";
import { LAND_SQUARES } from "../shared/land.ts";
import { cellAt, km } from "../shared/grid.ts";
import { FogLayer, Veil } from "./fog-layer.ts";
import { Net, type Lantern, type Named, type Square } from "./net.ts";
import { Spots, type Spot } from "./spots.ts";

setWorkerUrl(workerUrl);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const CLEAR_FROM_ZOOM = 7;

const net = new Net();
const spots = new Spots();
const fog = new FogLayer();
const veil = new Veil($<HTMLCanvasElement>("veil"));
let view: "space" | "falling" | "ground" = "space";
let drifting = false;
let heading = 0;
let drops = 0;

const phone = () => innerWidth < 720;
const spacePad = (): PaddingOptions =>
  phone() ? { top: 0, bottom: innerHeight * 0.45, left: 0, right: 0 } : { top: 0, bottom: 0, left: innerWidth * 0.36, right: 0 };
// On a phone the panel covers the bottom, so the place you land on sits above it.
const groundPad = (): PaddingOptions => ({ top: 0, bottom: phone() ? 230 : 0, left: 0, right: 0 });
const spaceZoom = () => {
  const room = phone() ? Math.min(innerWidth * 0.98, innerHeight * 0.52) : Math.min(innerWidth * 0.62, innerHeight);
  return Math.log2((room * 0.94 * Math.PI) / 512);
};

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
      earth: {
        type: "raster",
        tileSize: 256,
        maxzoom: 14,
        tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg"],
      },
      names: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    },
    layers: [
      { id: "earth", type: "raster", source: "earth", paint: { "raster-saturation": -0.12, "raster-contrast": -0.06, "raster-fade-duration": 250 } },
    ],
  },
});
map.touchZoomRotate.disableRotation();
map.setPadding(spacePad());
if (import.meta.env.DEV) Object.assign(window, { map, net, spots, fog });

const ready = new Promise<void>((r) => map.once("style.load", () => r()));
void ready.then(() => {
  map.addLayer(fog);
  map.addLayer({
    id: "names",
    type: "symbol",
    source: "names",
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["Averia Serif Libre"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 1, 12, 9, 20],
      "text-max-width": 8,
      "text-anchor": "bottom",
      "text-offset": [0, -0.7],
      "symbol-sort-key": ["-", ["get", "at"]],
    },
    paint: { "text-color": "#16282d", "text-halo-color": "rgba(240,244,243,.9)", "text-halo-width": 1.6 },
  });
});

// ---------- what everyone shares ----------

function tally() {
  $("tally").textContent = net.land
    ? `${net.land.toLocaleString("en")} of ${LAND_SQUARES.toLocaleString("en")} squares of land cleared so far.`
    : `All ${LAND_SQUARES.toLocaleString("en")} squares of land are still hidden.`;
}
const lampsLater = () => showLamps(lanterns);
void net.start((cells, slowly) => {
  fog.open(cells, slowly && !calm);
  tally();
}, tally).then(lampsLater).catch(() => ($("tally").textContent = "Can't reach the others right now. Trying again…"));

net.onNames((list: Named[]) => {
  const features = list.map((n) => {
    return { type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [n.lon, n.lat] }, properties: { name: n.name, at: n.at } };
  });
  void ready.then(() => (map.getSource("names") as unknown as { setData(d: unknown): void }).setData({ type: "FeatureCollection", features }));
  $("latest").hidden = !list.length;
  $("latest-list").replaceChildren(
    ...list.slice(0, 2).map((n) => {
      const b = document.createElement("button");
      const name = document.createElement("span");
      name.className = "title";
      name.textContent = n.name;
      const by = document.createElement("span");
      by.textContent = n.near ? `near ${n.near}, by ${n.nick}` : `by ${n.nick}`;
      b.append(name, by);
      b.onclick = () => {
        void drop({ cell: n.cell, lat: n.lat, lon: n.lon, zoom: 9.6, name: "", kind: "", star: false });
      };
      const li = document.createElement("li");
      li.append(b);
      return li;
    }),
  );
});

const lamps = new Map<string, Marker>();
let lanterns: Lantern[] = [];
net.onLanterns((list) => showLamps((lanterns = list)));
setInterval(() => showLamps(lanterns), 15_000);
function showLamps(list: Lantern[]) {
  if (!net.me) return; // or our own lantern would look like someone else's
  const now = Date.now();
  const live = list.filter((l) => l.id !== net.me?.id && now - l.seenAt < 90_000);
  for (const [id, m] of lamps)
    if (!live.some((l) => l.id === id)) {
      m.remove();
      lamps.delete(id);
    }
  for (const l of live) {
    const had = lamps.get(l.id);
    if (had) had.setLngLat([l.lon, l.lat]);
    else {
      const el = document.createElement("button");
      el.className = "lamp";
      el.title = `${l.nick} is here`;
      el.setAttribute("aria-label", `${l.nick} is here. Go to them.`);
      el.onclick = (e) => {
        e.stopPropagation();
        const at = lamps.get(l.id)!.getLngLat();
        void drop({ cell: cellAt(at.lat, at.lng), lat: at.lat, lon: at.lng, zoom: 9.5, name: "", kind: "", star: false });
      };
      lamps.set(l.id, new Marker({ element: el, opacityWhenCovered: "0" }).setLngLat([l.lon, l.lat]).addTo(map));
    }
  }
}

// ---------- falling, drifting, going back up ----------

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const show = (v: typeof view) => (document.body.dataset.view = view = v);
const setDrift = (on: boolean) => {
  drifting = on && !calm;
  $("drift").textContent = drifting ? "Stop drifting" : "Drift";
  $("drift").setAttribute("aria-pressed", String(drifting));
};

async function drop(to: Spot) {
  if (view === "falling") return;
  await ready;
  setDrift(false);
  show("falling");
  drops++;
  heading = Math.random() * Math.PI * 2;
  const far = map.getZoom() > 4;
  if (calm) {
    map.jumpTo({ center: [to.lon, to.lat], zoom: to.zoom, padding: groundPad() });
  } else {
    if (far) {
      ramp(1, 700);
      await wait(700);
      map.jumpTo({ center: [to.lon - 14, Math.max(-60, Math.min(70, to.lat - 5))], zoom: 3, padding: groundPad() });
    }
    map.easeTo({ center: [to.lon, to.lat], zoom: 4.6, padding: groundPad(), duration: far ? 1300 : 2300, easing: (t) => t * t * (3 - 2 * t) });
    if (!far) {
      await wait(1100);
      ramp(1, 1100);
      await wait(1200);
    } else await wait(1200);
    map.jumpTo({ center: [to.lon, to.lat], zoom: to.zoom - 1.5 });
    void lift(true);
    await Promise.race([new Promise((r) => map.once("idle", r)), wait(1100)]);
    map.easeTo({ zoom: to.zoom, duration: 4200, easing: (t) => 1 - (1 - t) ** 3 });
    ramp(0, 2300);
    await wait(1500);
  }
  show("ground");
  void lift(true);
  look(true);
  await wait(calm ? 0 : 2500);
  if (view === "ground") setDrift(true);
}

function up() {
  setDrift(false);
  show("space");
  look();
  const c = map.getCenter();
  map.flyTo({ center: [c.lng, Math.max(-50, Math.min(50, c.lat))], zoom: spaceZoom(), padding: spacePad(), duration: calm ? 0 : 3200, essential: true });
}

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

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (rampAt) {
    const t = Math.min(1, (now - rampAt) / rampMs);
    veil.density = rampFrom + (rampTo - rampFrom) * (t * t * (3 - 2 * t));
    if (t === 1) rampAt = 0;
  }
  veil.draw(now);
  if (!calm && !map.isMoving()) {
    const c = map.getCenter();
    if (view === "space") map.setCenter([c.lng + dt * 2.4, c.lat]);
    else if (view === "ground" && drifting) {
      // About 26 pixels a second, whatever the zoom.
      const deg = (26 * dt * 360) / (512 * 2 ** map.getZoom());
      map.setCenter([c.lng + Math.cos(heading) * deg, Math.max(-80, Math.min(80, c.lat + Math.sin(heading) * deg * Math.cos((c.lat * Math.PI) / 180)))]);
    }
  }
  map.triggerRepaint();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- lifting fog and naming ----------

const asked = new Map<number, number>();
async function lift(force = false) {
  if (view === "space" || (map.getZoom() < CLEAR_FROM_ZOOM && !force)) return;
  const c = map.getCenter();
  const b = map.getBounds();
  const reach = Math.min(300, km(c.lat, b.getWest(), c.lat, b.getEast()) * 0.45);
  const here = cellAt(c.lat, c.lng);
  const now = Date.now();
  const want = new Set([here]);
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      const lat = c.lat + dy * 0.9;
      const lon = c.lng + (dx * 0.9) / Math.max(0.1, Math.cos((c.lat * Math.PI) / 180));
      if (Math.abs(lat) < 89 && km(c.lat, c.lng, lat, lon) < reach) want.add(cellAt(lat, lon));
    }
  const cells = [...want].filter((x) => !net.clear[x] && now - (asked.get(x) ?? 0) > 4000).slice(0, 12);
  if (!cells.length) return;
  cells.forEach((x) => asked.set(x, now));
  const lon = ((((c.lng + 180) % 360) + 360) % 360) - 180;
  await net.lift(c.lat, lon, cells, spots.in(here)?.name).catch(() => cells.forEach((x) => asked.delete(x)));
}

let cellNow = -1;
let stopSquare: (() => void) | null = null;
let square: Square | undefined;
function look(force = false) {
  if (view !== "ground") {
    stopSquare?.();
    stopSquare = null;
    cellNow = -1;
    return;
  }
  const c = map.getCenter();
  const lon = ((((c.lng + 180) % 360) + 360) % 360) - 180;
  $("coords").textContent = `${Math.abs(c.lat).toFixed(3)}° ${c.lat < 0 ? "S" : "N"}  ${Math.abs(lon).toFixed(3)}° ${lon < 0 ? "W" : "E"}`;
  const cell = cellAt(c.lat, lon);
  if (cell === cellNow && !force) return;
  cellNow = cell;
  const near = spots.nearest(c.lat, lon);
  if (near) {
    const { name, kind } = near.spot;
    const what = `${name}, ${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;
    $("near").textContent = near.away < 45 ? `Near ${what}` : `${Math.round(near.away / 10) * 10} km from ${what}`;
  }
  stopSquare?.();
  square = undefined;
  paint();
  stopSquare = net.onSquare(cell, (q) => {
    square = q;
    if (cell === cellNow) paint();
  }) as unknown as () => void;
}

function paint() {
  const box = $("found");
  const typing = box.querySelector("form")?.contains(document.activeElement) && (box.dataset.cell === String(cellNow));
  if (typing && square && !square.named) return;
  box.dataset.cell = String(cellNow);
  const line = (cls: string, text: string) => Object.assign(document.createElement("p"), { className: cls, textContent: text });
  if (square === undefined) return box.replaceChildren(line("soft", "Looking around…"));
  if (!square) return box.replaceChildren(line("soft", map.getZoom() < CLEAR_FROM_ZOOM ? "Go lower to lift the fog here." : "Lifting the fog…"));
  const mine = square.explorer === net.me?.id;
  if (square.name) {
    const title = line("called", square.name);
    const by = line("soft", mine ? "You named this place." : `Named by ${square.nick}, who got here first.`);
    box.replaceChildren(title, by);
    if (!mine) {
      const r = Object.assign(document.createElement("button"), { className: "tiny", textContent: "Report this name" });
      r.onclick = () => void net.report(square!.cell).then(() => (r.textContent = "Reported. Thank you."));
      box.append(r);
    }
    return;
  }
  if (!mine || square.named) return box.replaceChildren(line("soft", `${square.nick} got here first and left it unnamed.`));
  const form = document.createElement("form");
  const label = Object.assign(document.createElement("label"), { htmlFor: "name", textContent: "You got here first. What is this place called?" });
  const input = Object.assign(document.createElement("input"), { id: "name", maxLength: 32, autocomplete: "off", placeholder: "Anything you like", required: true });
  const go = Object.assign(document.createElement("button"), { className: "go", textContent: "Name it" });
  const err = line("err", "");
  err.setAttribute("role", "alert");
  const row = document.createElement("div");
  row.className = "row";
  row.append(input, go);
  form.append(label, row, err);
  const cell = square.cell;
  input.onfocus = () => setDrift(false);
  form.onsubmit = async (e) => {
    e.preventDefault();
    go.disabled = true;
    err.textContent = "";
    try {
      const at = map.getCenter();
      await net.name(cell, input.value, at.lat, ((((at.lng + 180) % 360) + 360) % 360) - 180);
      input.blur();
    } catch (x) {
      err.textContent = x instanceof ConvexError ? String(x.data) : "That didn't save. Try again.";
      go.disabled = false;
    }
  };
  box.replaceChildren(form);
}

setInterval(() => {
  look();
  void lift();
}, 500);
let sent = "";
setInterval(() => {
  if (view !== "ground" || document.hidden) return;
  const c = map.getCenter();
  const lon = ((((c.lng + 180) % 360) + 360) % 360) - 180;
  const at = `${c.lat.toFixed(2)},${lon.toFixed(2)}`;
  if (at === sent) return;
  sent = at;
  void net.move(c.lat, lon).catch(() => {});
}, 4000);

// ---------- controls ----------

const loaded = spots.load();
const dropAnywhere = async () => {
  await loaded;
  await drop(spots.pick((c) => !!net.clear[c], drops));
};
$("drop").onclick = () => void dropAnywhere();
$("again").onclick = () => void dropAnywhere();
$("up").onclick = up;
$("drift").onclick = () => setDrift(!drifting);
for (const ev of ["dragstart", "zoomstart"] as const)
  map.on(ev, (e) => {
    if ((e as { originalEvent?: Event }).originalEvent) setDrift(false);
  });
map.on("moveend", () => {
  if (view === "space" && map.getZoom() > CLEAR_FROM_ZOOM) {
    show("ground");
    look(true);
  } else if (view === "ground" && map.getZoom() < 3.2) up();
});
addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).tagName === "INPUT") return;
  const turn: Record<string, number> = { ArrowRight: 0, ArrowUp: Math.PI / 2, ArrowLeft: Math.PI, ArrowDown: -Math.PI / 2 };
  if (view === "ground" && e.key in turn) {
    heading = turn[e.key];
    setDrift(true);
    e.preventDefault();
    e.stopPropagation();
  }
}, true);
addEventListener("resize", () => {
  if (view === "space") map.jumpTo({ zoom: spaceZoom(), padding: spacePad() });
});
