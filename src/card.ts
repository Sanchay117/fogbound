import type { Place } from "./places.ts";
import { shots, story } from "./wiki.ts";

export type Result = { first: boolean; again: boolean; nick: string; visitors: number };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const link = (href: string, text: string, cls = "") => Object.assign(el("a", cls, text), { href, target: "_blank", rel: "noreferrer" });
const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** What you see when you reach a place: a photo, what it is, the best thing about it, and who got there first. */
export class Card {
  private now = 0;
  constructor(private box: HTMLElement, private close: () => void) {}
  get open() {
    return !this.box.hidden;
  }
  hide() {
    this.box.hidden = true;
    this.box.replaceChildren();
  }
  show(p: Place, r: Result, mine: boolean) {
    const turn = ++this.now;
    const pic = el("figure", "pic");
    const kind = el("p", "kind", p.kind);
    const name = el("h2", "", p.name);
    const fact = el("p", "fact", p.fact ?? "");
    const about = el("p", "about");
    const who = el("p", "first");
    who.append(el("i", "light"), mine && r.first ? "Discovered by you. First ever." : `Discovered by ${mine ? "you" : r.nick}.${r.visitors > 1 && !mine ? ` You are the ${nth(r.visitors)} person here.` : ""}`);
    const row = el("div", "links");
    const ground = el("button", "", "Photos from the ground");
    // Not a direct Street View link: five of nine places tried opened a black screen. Knowing where pictures exist needs a Google key.
    row.append(ground, link(`https://www.google.com/maps/@?api=1&map_action=map&center=${p.lat},${p.lon}&zoom=15&basemap=satellite`, "Google Maps"));
    const strip = el("div", "strip");
    strip.hidden = true;
    const go = el("button", "go", "Keep exploring");
    go.onclick = () => this.close();
    const body = el("div", "body");
    const foot = el("div", "foot");
    foot.append(go);
    body.append(kind, name, who, fact, about, row, strip, foot);
    this.box.replaceChildren(pic, body);
    this.box.hidden = false;
    this.box.scrollTop = 0;
    fact.hidden = !p.fact;

    story(p.wiki).then((s) => {
      if (turn !== this.now) return;
      if (!p.fact && s.fact) {
        fact.textContent = s.fact;
        fact.hidden = false;
      }
      if (s.about && s.about !== fact.textContent) about.textContent = s.about;
      if (!s.about && !p.fact) about.textContent = "Nobody has written much about this one.";
      else row.append(link(s.url, "Wikipedia"));
      if (!s.photo) return void pic.remove();
      const img = el("img");
      img.alt = `${p.name}, ${p.kind}`;
      img.onload = () => pic.classList.add("in");
      img.onerror = () => pic.remove();
      img.src = s.photo.src;
      pic.append(img, link(s.photo.page, "Photo: Wikimedia Commons"));
    }).catch(() => {
      if (turn !== this.now) return;
      pic.remove();
      if (!p.fact) about.textContent = "Its story didn't load. The place is still yours to look around.";
    });

    ground.onclick = async () => {
      ground.disabled = true;
      ground.textContent = "Looking…";
      const list = await shots(p.lat, p.lon).catch(() => null);
      if (turn !== this.now) return;
      if (!list?.length) {
        ground.textContent = list ? "No photos taken near here" : "Photos didn't load. Try again";
        ground.disabled = !!list;
        return;
      }
      ground.remove();
      strip.hidden = false;
      for (const s of list) {
        const a = link(s.page, "", "shot");
        const i = Object.assign(el("img"), { loading: "lazy", alt: "", src: s.src });
        a.append(i, el("span", "", s.by));
        strip.append(a);
      }
      this.box.scrollTo({ top: this.box.scrollHeight, behavior: "smooth" });
    };
  }
}
