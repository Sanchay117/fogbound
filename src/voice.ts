import { LONGEST_S } from "../shared/manners.ts";
import { BARS, bars, toWave } from "../shared/wave.ts";
import { canRecord, record, type Recording } from "./mic.ts";
import type { MyVoice, Net, Voice } from "./net.ts";
import type { Place } from "./places.ts";
import { oops, unkind } from "./report.ts";
import type { Sound, Speaking } from "./sound.ts";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const press = (text: string, go: () => void, cls = "") => Object.assign(el("button", cls, text), { onclick: go });
const PLAY = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M6 3.5v13l10.5-6.5z" fill="currentColor"/></svg>';
const PAUSE = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M5.5 4h3.2v12H5.5zM11.3 4h3.2v12h-3.2z" fill="currentColor"/></svg>';

/** The words in the first language this visitor reads, and the language they were said in if that is another one. */
function inYourWords(v: Voice) {
  for (const l of [...navigator.languages.map((x) => x.slice(0, 2).toLowerCase()), "en"]) {
    if (l === v.language) return { text: v.said, lang: l, from: "" };
    if (v.texts[l]) return { text: v.texts[l], lang: l, from: new Intl.DisplayNames(["en"], { type: "language" }).of(v.language) ?? v.language };
  }
  return { text: v.said, lang: v.language, from: "" };
}

/** What the person who found a place said there, or, if that is you, the way to say something. */
export class VoiceBox {
  box = el("section", "voice");
  private theirs: Voice | null = null;
  private my: MyVoice | null = null;
  private take: Recording | null = null;
  private draft: Float32Array<ArrayBufferLike> | null = null;
  private sending = false;
  private trouble = "";
  private talking: Speaking | null = null;
  private gone = false;
  private greeted = false;
  private stops: (() => void)[] = [];

  constructor(private p: Place, private isMine: boolean, private net: Net, private sound: Sound, private tell: (text: string) => void) {
    this.box.setAttribute("aria-label", "Voice");
    this.box.hidden = true;
    const began = performance.now();
    this.stops.push(net.onVoice(p.q, (v) => {
      const same = v && v.id === this.theirs?.id;
      this.theirs = v;
      if (!same) this.paint();
      // Arriving somewhere, you hear whoever was first, once the bells have rung. Not if the sound is off.
      if (v && !this.greeted && !isMine && performance.now() - began < 6000) {
        this.greeted = true;
        setTimeout(() => !this.gone && !this.talking && sound.ready && this.play(), Math.max(0, 1900 - (performance.now() - began)));
      }
    }));
    if (isMine && canRecord())
      this.stops.push(net.onMyVoice(p.q, (m) => {
        const was = this.my?.state;
        this.my = m;
        if (this.gone) {
          // The card was closed before the check was over, so the news comes the other way.
          if (m.state === "checking") return;
          tell(m.state === "live" ? `Your voice is now at ${p.name}.` : `Your voice at ${p.name}: ${m.why}`);
          return this.unwatch();
        }
        if (m.state !== was) this.paint();
      }));
  }
  stop() {
    this.gone = true;
    this.talking?.stop();
    this.take?.stop();
    if (this.my?.state !== "checking") this.unwatch();
  }
  private unwatch() {
    for (const s of this.stops.splice(0)) s();
  }

  private paint() {
    if (this.gone || this.take) return;
    this.talking?.stop();
    this.play = () => {};
    const { theirs, my } = this;
    this.box.className = "voice";
    if (this.draft) return this.paintDraft(this.draft);
    if (theirs) return this.paintVoice(theirs);
    if (!my?.on) return void (this.box.hidden = true);
    this.box.hidden = false;
    if (this.sending || my.state === "checking") {
      this.box.classList.add("busy");
      return this.box.replaceChildren(shape(Array(BARS).fill(18)).box, el("p", "", "Checking it. Others can hear it in about ten seconds."));
    }
    const why = this.trouble || (my.state === "refused" || my.state === "hidden" ? (my.why ?? "") : "");
    this.box.replaceChildren(
      ...(why ? [el("p", "said", why)] : []),
      press(why ? "Try again" : "Leave your voice here", () => void this.listen(), "plain"),
      ...(why ? [] : [el("p", "", `Up to ${LONGEST_S} seconds. Everyone who comes here will hear you.`)]),
    );
  }

  private paintVoice(v: Voice) {
    this.box.hidden = false;
    const { text, lang, from } = inYourWords(v);
    const said = Object.assign(el("p", "said", `“${text}”`), { lang });
    const more = el("p");
    if (from) more.append(`Said in ${from}. `);
    if (this.isMine) more.append("Everyone who comes here hears you. ", press("Delete it", () => void this.net.takeBack(this.p.q).catch((e) => oops("voice", e, this.p))));
    else {
      const report = press("Report", () => {
        void this.net.complain(v.id).catch((e) => oops("voice", e, this.p));
        unkind(this.p, v.id);
        this.talking?.stop();
        this.play = () => {}; // it may have been about to start by itself
        this.box.replaceChildren(el("p", "", "Thanks. We'll look at this one."));
      });
      more.append(report);
    }
    this.box.replaceChildren(this.player(v.shape, v.seconds, `Hear ${this.isMine ? "yourself" : v.nick}`, () => this.sound.speak(v.url!)), said, more);
  }

