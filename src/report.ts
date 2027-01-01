import * as Sentry from "@sentry/browser";
import type { Place } from "./places.ts";

// What Sentry is for here: crashes, the outside services this game leans on failing, how long a drop
// takes and how smoothly it runs on other people's phones, and visitors saying a place has the wrong story.
declare const __RELEASE__: string;
const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
export const reporting = !!dsn;

if (dsn)
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    release: __RELEASE__,
    // Nothing about who the visitor is: no addresses, cookies, headers or page contents.
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    // Every map picture would count as a request, so only the moments marked below are timed.
    integrations: [Sentry.browserTracingIntegration({ traceFetch: false, traceXHR: false, ignoreResourceSpans: ["resource.script", "resource.css", "resource.img", "resource.link", "resource.other"] })],
    tracesSampleRate: 1,
    tracePropagationTargets: [], // extra headers would make Wikipedia and the map pictures refuse us
    ignoreErrors: [/ResizeObserver loop/],
    denyUrls: [/^(chrome|moz|safari(-web)?)-extension:/],
    beforeSend(event) {
      // Convex puts a new number in every server error. Taken out, the same fault stays one issue.
      for (const x of event.exception?.values ?? []) {
        const id = /\[Request ID: (\w+)\] ?/.exec(x.value ?? "");
        if (!id) continue;
        x.value = x.value!.replace(id[0], "");
        event.tags = { ...event.tags, convex_request: id[1] };
      }
      return event;
    },
  });

const told = new Set<string>();
/** Something failed and the game carried on. Told once a visit for each kind, so an outage doesn't flood anyone. */
export function oops(part: string, error: unknown, place?: Place) {
  const e = error instanceof Error ? error : new Error(String(error));
  if (import.meta.env.DEV) console.warn(part, e.message);
  if (!dsn || e.name === "AbortError" || !navigator.onLine) return;
  const kind = `${part}: ${e.message.replace(/\[Request ID: \w+\] ?/, "").slice(0, 120)}`;
  if (told.has(kind)) return;
  told.add(kind);
  Sentry.withScope((s) => {
    s.setLevel("warning");
    s.setTag("part", part);
    s.setFingerprint([kind]);
    if (place) s.setContext("place", about(place));
    Sentry.captureException(e);
  });
}
const about = (p: Place) => ({ wikidata: `Q${p.q}`, name: p.name, kind: p.kind, article: p.wiki, lat: p.lat, lon: p.lon });

/** Times one moment of the game. */
export function timed<T>(name: string, run: () => Promise<T>, facts: (r: T) => Record<string, string | number | boolean> = () => ({})): Promise<T> {
  if (!dsn) return run();
  return Sentry.startSpan({ name, op: "game", forceTransaction: true }, async (span) => {
    const r = await run();
    span.setAttributes(facts(r));
    return r;
  });
}

/** From a visitor, in two taps: this place has something wrong with it. */
export function wrongStory(p: Place, why: string) {
  const { wikidata, kind, article } = about(p);
  Sentry.captureFeedback({ message: `${p.name}: ${why}. https://en.wikipedia.org/wiki/${encodeURIComponent(article.replaceAll(" ", "_"))}`, source: "find card", tags: { part: "story", why, wikidata, kind } });
}

/** Somebody thinks a voice shouldn't be there. Says which one, not what was said or by whom. */
export function unkind(p: Place, voice: string) {
  if (dsn) Sentry.captureFeedback({ message: `Voice reported at ${p.name}. Take it down: npx convex run --prod voice:decide '{"q":${p.q},"keep":false}'`, source: "voice", tags: { part: "voice", voice, wikidata: about(p).wikidata } });
}

export function found(kind: string, first: boolean) {
  if (dsn) Sentry.metrics.count("finds", 1, { attributes: { kind, first } });
}
let measured = false;
/** How smoothly the ground moves on this device, measured once a visit while it is on screen. */
export function smoothness(ready: () => boolean) {
  if (!dsn || measured) return;
  measured = true;
  setTimeout(() => {
    let n = 0;
    const from = performance.now();
    const frame = () => {
      n++;
      const ms = performance.now() - from;
      if (document.hidden || !ready()) return void (measured = false);
      if (ms < 3000) return void requestAnimationFrame(frame);
      Sentry.metrics.distribution("frames_per_second", Math.round((n / ms) * 1000), { attributes: { width: innerWidth, phone: innerWidth < 720 } });
    };
    requestAnimationFrame(frame);
  }, 1500);
}
