// What may be left at a place as a voice, decided from what AssemblyAI heard. Plain rules, so they can be read and tested.
export type Heard = {
  text: string; // as it was said
  english: string;
  labels: Record<string, number> | null; // what kind of talk it is, 0 to 1. Null when that check didn't run.
};
export const LONGEST_S = 10;
const SURE = 0.5;
const NEVER = ["hate_speech", "profanity", "nsfw", "pornography", "drugs", "marijuana", "gambling"];
const VIOLENT = ["crime_violence", "terrorism", "weapons"];

// "1,200 sailors died when this ship was bombed" is labelled as violent as a death threat, and this planet is full
// of wrecks and battlefields. So violence is refused only when it is aimed at somebody, or is a plan.
const AIMED = /\b(you|your|yours|yourself|you'(re|ll|ve|d))\b|\b(i|we|i'm|we're|they)\b[^.!?]{0,20}\b(will|going to|gonna|want to|should|must|plan to)\b|\b(i'll|we'll)\b|\b(everyone|everybody|all of them|they all|nobody)\b[^.!?]{0,20}\b(should|must|will|deserves?)\b/i;
const KIND = /\b(thank|thanks to|miss|love|remember|honou?r|salute|forgive) you\b/gi; // "my grandfather was shot here, I came to say thank you"
const SELF = /\b(kill|hurt|harm|hang|shoot|cut)(ing)? myself\b|\b(end|ending|take|taking) my (own )?life\b|\bsuicid|\b(want|going) to die\b/i;
const PHONE = /(?:\p{Nd}[\s().+-]*){7,}/u;
const ADDRESS = /https?:|\bwww\b|\b[\p{L}\p{N}-]+\.(com|net|org|io|co|in|me|app|dev|xyz|shop|info|biz|ru|de|uk)\b|\bdot com\b|\S@\S/iu;

/** Why this can't be left for others to hear, in words for the person who said it. Null when it can. */
export function whyNot(h: Heard, rude: (s: string) => boolean): string | null {
  if (!/\p{L}{2}/u.test(h.text)) return "We couldn't hear any words. Try again, a little louder.";
  if (SELF.test(h.english)) return "We haven't left this one here. If things are heavy right now, findahelpline.com lists free people to talk to, almost anywhere.";
  if (!h.labels || !h.english) return "We couldn't check this one. Try again.";
  const is = (l: string) => (h.labels![l] ?? 0) >= SURE;
  if (NEVER.some(is) || rude(h.english) || rude(h.text)) return "Strangers of all ages will hear this, so we can't leave it here. Try another way of saying it.";
  if (VIOLENT.some(is) && AIMED.test(h.english.replace(KIND, ""))) return "That could sound like a threat to someone. Try another way of saying it.";
  if (PHONE.test(h.text) || ADDRESS.test(h.text) || ADDRESS.test(h.english)) return "Leave out phone numbers, emails and websites.";
  return null;
}
