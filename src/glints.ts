import type { Map as GlMap } from "maplibre-gl";
import { bearing } from "../shared/grid.ts";
import { hint, type Place } from "./places.ts";
import { far } from "./where.ts";

type Seen = { p: Place; away: number };
type Box = { left: number; top: number; right: number; bottom: number };

/** Lights in the fog: undiscovered places. On screen they shimmer where they are, off screen they wait at the edge. */
export class Glints {
  private els = new Map<number, { el: HTMLButtonElement; text: HTMLElement; km: HTMLElement }>();
  private list: Seen[] = [];
  constructor(private root: HTMLElement, private map: GlMap, private go: (p: Place) => void) {}

  set(list: Seen[], lat: number, lon: number) {
    // A few at a time: the closest, then others in different directions that are not much farther.
    const most = innerWidth < 720 ? 4 : 5;
    const limit = Math.max(60, (list[0]?.away ?? 0) * 1.8);
    const kept: Seen[] = [];
    for (const s of list) {
      if (kept.length >= most || s.away > limit) break;
      const way = bearing(lat, lon, s.p.lat, s.p.lon);
      if (s.away > 14 && kept.some((k) => Math.abs(((bearing(lat, lon, k.p.lat, k.p.lon) - way + 540) % 360) - 180) < (s.away > 30 ? 60 : 30))) continue;
      kept.push(s);
    }
    this.list = kept;
    for (const [q, { el }] of this.els)
      if (!kept.some((k) => k.p.q === q)) {
        el.remove();
        this.els.delete(q);
      }
    kept.forEach(({ p, away }, i) => {
      let e = this.els.get(p.q);
      if (!e) {
        const el = document.createElement("button");
        el.className = p.fact ? "glint rare" : "glint";
        const text = Object.assign(document.createElement("span"), { className: "hint", textContent: hint(p) });
        const km = Object.assign(document.createElement("span"), { className: "km" });
        const light = Object.assign(document.createElement("i"), { className: "light" });
        light.style.animationDelay = `${-(p.q % 30) / 10}s`;
        text.append(" ", km);
        el.append(light, text);
        el.onclick = () => this.go(p);
        this.root.append(el);
        this.els.set(p.q, (e = { el, text, km }));
      }
      e.km.textContent = far(away);
      e.el.setAttribute("aria-label", `${hint(p)}, ${far(away)} away. Go there.`);
      e.el.classList.toggle("nearest", i === 0);
    });
  }

  /** Called every frame, so the lights stay put while the ground moves. */
  place(box: Box, avoid: Box[], shown: boolean) {
    this.root.hidden = !shown;
    if (!shown) return;
    const c = this.map.project(this.map.getCenter());
    const set: { left: number; right: number; y: number }[] = [];
    for (const { p } of this.list) {
      const e = this.els.get(p.q);
      if (!e) continue;
      const at = this.map.project([p.lon, p.lat]);
      let { x, y } = at;
      const out = x < box.left || x > box.right || y < box.top || y > box.bottom;
      if (out) {
        const dx = x - c.x;
        const dy = y - c.y;
        const k = Math.min(dx > 0 ? (box.right - c.x) / dx : dx < 0 ? (box.left - c.x) / dx : 9e9, dy > 0 ? (box.bottom - c.y) / dy : dy < 0 ? (box.top - c.y) / dy : 9e9);
        x = c.x + dx * k;
        y = c.y + dy * k;
      }
      for (const a of avoid) if (x > a.left && x < a.right && y > a.top && y < a.bottom) y = a.bottom > innerHeight * 0.7 ? a.top : a.bottom;
      e.el.classList.toggle("edge", out);
      // Words go on the side with more room, and labels step aside for the ones already placed.
      const wide = e.el.offsetWidth;
      const clash = (left: number) => Math.max(0, left + wide - innerWidth + 6) + Math.max(0, 6 - left) + (avoid.some((a) => left < a.right - 20 && left + wide > a.left + 20 && y > a.top + 4 && y < a.bottom - 4) ? 60 : 0);
      const flip = clash(x - wide + 24) < clash(x - 24);
      e.el.classList.toggle("flip", flip);
      const left = flip ? x - wide + 24 : x - 24;
      // Where neither side has room, the words slide a little under their light rather than off the screen.
      const over = Math.max(-26, Math.min(26, Math.max(0, 6 - left) - Math.max(0, left + wide - innerWidth + 6)));
      e.text.style.translate = over ? `${over.toFixed(0)}px` : "";
      for (let tries = 0; tries < 4; tries++) {
        const hit = set.find((o) => Math.abs(o.y - y) < 40 && left < o.right && left + wide > o.left);
        if (!hit) break;
        y = hit.y + (y < hit.y && hit.y > 120 ? -41 : 41);
      }
      set.push({ left, right: left + wide, y });
      e.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
}
