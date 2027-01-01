import { WONDERS } from "./wonders.ts";

export const STOPS = 5;
/** Days since 1970, in UTC, so everyone on Earth is on the same expedition. */
export const today = (now = Date.now()) => Math.floor(now / 86_400_000);
/** The five places for a day. The page and the server both work it out, and always agree. */
export function expedition(day: number): number[] {
  let s = (day * 2654435761) >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const left = [...WONDERS];
  return Array.from({ length: STOPS }, () => left.splice(Math.floor(next() * left.length), 1)[0]);
}
