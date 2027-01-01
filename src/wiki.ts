import { rate, sentences, tidy } from "../shared/facts.ts";

// The story behind a place, read from Wikipedia by the visitor's own browser.
export type Story = { fact: string | null; about: string; photo: { src: string; page: string } | null; url: string };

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
  const q = new URLSearchParams({ action: "query", prop: "extracts|pageimages", explaintext: "1", piprop: "thumbnail|name", pithumbsize: "800", titles: title, redirects: "1", format: "json", formatversion: "2", origin: "*" });
  const r = await fetch("https://en.wikipedia.org/w/api.php?" + q, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Wikipedia answered ${r.status}`);
  const { pages, redirects } = ((await r.json()) as any).query ?? {};
  const page = pages?.[0];
  const text: string = page?.extract ?? "";
  // Some small places only lead to a list, or to the article of the town they are in. That isn't their story.
  const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`;
  if (/^(This is a list|The following is a list|List of|[^.\n]{1,80} may (also )?refer to)/i.test(text) || (redirects?.length && !plain(text.slice(0, 700)).includes(plain(title.replace(/[,(].*/, "").trim())))) return { fact: null, about: "", photo: null, url };
  const intro = sentences(text.split(/\n==|\n/)[0]).map(tidy).filter((s) => s.length > 20);
  let about = intro[0] ?? "";
  if (about.length < 110 && intro[1]) about += " " + intro[1];
  const src = page?.thumbnail?.source;
  return {
    fact: rate(text)?.fact ?? null, about: about.length > 320 ? about.slice(0, about.lastIndexOf(" ", 310)) + "…" : about,
    photo: src && !/\.(svg|gif)/i.test(src) && !/map|locator|flag|logo/i.test(page.pageimage ?? "") ? { src, page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(page.pageimage)}` } : null,
    url,
  };
}

export type Shot = { src: string; page: string; by: string; away: number };
/** Photos other people took near here, from the ground. */
export async function shots(lat: number, lon: number): Promise<Shot[]> {
  const q = new URLSearchParams({
    action: "query", generator: "geosearch", ggsnamespace: "6", ggscoord: `${lat}|${lon}`, ggsradius: "10000", ggslimit: "24", prop: "imageinfo",
    iiprop: "url|extmetadata|mime", iiurlheight: "320", iiextmetadatafilter: "Artist|LicenseShortName", format: "json", formatversion: "2", origin: "*",
  });
  const r = await fetch("https://commons.wikimedia.org/w/api.php?" + q, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Commons answered ${r.status}`);
  const pages = ((await r.json()) as any).query?.pages ?? [];
  return pages.sort((a: any, b: any) => a.index - b.index).flatMap((p: any) => {
    const i = p.imageinfo?.[0];
    if (!/jpe?g/.test(i?.mime ?? "") || /map|plan|satellite|landsat|sentinel/i.test(p.title)) return [];
    const by = new DOMParser().parseFromString(i.extmetadata?.Artist?.value ?? "", "text/html").body.textContent?.trim().slice(0, 40) || "unknown";
    return [{ src: i.thumburl, page: i.descriptionurl, by: `${by}, ${i.extmetadata?.LicenseShortName?.value ?? "see page"}`, away: 0 }];
  });
}
