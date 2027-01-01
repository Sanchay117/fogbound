import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";

const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });

/** Returns the tidied name, or a reason it can't be used. */
export function checkName(raw: string): { ok: true; name: string } | { ok: false; why: string } {
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (name.length < 2) return { ok: false, why: "That name is too short." };
  if (name.length > 32) return { ok: false, why: "Keep it to 32 characters." };
  if (!/^[\p{L}\p{M}\p{N} '’.,!?&-]+$/u.test(name)) return { ok: false, why: "Use letters, numbers and simple punctuation." };
  if (/(https?|www\.|\.(com|net|org|io|xyz|ru)\b)/i.test(name)) return { ok: false, why: "No links, please." };
  if (/\d{6,}/.test(name.replace(/[ .-]/g, ""))) return { ok: false, why: "No phone numbers, please." };
  if (matcher.hasMatch(name)) return { ok: false, why: "Please pick a kinder name." };
  return { ok: true, name };
}

const FIRST = ["Quiet", "Brisk", "Lost", "Patient", "Salty", "Early", "Distant", "Curious", "Windy", "Stubborn", "Sleepy", "Bold", "Muddy", "Northern", "Lucky", "Wandering"];
const SECOND = ["Heron", "Otter", "Tern", "Fox", "Ibex", "Puffin", "Moth", "Walrus", "Crane", "Lynx", "Gecko", "Yak", "Plover", "Seal", "Hare", "Kestrel"];
export const nickname = (a: number, b: number) =>
  `${FIRST[Math.floor(a * FIRST.length)]} ${SECOND[Math.floor(b * SECOND.length)]}`;
