// Picks the most surprising sentence out of an article, with plain rules. Used by the page and by the build script.
const HOT: [RegExp, number][] = [
  [/\b(legends?|myth\w*|folklore|haunted|ghosts?|cursed?|monsters?|pirates?|treasure|smuggl\w+|miracles?|devil|witch\w*|giants?|dragons?|mermaids?)\b/i, 4.5],
  [/\b(mysterious\w*|mystery|unexplained|strange\w*|unusual\w*|bizarre|surpris\w+|accident\w*|by mistake|secret\w*|hidden|illegal\w*|forbidden|banned)\b/i, 3.4],
  [/\b(the|world's|Earth's) (only|first|last|largest|deepest|highest|oldest|longest|smallest|coldest|hottest|driest|wettest|tallest|youngest|steepest|heaviest|biggest|busiest|most)\b/i, 2.6],
  [/\b(in the world|on Earth|in history|ever (recorded|built|found|made|seen)|world record|Guinness)\b/i, 2.6], [/\b(northernmost|southernmost|only place|nowhere else|found only)\b/i, 2.4],
  [/\b(abandoned|deserted|uninhabited|submerged|flooded|drowned|sank|sunk|sunken|wreck\w*|torpedoed|disappeared|vanished|exploded|explosion|erupted|eruption|buried|burn(ed|t|ing)|destroyed|collapsed|blown up|swallowed|evacuated)\b/i, 2.6],
  [/\b(killed|executed|murder\w*|massacre|battle|siege|besieged|escaped?|stranded|crashed|shipwreck|survivors?|survived|starv\w+|cannibal\w*|prisoners?|exile[d]?|plague|tsunami|earthquake|meteorites?|bomb\w*)\b/i, 2],
  [/\b(named (after|for)|name (means|comes)|meaning|nicknamed?|known as the|so[- ]called)\b/i, 1.6], [/\b(fossils?|dinosaurs?|mammoths?|whales?|sharks?|penguins?|crocodiles?|snakes?|bats|elephants?|lions?|bears?|flamingos?)\b/i, 1.9],
  [/\b(nuclear|space|astronauts?|NASA|satellite|radioactive|film(ed|s)?|movie|James Bond|Star Wars|novel|painted|poem|Napoleon|Hitler|Stalin|Darwin|Cook|Columbus|Viking|emperor|king|queen|sultan|pharaoh|pope)\b/i, 1.5],
  [/\b(pink|blood|boiling|acid\w*|glow\w*|upside|underwater|floating|underground|tunnels?|carved|skeletons?|skulls?|mumm\w+|gold|diamonds?|salt)\b/i, 1.7], [/\b\d{1,3}(,\d{3})+ (years|people|islands|steps|metres|meters|feet|tons|tonnes)\b/i, 1.3],
];
const DULL = /\b(census|municipality|administrative|postal code|comprises|district of|population was|sq mi|Köppen|listed below|coordinates|elected|constituency|catchment|tributary|hectares|UTC|abbreviat\w+|romani[sz]ed|pronounced|transliterat\w+|prefecture-level|Statistical|listed (on|as)|protected area|designated)\b/i;
// A sentence that leans on the one before it makes no sense alone. "It" is fine early on: it means the place.
const LEANS = /^(They|He|She|This|These|Those|That|There|His|Her|Their|However|But|In addition|Also|Another|Both|Such|Although|According|Furthermore|Moreover|Today|Then|Here|Other|Some|As a result|The (latter|former|second|other|same|site was added))\b/;
export const sentences = (t: string) => t.replace(/\s+/g, " ").split(/(?<=[\p{L}\d)”"’%]{2}[.!?])\s+(?=[\p{Lu}“"])/u).map((s) => s.trim());
// Brackets go, from the inside out: they mostly hold pronunciations and other spellings.
export const tidy = (s: string) => s.replace(/\s*\([^()]*\)/g, "").replace(/\s*\([^()]*\)/g, "").replace(/\s*\[[^\[\]]*\]/g, "").replace(/\s+([,.;])/g, "$1").replace(/,\s*,/g, ",").replace(/ {2,}/g, " ").trim();

/** `name` is the place itself: being called Cook or Gold Hill doesn't make a sentence exciting. */
export function rate(text: string, name = ""): { fact: string; score: number } | null {
  const body = text.split(/\n==+ *(See also|References|External links|Notes|Bibliography|Further reading|Gallery|Demographics|Transport|Climate|Sources|Footnotes|Citations)/)[0].replace(/\n?==+[^=\n]+==+/g, "\n");
  const own = new Set(name.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 2));
  let best: { fact: string; score: number } | null = null;
  body.split(/\n+/).flatMap(sentences).forEach((raw, i) => {
    const s = tidy(raw);
    if (s.length < 42 || s.length > 220 || LEANS.test(s) || DULL.test(s) || /[;:]|\b(km2|km²|ISBN)\b/.test(s) || !/[.!?]["”]?$/.test(s) || (i > 7 && /^(It|Its)\b/.test(s))) return;
    const said = s.replace(/\p{L}+/gu, (w) => (own.has(w.toLowerCase()) ? "_" : w));
    const score = HOT.reduce((n, [r, w]) => n + (r.test(said) ? w : 0), 0) - Math.min(1.2, i * 0.015) - s.length / 260 - (i === 0 ? 0.5 : 0);
    if (score > (best?.score ?? 2.2)) best = { fact: s, score };
  });
  return best;
}
