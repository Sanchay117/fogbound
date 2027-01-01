import { LONGEST_S } from "../shared/manners.ts";
import { RATE } from "../shared/wave.ts";

// Takes the raw samples as they come. Browsers record in different formats, and not all of them can play each other's.
const TAP = `registerProcessor("tap", class extends AudioWorkletProcessor {
  process([input]) { if (input[0]) this.port.postMessage(input[0].slice()); return true; }
});`;

export type Recording = { stop: () => void; done: Promise<Float32Array | null> };
export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && "AudioWorkletNode" in window;

/** Listens for ten seconds at most. Call from a press. `hear` gets how loud it is right now, and how far along we are. */
export async function record(hear: (loud: number, seconds: number) => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = new AudioContext();
  const url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
  const chunks: Float32Array[] = [];
  let size = 0;
  let finish: (s: Float32Array | null) => void;
  const done = new Promise<Float32Array | null>((ok) => (finish = ok));
  let over = false;
  const stop = () => {
    if (over) return;
    over = true;
    for (const t of stream.getTracks()) t.stop();
    const all = new Float32Array(size);
    let at = 0;
    for (const c of chunks) all.set(c, at), (at += c.length);
    const rate = ctx.sampleRate;
    void ctx.close();
    void tidy(all, rate).then(finish, () => finish(null));
  };
  try {
    await ctx.audioWorklet.addModule(url);
    await ctx.resume();
    const tap = new AudioWorkletNode(ctx, "tap", { numberOfOutputs: 1 });
    tap.port.onmessage = ({ data }: { data: Float32Array }) => {
      if (over) return;
      chunks.push(data);
      size += data.length;
      let sum = 0;
      for (const x of data) sum += x * x;
      hear(Math.sqrt(sum / data.length), size / ctx.sampleRate);
      if (size >= ctx.sampleRate * LONGEST_S) stop();
    };
    ctx.createMediaStreamSource(stream).connect(tap).connect(ctx.destination); // it writes nothing out, but has to lead somewhere to run
  } catch (e) {
    stop();
    throw e;
  } finally {
    URL.revokeObjectURL(url);
  }
  return { stop, done };
}

/** Cuts the quiet off both ends, evens out how loud it is, and brings it to 16,000 samples a second. */
async function tidy(raw: Float32Array, rate: number): Promise<Float32Array | null> {
  const step = Math.round(rate / 50);
  const loud: number[] = [];
  for (let i = 0; i + step <= raw.length; i += step) {
    let sum = 0;
    for (let j = i; j < i + step; j++) sum += raw[j] * raw[j];
    loud.push(Math.sqrt(sum / step));
  }
  const top = Math.max(0, ...loud);
  if (top < 0.002) return null; // a muted microphone
  const speaks = (x: number) => x > Math.max(0.0015, top * 0.06);
  const first = Math.max(0, loud.findIndex(speaks) - 8) * step;
  let end = loud.length - 1;
  while (end > 0 && !speaks(loud[end])) end--;
  const last = Math.min(raw.length, (end + 15) * step);
  const length = Math.ceil(((last - first) / rate) * RATE);
  if (length < RATE * 0.6) return null;
  const off = new OfflineAudioContext(1, length, RATE);
  const buffer = off.createBuffer(1, last - first, rate);
  buffer.copyToChannel(raw.slice(first, last), 0);
  const src = new AudioBufferSourceNode(off, { buffer });
  const rumble = new BiquadFilterNode(off, { type: "highpass", frequency: 80 });
  src.connect(rumble).connect(off.destination);
  src.start();
  const out = (await off.startRendering()).getChannelData(0);
  let peak = 0;
  for (const x of out) peak = Math.max(peak, Math.abs(x));
  const gain = Math.min(12, 0.85 / Math.max(peak, 1e-6));
  const edge = RATE / 50;
  for (let i = 0; i < out.length; i++) out[i] *= gain * Math.min(1, i / edge, (out.length - 1 - i) / edge);
  return out;
}
