import { rate, sentences, tidy } from "../shared/facts.ts";

// The story behind a place, read from Wikipedia by the visitor's own browser.
export type Story = { fact: string | null; about: string; lead: string; wrong: boolean; url: string };

const kept = new Map<string, Promise<Story>>();
export function story(title: string): Promise<Story> {
  let p = kept.get(title);
  if (!p) {
    p = read(title);
    p.catch(() => kept.delete(title));
    kept.set(title, p);
  }
  return p;
}
async function read(title: string): Promise<Story> {
  const q = new URLSearchParams({ action: "query", prop: "extracts|pageimages", explaintext: "1", piprop: "name", titles: title, redirects: "1", format: "json", formatversion: "2", origin: "*" });
  const r = await fetch("https://en.wikipedia.org/w/api.php?" + q, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Wikipedia answered ${r.status}`);
  const { pages, redirects } = ((await r.json()) as any).query ?? {};
  const page = pages?.[0];
  const text: string = page?.extract ?? "";
  // Some small places only lead to a list, or to the article of the town they are in. That isn't their story.
  const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`;
  if (/^(This is a list|The following is a list|List of|[^.\n]{1,80} may (also )?refer to)/i.test(text) || (redirects?.length && !plain(text.slice(0, 700)).includes(plain(title.replace(/[,(].*/, "").trim())))) return { fact: null, about: "", lead: "", wrong: true, url };
  const intro = sentences(text.split(/\n==|\n/)[0]).map(tidy).filter((s) => s.length > 20);
  let about = intro[0] ?? "";
  if (about.length < 110 && intro[1]) about += " " + intro[1];
  return {
    fact: rate(text, title)?.fact ?? null, about: about.length > 320 ? about.slice(0, about.lastIndexOf(" ", 310)) + "…" : about,
    lead: page?.pageimage ?? "", wrong: false,
    url,
  };
}

export type Shot = { src: string; width: number; page: string; by: string; about: string; away: number | null };
type Found = Shot & { title: string; space: boolean; artist: string };
const NOT_PHOTO = /\b(maps?|locator|location|flag|logo|coat of arms|armoiries|wappen|blason|diagram|chart|plan|icon|seal of|stamp|signature|topograph\w*|carte|karte|mapa|engraving|lithograph|bathymetr\w*|cross[- ]section)\b|\bpog\b/i;
const FROM_SPACE = /\b(satellite|landsat|sentinel|modis|aster|nasa|astronaut|(ISS )?expedition \d+|earth observations|view of earth|from space|ISS\d*|STS-?\d+)\b/i;
const words = (html = "") => new DOMParser().parseFromString(html, "text/html").body.textContent?.replace(/\s+/g, " ").trim() ?? "";

/** Photos from one wiki. Maps, flags and drawings are left out, and pictures from space are marked. */
async function pictures(host: string, which: Record<string, string>): Promise<Found[]> {
  const q = new URLSearchParams({
    action: "query", prop: "imageinfo|coordinates", iiprop: "url|extmetadata|mime|size", iiurlwidth: "960", iiextmetadatafilter: "Artist|LicenseShortName|ImageDescription|Categories",
    colimit: "max", format: "json", formatversion: "2", origin: "*", ...which,
  });
  const r = await fetch(`https://${host}/w/api.php?${q}`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`${host} answered ${r.status}`);
  const pages: any[] = ((await r.json()) as any).query?.pages ?? [];
  return pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((p) => {
    const i = p.imageinfo?.[0];
    const title = String(p.title).replace(/^[^:]+:/, "");
    const plain = title.replace(/[_.]/g, " ");
    if (i?.mime !== "image/jpeg" || i.width < 500 || i.height < 330 || i.width / i.height > 3.2 || NOT_PHOTO.test(plain)) return [];
    const filed = words(i.extmetadata?.Categories?.value);
    if (/\b(maps of|diagrams|coats of arms|flags of|logos)\b/i.test(filed)) return [];
    const told = words(i.extmetadata?.ImageDescription?.value);
    const artist = words(i.extmetadata?.Artist?.value).slice(0, 36) || "unknown";
    return [{
      title, src: i.thumburl, width: i.width, page: i.descriptionurl, artist, by: `${artist}, ${words(i.extmetadata?.LicenseShortName?.value) || "see page"}`,
      about: told.length > 3 && !/https?:|500px|panoramio/i.test(told) ? (told.length > 130 ? told.slice(0, told.lastIndexOf(" ", 125)) + "…" : told.replace(/\.$/, "")) : "",
      away: p.coordinates?.[0]?.dist === undefined ? null : p.coordinates[0].dist / 1000, space: FROM_SPACE.test(`${plain} ${told} ${filed}`),
    }];
  });
}

/** Every photo worth showing of a place: its article's own first, then what people took nearby, then views from space. */
export async function gallery(title: string, lat: number, lon: number): Promise<Shot[]> {
  const [s, own, near] = await Promise.all([
    story(title).catch(() => null),
    pictures("en.wikipedia.org", { generator: "images", titles: title, redirects: "1", gimlimit: "50" }).catch((e: Error) => e),
    pictures("commons.wikimedia.org", { generator: "geosearch", ggsnamespace: "6", ggscoord: `${lat}|${lon}`, ggsradius: "10000", ggslimit: "40", codistancefrompoint: `${lat}|${lon}` }).catch((e: Error) => e),
  ]);
  if (own instanceof Error && near instanceof Error) throw own;
  const same = (t: string) => t.replaceAll("_", " ");
  const all = [...(own instanceof Error || s?.wrong ? [] : own.sort((a, b) => +(same(b.title) === same(s?.lead ?? "")) - +(same(a.title) === same(s?.lead ?? "")))), ...(near instanceof Error ? [] : near)];
  const had = new Set<string>();
  const from = new Map<string, number>();
  const fresh = all.filter((x) => {
    const n = from.get(x.artist) ?? 0;
    if (had.has(same(x.title)) || n > 5) return false; // six from one person is plenty
    had.add(same(x.title));
    from.set(x.artist, n + 1);
    return true;
  });
  return [...fresh.filter((x) => !x.space), ...fresh.filter((x) => x.space).slice(0, 3)].slice(0, 24);
}
