import { bearing, km } from "../shared/grid.ts";
import { countryAt, type City, type Country } from "../shared/shapes.ts";

const compass = (deg: number) => ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(deg / 45) % 8];
export const far = (n: number) => `${(n < 20 ? Math.max(1, Math.round(n)) : n < 200 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10).toLocaleString("en")} km`;
// "the Netherlands", "the Philippines"
const THE = /^(Netherlands|Philippines|Bahamas|Gambia|Maldives|Seychelles|Comoros|Czech Republic|Dominican Republic|Central African Republic|Democratic Republic|Republic of|United |Solomon|Marshall|Faroe|Falkland|Cook|Cayman|.* Islands|Isle of)/;
export const called = (c: string) => (THE.test(c) ? `the ${c}` : c);

export class Where {
  countries: Country[] = [];
  cities: City[] = [];
  private outline: number[][][] = [];

  async load() {
    const d = (await (await fetch("/where.json")).json()) as { countries: Country[]; cities: [string, number, number, number][] };
    this.countries = d.countries;
    this.cities = d.cities.map(([name, c, lat, lon]) => ({ name, country: d.countries[c]?.name ?? "", lat, lon }));
    // A much lighter outline for the small globe.
    this.outline = d.countries.flatMap((c) => c.rings.filter((r) => r.length > 9).map((r) => r.filter((_, i) => i % 4 === 0)));
  }
  country = (lat: number, lon: number) => countryAt(this.countries, lat, lon)?.name ?? null;
  city(lat: number, lon: number) {
    let best: City | null = null;
    let away = Infinity;
    for (const c of this.cities) {
      if (Math.abs(c.lat - lat) * 111 > away) continue;
      const d = km(lat, lon, c.lat, c.lon);
      if (d < away) [best, away] = [c, d];
    }
    return best && { city: best, away };
  }
  /** How much of the sea can be heard: 1 out on it, less with the shore in sight, 0 inland. */
  sea(lat: number, lon: number) {
    if (!this.countries.length) return 0;
    if (!this.country(lat, lon)) return 1;
    const d = 9 / 111.2;
    const wide = d / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
    return [[d, 0], [-d, 0], [0, wide], [0, -wide]].some(([y, x]) => !this.country(lat + y, lon + x)) ? 0.6 : 0;
  }
  /** "180 km north of La Paz", and the country or the sea. */
  describe(lat: number, lon: number): { title: string; land: string | null } {
    const land = this.country(lat, lon);
    const near = this.city(lat, lon);
    if (!near) return { title: "Somewhere on Earth", land };
    const { city, away } = near;
    const from = city.country && city.country !== land ? `${city.name}, ${city.country}` : city.name;
    return { title: away < 12 ? `Right by ${from}` : `${far(away)} ${compass(bearing(city.lat, city.lon, lat, lon))} of ${from}`, land };
  }

  /** True things you can work out about any square on Earth, even an empty one. */
  oddities(lat: number, lon: number, now = new Date()): string[] {
    const out: string[] = [];
    const aLat = -lat;
    const aLon = lon > 0 ? lon - 180 : lon + 180;
    const under = this.country(aLat, aLon);
    const coast = this.city(aLat, aLon);
    if (under) out.push(`Dig straight down from here and you would come out in ${called(under)}.`);
    else if (coast) out.push(`Dig straight down from here and you would come out in the sea, ${far(coast.away)} from ${coast.city.name}.`);
    const here = this.country(lat, lon);
    const level = this.cities.slice(0, 90).filter((c) => Math.abs(c.lat - lat) < 0.4 && c.country !== here && km(lat, lon, c.lat, c.lon) > 2500)[0];
    if (level) out.push(`This is about as far ${lat < 0 ? "south" : "north"} as ${level.name}.`);
    // How long the sun is up today, from its height at noon.
    const day = (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.UTC(now.getUTCFullYear(), 0, 0)) / 864e5;
    const tilt = -23.44 * Math.cos(((2 * Math.PI) / 365.24) * (day + 10));
    const r = Math.PI / 180;
    const h = (Math.sin(-0.833 * r) - Math.sin(lat * r) * Math.sin(tilt * r)) / (Math.cos(lat * r) * Math.cos(tilt * r));
    if (h > 1) out.push("The sun does not come up here at all today.");
    else if (h < -1) out.push("The sun does not go down here at all today.");
    else {
      const hours = Math.round((Math.acos(h) * 2) / r / 15);
      if (hours < 9 || hours > 15) out.push(hours < 2 ? "The sun barely comes up here today." : `The sun is only up for about ${hours} hours here today.`.replace(hours > 15 ? "only " : "", ""));
    }
    return out;
  }

