import type { Shot } from "./wiki.ts";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Wikimedia keeps ready-made copies at a few set widths. */
const sized = (s: Shot, width: number) => (s.width > width ? s.src.replace(/\/960px-/, `/${width}px-`) : s.src);
const button = (cls: string, label: string, act: () => void) => {
  const b = el("button", cls);
  b.setAttribute("aria-label", label);
  b.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="${cls.includes("prev") ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  b.onclick = (e) => (e.stopPropagation(), act());
  return b;
};

/** A row of pictures you swipe or step through. Only the ones near the current one are fetched. */
class Reel {
  readonly track = el("div", "track");
  readonly prev = button("step prev", "Previous photo", () => this.go(this.at - 1));
  readonly next = button("step next", "Next photo", () => this.go(this.at + 1));
  at = 0;
  constructor(private list: Shot[], private width: number, private name: string, private moved: (at: number) => void, tap?: () => void) {
    for (const s of list) {
      const slide = el("div", "slide");
      const img = el("img");
      img.alt = s.about || `${name}, photo`;
      img.onload = () => slide.classList.add("in");
      img.onerror = () => slide.classList.add("lost");
      slide.append(img);
      if (tap) slide.onclick = tap;
      this.track.append(slide);
    }
    this.track.onscroll = () => {
      const at = Math.round(this.track.scrollLeft / Math.max(1, this.track.clientWidth));
      if (at !== this.at && list[at]) this.settle(at);
    };
    this.track.tabIndex = -1; // the arrows and the thumbnails are the keyboard's way in
    this.settle(0);
  }
  go(to: number, smooth = !calm) {
    const at = (to + this.list.length) % this.list.length;
    this.load(at);
    this.track.scrollTo({ left: at * this.track.clientWidth, behavior: smooth && Math.abs(at - this.at) < 2 ? "smooth" : "instant" });
    this.settle(at);
  }
  private settle(at: number) {
    this.at = at;
    for (const i of [at, at + 1, at - 1, at + 2]) this.load(i);
    this.prev.hidden = this.next.hidden = this.list.length < 2;
    this.moved(at);
  }
  private load(i: number) {
    const img = this.track.children[i]?.firstElementChild as HTMLImageElement | undefined;
    if (img && !img.src) img.src = sized(this.list[i], this.width);
  }
}

const credit = (a: HTMLAnchorElement, s: Shot) => {
  a.textContent = `Photo: ${s.by}`;
  a.href = s.page;
};
const outside = (cls: string) => Object.assign(el("a", cls), { target: "_blank", rel: "noreferrer" });

/** The photos on the card. Tapping one opens them all, full screen. */
export class Photos {
  readonly box = el("figure", "pic");
  constructor(private name: string) {}
  first: Shot | undefined;
  show(list: Shot[]) {
    this.first = list.find((s) => s.width > 700) ?? list[0];
    if (!list.length) return this.box.remove();
    const by = outside("by");
    const count = el("button", "count");
    const reel = new Reel(list, 960, this.name, (at) => {
      credit(by, list[at]);
      count.textContent = list.length > 1 ? `${at + 1} of ${list.length} photos` : "See it larger";
    }, () => this.open(list, reel));
    count.onclick = () => this.open(list, reel);
    this.box.replaceChildren(reel.track, reel.prev, reel.next, count, by);
  }
  private open(list: Shot[], from: Reel) {
    const box = el("dialog", "viewer");
    box.setAttribute("aria-label", `Photos of ${this.name}`);
    const by = outside("by");
    const about = el("p", "what");
    const thumbs = el("div", "thumbs");
    const shut = el("button", "shut", "Close");
    const reel = new Reel(list, 1280, this.name, (at) => {
      const s = list[at];
      credit(by, s);
      about.textContent = [s.about || this.name, s.away === null ? "" : s.away < 0.3 ? "taken right here" : `taken ${s.away < 10 ? s.away.toFixed(1) : Math.round(s.away)} km away`].filter(Boolean).join(", ");
      [...thumbs.children].forEach((t, i) => t.setAttribute("aria-current", String(i === at)));
      const t = thumbs.children[at] as HTMLElement | undefined;
      if (t) thumbs.scrollTo({ left: t.offsetLeft - thumbs.clientWidth / 2 + t.offsetWidth / 2, behavior: calm ? "instant" : "smooth" });
    });
    thumbs.append(...list.map((s, i) => {
      const b = el("button");
      b.setAttribute("aria-label", `Photo ${i + 1}`);
      b.append(Object.assign(el("img"), { alt: "", loading: "lazy", src: sized(s, 250) }));
      b.onclick = () => reel.go(i);
      return b;
    }));
    thumbs.hidden = list.length < 2;
    const words = el("div", "words");
    words.append(about, by);
    box.append(reel.track, reel.prev, reel.next, shut, words, thumbs);
    shut.onclick = () => box.close();
    box.onclick = (e) => (e.target as HTMLElement).classList.contains("slide") && box.close();
    box.onkeydown = (e) => {
      if (e.key === "ArrowLeft") reel.go(reel.at - 1);
      if (e.key === "ArrowRight") reel.go(reel.at + 1);
    };
    box.onclose = () => {
      from.go(reel.at, false);
      box.remove();
    };
    document.body.append(box);
    box.showModal();
    shut.focus({ preventScroll: true });
    reel.go(from.at, false);
  }
}
