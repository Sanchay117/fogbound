// Recordings travel as plain WAV: one channel, 16,000 samples a second, 16 bits. Ten seconds is 320 KB, every
// browser can play it, and the server can check every byte of it without any library.
import { LONGEST_S } from "./manners.ts";
export const RATE = 16_000;
export const BARS = 44;
const HEAD = 44;

function head(samples: number): DataView {
  const d = new DataView(new ArrayBuffer(HEAD));
  const word = (at: number, s: string) => [...s].forEach((c, i) => d.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF"), d.setUint32(4, 36 + samples * 2, true), word(8, "WAVEfmt "), d.setUint32(16, 16, true);
  d.setUint16(20, 1, true), d.setUint16(22, 1, true), d.setUint32(24, RATE, true), d.setUint32(28, RATE * 2, true);
  d.setUint16(32, 2, true), d.setUint16(34, 16, true), word(36, "data"), d.setUint32(40, samples * 2, true);
  return d;
}

export function toWave(sound: Float32Array): ArrayBuffer {
  const out = new Uint8Array(HEAD + sound.length * 2);
  out.set(new Uint8Array(head(sound.length).buffer));
  const d = new DataView(out.buffer);
  for (let i = 0; i < sound.length; i++) d.setInt16(HEAD + i * 2, Math.round(Math.max(-1, Math.min(1, sound[i])) * 32767), true);
  return out.buffer;
}

/** Checks that this really is one of our recordings. Gives its length, and its shape as bars from 0 to 100. */
export function measure(file: ArrayBuffer): { seconds: number; shape: number[] } | null {
  const samples = (file.byteLength - HEAD) / 2;
  if (!Number.isInteger(samples) || samples < RATE * 0.6 || samples > RATE * (LONGEST_S + 0.5)) return null;
  const want = new Uint8Array(head(samples).buffer);
  const have = new Uint8Array(file, 0, HEAD);
  if (want.some((b, i) => b !== have[i])) return null;
  return { seconds: Math.round((samples / RATE) * 10) / 10, shape: bars(new Int16Array(file.slice(HEAD))) };
}

export function bars(sound: ArrayLike<number>, n = BARS): number[] {
  const loud = Array.from({ length: n }, (_, b) => {
    let sum = 0;
    const from = Math.floor((b * sound.length) / n);
    const to = Math.floor(((b + 1) * sound.length) / n);
    for (let i = from; i < to; i++) sum += sound[i] * sound[i];
    return Math.sqrt(sum / Math.max(1, to - from));
  });
  const top = Math.max(...loud, 1e-9);
  return loud.map((x) => Math.round(100 * Math.sqrt(x / top)));
}