  private paintDraft(draft: Float32Array<ArrayBufferLike>) {
    this.box.hidden = false;
    const wave = toWave(draft);
    const row = el("div", "do");
    row.append(
      press("Leave it here", () => void this.send(wave), "plain"),
      press("Say it again", () => void this.listen(), "plain"),
    );
    this.box.replaceChildren(this.player(bars(draft), draft.length / 16_000, "Hear it", () => this.sound.speak(wave.slice(0))), row, el("p", "", "AssemblyAI checks it first and writes it down, so people can read it in their own language."));
  }

  private play = () => {};
  /** A play button, the shape of the sound, and how long it is. */
  private player(heights: number[], seconds: number, label: string, speak: () => Promise<Speaking>) {
    const row = el("div", "player");
    const b = el("button", "play");
    const s = shape(heights);
    const show = (on: boolean) => ((b.innerHTML = on ? PAUSE : PLAY), b.setAttribute("aria-label", on ? "Stop" : label), row.classList.toggle("on", on));
    show(false);
    let starting = false;
    this.play = () => {
      if (this.talking) return this.talking.stop();
      if (starting) return;
      starting = true;
      speak().then((t) => {
        if (this.gone || !row.isConnected) return t.stop();
        this.talking = t;
        show(true);
        const frame = () => {
          if (this.talking !== t) return;
          s.upTo(t.far());
          requestAnimationFrame(frame);
        };
        frame();
        void t.over.then(() => {
          if (this.talking === t) this.talking = null;
          show(false);
          s.upTo(0);
        });
      }).catch((e) => oops("voice", e, this.p)).finally(() => (starting = false));
    };
    b.onclick = () => this.play();
    row.append(b, s.box, el("span", "", `${Math.max(1, Math.round(seconds))} s`));
    return row;
  }

  private async listen() {
    this.talking?.stop();
    this.draft = null;
    this.trouble = "";
    const s = shape(Array(BARS).fill(6));
    const left = el("span", "", `${LONGEST_S} s`);
    const row = el("div", "player");
    const stop = el("button", "play rec");
    stop.innerHTML = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M5 5h10v10H5z" fill="currentColor"/></svg>';
    stop.setAttribute("aria-label", "Stop recording");
    row.append(stop, s.box, left);
    this.sound.hush(true);
    try {
      let most = 0.02;
      const levels = Array<number>(BARS).fill(0);
      const take = await record((loud, seconds) => {
        most = Math.max(most, loud);
        const i = Math.min(BARS - 1, Math.floor((seconds / LONGEST_S) * BARS));
        levels[i] = Math.max(levels[i], loud);
        s.set(i, 6 + 94 * Math.sqrt(levels[i] / most));
        s.upTo((i + 1) / BARS);
        left.textContent = `${Math.max(0, Math.ceil(LONGEST_S - seconds))} s`;
      });
      if (this.gone) return take.stop();
      this.take = take;
      stop.onclick = take.stop;
      this.box.replaceChildren(row, el("p", "", "Listening. What is it like to be first here?"));
      stop.focus({ preventScroll: true });
      this.draft = await take.done;
      if (!this.draft) this.trouble = "We couldn't hear anything. Is your microphone on?";
    } catch (e) {
      const name = (e as Error).name;
      if (name === "NotAllowedError") this.trouble = "Your browser is keeping the microphone off. Allow it for this page, then try again.";
      else if (name === "NotFoundError") this.trouble = "We couldn't find a microphone.";
      else {
        this.trouble = "The microphone didn't start. Try again.";
        oops("microphone", e);
      }
    } finally {
      this.take = null;
      this.sound.hush(false);
      this.paint();
    }
  }

  private async send(wave: ArrayBuffer) {
    this.draft = null;
    this.sending = true;
    this.paint();
    this.trouble = (await this.net.leaveVoice(this.p.q, wave)) ?? "";
    this.sending = false;
    this.paint();
  }
}

/** A sound drawn as bars. The part already heard is lit. */
function shape(heights: number[]) {
  const box = el("div", "shape");
  const all = heights.map((h) => {
    const i = el("i");
    i.style.height = `${Math.max(6, h)}%`;
    return i;
  });
  box.append(...all);
  return {
    box,
    set: (i: number, h: number) => void (all[i].style.height = `${Math.max(6, h)}%`),
    upTo: (far: number) => all.forEach((b, i) => b.classList.toggle("lit", i < far * all.length)),
  };
}
