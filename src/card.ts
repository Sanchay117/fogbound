import type { Place } from "./places.ts";
import { Photos } from "./photos.ts";
import { oops, reporting, timed, wrongStory } from "./report.ts";
import { conditions, paintWeather } from "./where.ts";
import type { VoiceBox } from "./voice.ts";
import { gallery, story, type Shot } from "./wiki.ts";

export type Result = { first: boolean; again: boolean; nick: string; visitors: number };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const link = (href: string, text: string, cls = "") => Object.assign(el("a", cls, text), { href, target: "_blank", rel: "noreferrer" });
const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** What you see when you reach a place: a photo, what it is, the best thing about it, and who got there first. */
export class Card {
  private now = 0;
  private voice: VoiceBox | null = null;
  constructor(private box: HTMLElement, private close: () => void, private naming: () => void) {}
  get open() {
    return !this.box.hidden;
  }
  hide() {
    this.voice?.stop();
    this.voice = null;
    this.box.hidden = true;
    this.box.replaceChildren();
  }
  /** What everybody else reads on this find. */
  renamed(nick: string) {
    const line = this.box.querySelector(".others span");
    if (line) line.textContent = `Others see “Discovered by ${nick}”.`;
  }
  show(p: Place, r: Result, mine: boolean, me: { nick: string } | null, more: { voice: VoiceBox; tally: string; next?: () => void; send: (fact: string, shot: Shot | undefined) => void }) {
    const turn = ++this.now;
    this.voice?.stop();
    this.voice = more.voice;
    const pics = new Photos(p.name);
    const kind = el("p", "kind", p.kind + more.tally);
    const name = el("h2", "", p.name);
    const fact = el("p", "fact", p.fact ?? "");
    fact.classList.toggle("long", (p.fact?.length ?? 0) > 110);
    const about = el("p", "about");
    const who = el("p", "first");
    who.append(el("i", "light"), mine && r.first ? "Discovered by you. First ever." : `Discovered by ${mine ? "you" : r.nick}.${r.visitors > 1 && !mine ? ` You are the ${nth(r.visitors)} person here.` : ""}`);
    const others = el("p", "others");
    if (mine && me) {
      const change = el("button", "", "Change name");
      change.onclick = this.naming;
      others.append(el("span", "", `Others see “Discovered by ${me.nick}”.`), " ", change);
    }
    const sky = el("p", "sky");
    const row = el("div", "links");
    // Not a direct Street View link: five of nine places tried opened a black screen. Knowing where pictures exist needs a Google key.
    row.append(link(`https://www.google.com/maps/@?api=1&map_action=map&center=${p.lat},${p.lon}&zoom=15&basemap=satellite`, "Google Maps"));
    const wrong = el("button", "", "Wrong story?");
    wrong.onclick = () => {
      const why = el("p", "why");
      why.append(el("span", "", "What's wrong with it?"));
      for (const w of ["Wrong place", "Wrong photos", "Not true", "Dull"]) {
        const b = el("button", "", w);
        b.onclick = () => {
          wrongStory(p, w);
          why.textContent = "Thanks. We'll look at this one.";
        };
        why.append(b);
      }
      wrong.replaceWith(why);
      why.querySelector("button")?.focus({ preventScroll: true });
      this.box.scrollTo({ top: this.box.scrollHeight, behavior: "smooth" });
    };
    const go = el("button", "go", more.next ? "Next of today's five" : "Keep exploring");
    go.onclick = () => (more.next ? more.next() : this.close());
    const send = el("button", "plain", "Postcard");
    send.onclick = () => more.send(fact.textContent || about.textContent || "", pics.first);
    const body = el("div", "body");
    const foot = el("div", "foot");
    foot.append(go, send);
    body.append(kind, name, who, others, more.voice.box, fact, about, sky, row, foot);
    this.box.replaceChildren(pics.box, body);
    this.box.hidden = false;
    this.box.scrollTop = 0;
    fact.hidden = !p.fact;

    story(p.wiki).then((s) => {
      if (turn !== this.now) return;
      if (!p.fact && s.fact) {
        fact.textContent = s.fact;
        fact.classList.toggle("long", s.fact.length > 110);
        fact.hidden = false;
      }
      if (s.about && s.about !== fact.textContent) about.textContent = s.about;
      if (!s.about && !p.fact) about.textContent = "Nobody has written much about this one.";
      else row.append(link(s.url, "Wikipedia"));
      if (reporting) row.append(wrong);
    }).catch((e) => {
      oops("story", e, p);
      if (turn !== this.now) return;
      if (!p.fact) about.textContent = "Its story didn't load. The place is still yours to look around.";
    });

    conditions(p.lat, p.lon).then((w) => turn === this.now && paintWeather(sky, w)).catch((e) => oops("weather", e, p));
    timed("Load a place's photos", () => gallery(p.wiki, p.lat, p.lon), (l) => ({ photos: l.length, kind: p.kind })).catch((e) => (oops("photos", e, p), [])).then((list) => turn === this.now && pics.show(list));
  }
}
