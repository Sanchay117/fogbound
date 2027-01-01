import type { Weather } from "./where.ts";

// The real weather and the real hour, drawn over the ground. Rain and snow are seen from above, falling away
// from you, and after dark only your own lantern lights the land.
const R = Math.PI / 180;
/** The point on Earth with the sun straight overhead. Good to about a degree. */
export function sun(at = Date.now()) {
  const day = (at - Date.UTC(new Date(at).getUTCFullYear(), 0, 1)) / 86_400_000;
  return { lat: -23.44 * Math.cos(((day + 10) / 365.24) * 2 * Math.PI), lon: 180 - (day % 1) * 360 };
}
/** How high the sun stands, in degrees. Below zero it has set. */
export function sunHeight(lat: number, lon: number, at = Date.now()) {
  const s = sun(at);
  return Math.asin(Math.sin(lat * R) * Math.sin(s.lat * R) + Math.cos(lat * R) * Math.cos(s.lat * R) * Math.cos((lon - s.lon) * R)) / R;
}
const ease = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type Drop = { x: number; y: number; z: number; sway: number };
const FAR = 5; // how deep the rain falls before it reaches the ground
const MOST = 260;

export class Sky {
  private ctx: CanvasRenderingContext2D;
  private drops: Drop[] = [];
  private weather: Weather | null = null;
  private much = 0; // how much is falling now, easing towards what the weather says
  private seen = 0;
  private flash = 0;
  private nextFlash = 0;
  private told = "";
  constructor(private canvas: HTMLCanvasElement, private night: HTMLElement, private calm: boolean, private boom: () => void) {
    this.ctx = canvas.getContext("2d")!;
  }
  set(w: Weather | null) {
    this.weather = w;
  }
  /** `lamp` is the radius of the visitor's own light on screen, in pixels, around `x`, `y`. */
  draw(dt: number, shown: boolean, lat: number, lon: number, x: number, y: number, lamp: number, found: boolean) {
    this.seen += ((shown ? 1 : 0) - this.seen) * Math.min(1, dt * 2.5);
    const dark = 1 - ease(-9, 4, sunHeight(lat, lon));
    const strength = this.seen * dark * (found ? 0.5 : 1); // something you found should still be seen
    const r = found ? Math.min(innerWidth, innerHeight) * 0.42 : lamp;
    const now = strength < 0.01 ? "" : `${Math.round(x)} ${Math.round(y)} ${Math.round(r / 4)} ${strength.toFixed(2)}`;
    if (now !== this.told) {
      this.told = now;
      this.night.hidden = !now;
      const s = this.night.style;
      s.setProperty("--x", `${Math.round(x)}px`);
      s.setProperty("--y", `${Math.round(y)}px`);
      s.setProperty("--r", `${Math.round(r)}px`);
      s.opacity = strength.toFixed(2);
    }
    const w = this.weather;
    const kind = w?.icon === "snow" ? "snow" : w && (w.icon === "rain" || w.icon === "storm") ? "rain" : null;
    this.much += ((kind && shown && !this.calm ? w!.amount : 0) - this.much) * Math.min(1, dt * 1.2);
    const n = Math.round(MOST * this.much);
    this.canvas.hidden = n < 1 && this.flash < 0.01;
    if (this.canvas.hidden) return;
    const { ctx, canvas } = this;
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) [canvas.width, canvas.height] = [innerWidth, innerHeight];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const snow = w?.icon === "snow";
    const push = Math.min(60, w?.wind ?? 0) / 60;
    const to = ((w?.from ?? 0) + 180) * R; // weather services say where the wind comes from
    const across = Math.max(innerWidth, innerHeight) * 1.5;
    while (this.drops.length < n) this.drops.push({ x: (Math.random() - 0.5) * across, y: (Math.random() - 0.5) * across, z: 1 + Math.random() * (FAR - 1), sway: Math.random() * 7 });
    this.drops.length = n;
    ctx.strokeStyle = ctx.fillStyle = snow ? "#f7fbfb" : "#dbe8ec";
    ctx.lineCap = "round";
    for (const d of this.drops) {
      const before = d.z;
      d.z += dt * (snow ? 0.75 : 5.5);
      const blow = push * dt * (snow ? 260 : 420);
      d.x += Math.sin(to) * blow + (snow ? Math.sin(d.sway + d.z * 3) * 14 * dt : 0);
      d.y -= Math.cos(to) * blow;
      if (d.z > FAR) {
        d.z = 1;
        d.x = (Math.random() - 0.5) * across;
        d.y = (Math.random() - 0.5) * across;
        continue;
      }
      const near = 1 - (d.z - 1) / (FAR - 1);
      ctx.globalAlpha = Math.min(1, near * 1.3) * Math.min(1, (d.z - 1) * 4) * (snow ? 0.9 : 0.55);
      if (snow) {
        ctx.beginPath();
        ctx.arc(x + d.x / d.z, y + d.y / d.z, 0.8 + near * 2.6, 0, 7);
        ctx.fill();
      } else {
        const back = Math.max(1, before - 0.16);
        ctx.lineWidth = 0.6 + near * 1.2;
        ctx.beginPath();
        ctx.moveTo(x + d.x / back, y + d.y / back);
        ctx.lineTo(x + d.x / d.z, y + d.y / d.z);
        ctx.stroke();
      }
    }
    // Far-off lightning: a soft glow, seldom, and never for people who asked for less motion.
    const t = performance.now();
    if (w?.icon === "storm" && shown && t > this.nextFlash) {
      if (this.nextFlash) {
        this.flash = 0.34;
        this.boom();
      }
      this.nextFlash = t + 9000 + Math.random() * 12000;
    }
    this.flash *= Math.exp(-dt * 3.2);
    if (this.flash > 0.01) {
      ctx.globalAlpha = this.flash;
      ctx.fillStyle = "#eef4ff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.globalAlpha = 1;
  }
}
