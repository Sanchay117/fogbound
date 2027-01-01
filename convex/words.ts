// Made-up names, so nobody has to type one in and nobody can be rude.
const FIRST = ["Quiet", "Brisk", "Lost", "Patient", "Salty", "Early", "Distant", "Curious", "Windy", "Stubborn", "Sleepy", "Bold", "Muddy", "Northern", "Lucky", "Wandering"];
const SECOND = ["Heron", "Otter", "Tern", "Fox", "Ibex", "Puffin", "Moth", "Walrus", "Crane", "Lynx", "Gecko", "Yak", "Plover", "Seal", "Hare", "Kestrel"];
export const nickname = (a: number, b: number) =>
  `${FIRST[Math.floor(a * FIRST.length)]} ${SECOND[Math.floor(b * SECOND.length)]}`;