  /** The small globe in the corner. */
  drawGlobe(canvas: HTMLCanvasElement, lat: number, lon: number) {
    const ctx = canvas.getContext("2d")!;
    const S = canvas.width;
    const R = S / 2 - 2;
    const r = Math.PI / 180;
    const [sa, ca] = [Math.sin(lat * r), Math.cos(lat * r)];
    ctx.clearRect(0, 0, S, S);
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, R, 0, 7);
    ctx.fillStyle = "#c3ced1";
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    for (const ring of this.outline) {
      let any = false;
      const pts: [number, number][] = [];
      for (const [lo, la] of ring) {
        const d = (lo - lon) * r;
        const [s, c] = [Math.sin(la * r), Math.cos(la * r)];
        let x = c * Math.sin(d);
        let y = ca * s - sa * c * Math.cos(d);
        if (sa * s + ca * c * Math.cos(d) > 0) any = true;
        else {
          const k = Math.hypot(x, y) || 1; // round the back: slide it to the edge
          x /= k;
          y /= k;
        }
        pts.push([S / 2 + x * R, S / 2 - y * R]);
      }
      if (any) pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    }
    ctx.fillStyle = "#5f7f7a";
    ctx.fill("evenodd");
    ctx.restore();
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.05, 0, 7);
    ctx.fillStyle = "#b93a17";
    ctx.fill();
    ctx.lineWidth = S * 0.018;
    ctx.strokeStyle = "#fff8f2";
    ctx.stroke();
  }
}

// ---------- the weather there, right now ----------

type Sky = "sun" | "moon" | "cloud" | "mist" | "rain" | "snow" | "storm";
const SKY: [number, string, Sky][] = [[0, "clear sky", "sun"], [2, "a few clouds", "sun"], [3, "cloudy", "cloud"], [48, "foggy", "mist"], [57, "drizzle", "rain"], [67, "raining", "rain"], [77, "snowing", "snow"], [82, "rain showers", "rain"], [86, "snow showers", "snow"], [99, "thunderstorm", "storm"]];
const CLOUD = "M7 15.5a3.6 3.6 0 0 1 .4-7.2A5 5 0 0 1 17 9.2a3.2 3.2 0 0 1 .3 6.3z";
const DRAWN: Record<Sky, string> = {
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4",
  moon: "M19.5 14.2A8 8 0 1 1 9.8 4.5a6.4 6.4 0 0 0 9.7 9.7z",
  cloud: CLOUD, mist: "M4 8h16M6.5 12h11M4 16h16",
  rain: CLOUD + "M8.5 18.5l-1 2.5M12.5 18.5l-1 2.5M16.5 18.5l-1 2.5", snow: CLOUD + "M8 19.8h.01M12 21h.01M16 19.8h.01", storm: CLOUD + "M12.6 14l-2.4 4h3.4l-2.2 3.8",
};
/** `amount` is how hard it is raining or snowing, 0 to 1. `wind` is in km/h, `from` in degrees. */
export type Weather = { time: string; air: string; height: string; icon: Sky; amount: number; wind: number; from: number };
const LIGHT = new Set([51, 56, 71, 77, 80, 85]);
const HEAVY = new Set([55, 65, 67, 75, 82, 86, 96, 99]);
const asked = new Map<string, Promise<Weather | null>>();
/** The weather there at this moment. Places within about a kilometre share an answer for ten minutes. */
export function conditions(lat: number, lon: number): Promise<Weather | null> {
  const at = `${lat.toFixed(2)},${lon.toFixed(2)},${Math.floor(Date.now() / 600000)}`;
  let p = asked.get(at);
  if (!p) {
    p = read(lat, lon);
    p.catch(() => asked.delete(at));
    asked.set(at, p);
  }
  return p;
}
async function read(lat: number, lon: number): Promise<Weather | null> {
  const q = new URLSearchParams({ latitude: lat.toFixed(2), longitude: lon.toFixed(2), current: "temperature_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m", timezone: "auto" });
  const r = await fetch("https://api.open-meteo.com/v1/forecast?" + q, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`The weather service answered ${r.status}`);
  const d = (await r.json()) as { utc_offset_seconds: number; elevation: number; current: { temperature_2m: number; weather_code: number; is_day: number; wind_speed_10m: number; wind_direction_10m: number } };
  const there = new Date(Date.now() + d.utc_offset_seconds * 1000);
  const time = there.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).toLowerCase().replace(" ", "\u00a0");
  const [, sky, icon] = SKY.find(([c]) => d.current.weather_code <= c) ?? SKY[2];
  const wind = d.current.wind_speed_10m;
  return {
    wind, from: d.current.wind_direction_10m ?? 0, amount: LIGHT.has(d.current.weather_code) ? 0.35 : HEAVY.has(d.current.weather_code) ? 1 : 0.65,
    time, icon: icon === "sun" && !d.current.is_day ? "moon" : icon,
    air: [`${Math.round(d.current.temperature_2m)}\u00a0°C`, sky, wind >= 62 ? "a gale blowing" : wind >= 39 ? "strong wind" : ""].filter(Boolean).join(", "),
    height: d.elevation > 30 ? `${Math.round(d.elevation).toLocaleString("en")}\u00a0m\u00a0up` : d.elevation < -5 ? `${Math.round(-d.elevation)}\u00a0m below the sea` : "",
  };
}
/** Writes the weather into a line of the page, with a small drawing of it. */
export function paintWeather(line: HTMLElement, w: Weather | null) {
  line.replaceChildren();
  if (!w) return;
  line.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="${DRAWN[w.icon]}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span></span>`;
  line.lastElementChild!.textContent = `${w.air}. ${w.time} there now.`;
}
