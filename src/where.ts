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

const SKY: [number, string][] = [[0, "clear sky"], [2, "a few clouds"], [3, "cloudy"], [48, "foggy"], [57, "drizzle"], [67, "raining"], [77, "snowing"], [82, "rain showers"], [86, "snow showers"], [99, "a thunderstorm"]];
export async function conditions(lat: number, lon: number): Promise<string | null> {
  const q = new URLSearchParams({ latitude: lat.toFixed(2), longitude: lon.toFixed(2), current: "temperature_2m,weather_code", timezone: "auto" });
  const r = await fetch("https://api.open-meteo.com/v1/forecast?" + q, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const d = (await r.json()) as { timezone: string; utc_offset_seconds: number; elevation: number; current: { temperature_2m: number; weather_code: number } };
  const there = new Date(Date.now() + d.utc_offset_seconds * 1000);
  const time = there.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).toLowerCase();
  const sky = SKY.find(([c]) => d.current.weather_code <= c)?.[1];
  return [time, `${Math.round(d.current.temperature_2m)}\u00a0°C`, sky, d.elevation > 30 ? `${Math.round(d.elevation).toLocaleString("en")}\u00a0m\u00a0up` : d.elevation < -5 ? `${Math.round(-d.elevation)} m below the sea` : ""].filter(Boolean).join(", ");
}
