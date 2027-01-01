// All of the sound is made here as it plays: wind, waves and rain from noise, bells from a few sine waves.
// Nothing to download, and it follows the real weather. Starts with the visitor's first press, as browsers ask.
const KEY = "fogbound.sound";
type Bed = { gain: GainNode; filter: BiquadFilterNode };
export type Speaking = { stop: () => void; far: () => number; over: Promise<void> };
export type Around = { wind: number; rain: number; snow: number; sea: number; high: boolean };

export class Sound {
  private ctx: AudioContext | null = null;
  out: GainNode | null = null; // everything passes through here
  private beds: Record<"wind" | "sea" | "rain" | "fall", Bed> | null = null;
  private bells: GainNode | null = null;
  private now: Around = { wind: 0, rain: 0, snow: 0, sea: 0, high: true };
  private noise: AudioBuffer | null = null;
  private mouth: AudioContext | null = null; // for voices, when everything else is turned off
  private quiet = 1;
  on = localStorage.getItem(KEY) !== "off";

  toggle() {
    this.on = !this.on;
    localStorage.setItem(KEY, this.on ? "on" : "off");
    if (this.on) this.start();
    this.level();
    return this.on;
  }
  /** Call from a press. Does nothing if the visitor turned sound off. */
  start() {
    if (!this.on) return;
    if (this.ctx) return void this.ctx.resume();
    if (!("AudioContext" in window)) return;
    const c = (this.ctx = new AudioContext());
    this.out = new GainNode(c, { gain: 0 });
    // Keeps a bell and a gust together from ever being too loud.
    const limit = new DynamicsCompressorNode(c, { threshold: -14, ratio: 8, attack: 0.004, release: 0.25 });
    this.out.connect(limit).connect(c.destination);
    this.noise = new AudioBuffer({ length: c.sampleRate * 7, numberOfChannels: 2, sampleRate: c.sampleRate });
    for (let ch = 0; ch < 2; ch++) {
      const d = this.noise.getChannelData(ch);
      // Pink noise: softer than white, closer to air.
      let [a, b, e] = [0, 0, 0];
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        a = 0.99765 * a + w * 0.099046;
        b = 0.963 * b + w * 0.2965164;
        e = 0.57 * e + w * 1.0526913;
        d[i] = (a + b + e + w * 0.1848) * 0.16;
      }
      // The end melts into the start, so the loop has no click.
      const n = c.sampleRate >> 1;
      for (let i = 0; i < n; i++) d[d.length - n + i] = d[d.length - n + i] * (1 - i / n) + d[i] * (i / n);
    }
    const bed = (type: BiquadFilterType, frequency: number, Q: number, from: number): Bed => {
      const src = new AudioBufferSourceNode(c, { buffer: this.noise!, loop: true, loopStart: 0.5 });
      const filter = new BiquadFilterNode(c, { type, frequency, Q });
      const gain = new GainNode(c, { gain: 0 });
      src.connect(filter).connect(gain).connect(this.out!);
      src.start(0, from);
      return { gain, filter };
    };
    this.beds = { wind: bed("bandpass", 380, 0.9, 1), sea: bed("lowpass", 620, 0.4, 3), rain: bed("highpass", 2600, 0.3, 5), fall: bed("bandpass", 300, 0.7, 2) };
    this.bells = new GainNode(c, { gain: 0.5 });
    const echo = new DelayNode(c, { delayTime: 0.31, maxDelayTime: 1 });
    const back = new GainNode(c, { gain: 0.36 });
    const dull = new BiquadFilterNode(c, { type: "lowpass", frequency: 2200 });
    this.bells.connect(this.out);
    this.bells.connect(echo).connect(dull).connect(back).connect(echo);
    back.connect(this.out);
    this.level();
    this.breathe();
    setInterval(() => this.breathe(), 2300);
    document.addEventListener("visibilitychange", () => void (document.hidden ? c.suspend() : this.on && c.resume()));
  }
  private level() {
    if (!this.ctx || !this.out) return;
    this.out.gain.setTargetAtTime(this.on ? 0.8 * this.quiet : 0, this.ctx.currentTime, this.on && this.quiet === 1 ? 0.9 : 0.12);
  }
  /** Whether something can be played right now without a press. */
  get ready() {
    return this.on && this.ctx?.state === "running";
  }
  /** Silence while the microphone listens, or the wind would be on the recording. */
  hush(on: boolean) {
    this.quiet = on ? 0 : 1;
    this.level();
  }
  /** Plays what somebody said. It comes out of the fog: dull at first, then clear, with the place around it turned down. */
  async speak(what: string | ArrayBuffer): Promise<Speaking> {
    const c = this.ctx ?? (this.mouth ??= new AudioContext());
    void c.resume();
    let file = what;
    if (typeof file === "string") {
      const r = await fetch(file);
      if (!r.ok) throw new Error(`The recording gave ${r.status}`);
      file = await r.arrayBuffer();
    }
    const buffer = await c.decodeAudioData(file);
    const t = c.currentTime + 0.05;
    const src = new AudioBufferSourceNode(c, { buffer });
    const fog = new BiquadFilterNode(c, { type: "lowpass", frequency: 420, Q: 0.3 });
    fog.frequency.setValueAtTime(420, t);
    fog.frequency.exponentialRampToValueAtTime(7500, t + 0.9);
    const loud = new GainNode(c, { gain: 0.95 });
    const echo = new DelayNode(c, { delayTime: 0.19, maxDelayTime: 1 });
    const back = new GainNode(c, { gain: 0.24 });
    const dull = new BiquadFilterNode(c, { type: "lowpass", frequency: 1500 });
    const far = new GainNode(c, { gain: 0.22 });
    src.connect(fog).connect(loud).connect(c.destination);
    fog.connect(echo).connect(dull).connect(back).connect(echo);
    dull.connect(far).connect(c.destination);
    this.quiet = 0.3;
    this.level();
    const over = new Promise<void>((done) => {
      src.onended = () => {
        this.quiet = 1;
        this.level();
        done();
      };
    });
    src.start(t);
    return { stop: () => src.stop(), far: () => Math.min(1, Math.max(0, (c.currentTime - t) / buffer.duration)), over };
  }
  /** What the place sounds like. Wind in km/h, the rest from 0 to 1. */
  around(a: Around) {
    this.now = a;
  }
  /** Gusts and waves come and go: every couple of seconds each bed heads somewhere new. */
  private breathe() {
    if (!this.ctx || !this.beds) return;
    const t = this.ctx.currentTime;
    const { wind, rain, snow, sea, high } = this.now;
    const gust = 0.55 + Math.random() * 0.75;
    const blow = (high ? 0.3 : 0.24 + Math.min(1, wind / 55) * 0.8) * (1 - snow * 0.35);
    this.beds.wind.gain.gain.setTargetAtTime(blow * gust, t, 1.1);
    this.beds.wind.filter.frequency.setTargetAtTime((high ? 240 : 300 + Math.min(60, wind) * 7) * (0.8 + gust * 0.35), t, 1.3);
    this.beds.rain.gain.gain.setTargetAtTime(rain * 0.26 * (0.85 + Math.random() * 0.3), t, 0.9);
    // A wave: in over about a second, out over the next few.
    this.beds.sea.gain.gain.cancelScheduledValues(t);
    this.beds.sea.gain.gain.setTargetAtTime(sea * (0.34 + Math.random() * 0.3), t, 0.45);
    this.beds.sea.gain.gain.setTargetAtTime(sea * 0.1, t + 0.95, 0.75);
  }
  /** Air rushing past on the way down. */
  falling() {
    if (!this.ctx || !this.beds || !this.on) return;
    const t = this.ctx.currentTime;
    const { gain, filter } = this.beds.fall;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(0.75, t, 0.9);
    gain.gain.setTargetAtTime(0, t + 2.6, 0.8);
    filter.frequency.cancelScheduledValues(t);
    filter.frequency.setTargetAtTime(1150, t, 1.2);
    filter.frequency.setTargetAtTime(220, t + 2.5, 0.8);
  }
  /** Bells as the fog rolls back. Five rising ones for a first discovery, two for a visit. */
  chime(first: boolean) {
    const notes = first ? [392, 493.88, 587.33, 739.99, 987.77] : [392, 587.33];
    notes.forEach((f, i) => this.bell(f, i * 0.16, first && i === notes.length - 1 ? 0.3 : 0.22));
  }
  private bell(f: number, after: number, loud: number) {
    if (!this.ctx || !this.bells || !this.on) return;
    const t = this.ctx.currentTime + after + 0.02;
    for (const [times, share, rings] of [[1, 1, 2.6], [2.01, 0.34, 1.5], [3.02, 0.14, 0.8], [5.4, 0.05, 0.35]]) {
      const o = new OscillatorNode(this.ctx, { frequency: f * times });
      const g = new GainNode(this.ctx, { gain: 0 });
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(loud * share, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + rings);
      o.connect(g).connect(this.bells);
      o.start(t);
      o.stop(t + rings + 0.05);
    }
  }
  /** Far away, a second or two after the flash. */
  thunder() {
    if (!this.ctx || !this.out || !this.noise || !this.on) return;
    const t = this.ctx.currentTime + 1.2 + Math.random() * 1.6;
    const src = new AudioBufferSourceNode(this.ctx, { buffer: this.noise });
    const low = new BiquadFilterNode(this.ctx, { type: "lowpass", frequency: 130 });
    const g = new GainNode(this.ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1.3, t + 0.25);
    g.gain.setTargetAtTime(0.5, t + 0.3, 0.3);
    g.gain.setTargetAtTime(0, t + 1.3, 0.8);
    src.connect(low).connect(g).connect(this.out);
    src.start(t, Math.random() * 3, 5);
  }
}
