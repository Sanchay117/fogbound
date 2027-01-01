import { Marker, type Map as GlMap } from "maplibre-gl";
import { km } from "../shared/grid.ts";
import type { Lantern } from "./net.ts";

// Other people's lanterns. Each one says where it is every few seconds; in between it glides.
export type Mate = { id: string; nick: string; lat: number; lon: number; to: { lat: number; lon: number }; mark: Marker };
const LIVE_MS = 90_000;

export class Mates {
  private all = new Map<string, Mate>();
  constructor(private map: GlMap, private join: (m: Mate) => void) {}
  get list() {
    return [...this.all.values()];
  }
  get = (id: string | null) => (id ? this.all.get(id) : undefined);

  set(list: Lantern[], me: string) {
    const live = list.filter((l) => l.id !== me && Date.now() - l.seenAt < LIVE_MS);
    for (const [id, m] of this.all)
      if (!live.some((l) => l.id === id)) {
        m.mark.remove();
        this.all.delete(id);
      }
    for (const l of live) {
      const m = this.all.get(l.id) ?? this.add(l);
      m.to = { lat: l.lat, lon: l.lon };
      if (m.nick !== l.nick) this.name(m, l.nick);
      // Somewhere new altogether: be there, don't fly across the world.
      if (km(m.lat, m.lon, l.lat, l.lon) > 150) [m.lat, m.lon] = [l.lat, l.lon];
    }
  }
  private name(m: Mate, nick: string) {
    m.nick = nick;
    const el = m.mark.getElement();
    el.querySelector("span")!.textContent = nick;
    el.setAttribute("aria-label", `${nick} is exploring here. Go with them.`);
  }
  private add(l: Lantern) {
    const el = document.createElement("button");
    el.className = "lamp";
    el.append(document.createElement("i"), document.createElement("span"));
    const m: Mate = { id: l.id, nick: "", lat: l.lat, lon: l.lon, to: { lat: l.lat, lon: l.lon }, mark: new Marker({ element: el, opacityWhenCovered: "0" }).setLngLat([l.lon, l.lat]).addTo(this.map) };
    this.name(m, l.nick);
    el.onclick = (e) => {
      e.stopPropagation();
      this.join(m);
    };
    this.all.set(l.id, m);
    return m;
  }
  /** Every frame. */
  glide(dt: number) {
    for (const m of this.all.values()) {
      const east = ((m.to.lon - m.lon + 540) % 360) - 180;
      const north = m.to.lat - m.lat;
      if (Math.abs(east) + Math.abs(north) < 1e-5) continue;
      const k = Math.min(1, dt * 0.7);
      m.lat += north * k;
      m.lon = ((((m.lon + east * k + 180) % 360) + 360) % 360) - 180;
      m.mark.setLngLat([m.lon, m.lat]);
    }
  }
  nearest(lat: number, lon: number) {
    return this.list.map((m) => ({ m, away: km(lat, lon, m.to.lat, m.to.lon) })).sort((a, b) => a.away - b.away)[0];
  }
}
