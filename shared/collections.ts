// The sets people collect. A kind belongs to the first one it fits.
export const SETS: [string, RegExp][] = [
  ["Lighthouses", /lighthouse/], ["Shipwrecks", /shipwreck/], ["Ghost towns", /ghost|abandoned|drowned|erased|vanished|failed city/],
  ["Volcanoes", /volcano|caldera|lava|geyser|hot spring|burning/], ["Craters and canyons", /crater|canyon|sinkhole|gorge/],
  ["Castles and forts", /castle|fort\b|palace|prison/], ["Ancient places", /archaeolog|ancient|ruin|pyramid|viking|stone jars|desert drawings|hand cave/],
  ["Caves", /cave/], ["Waterfalls", /waterfall/], ["Ice", /glacier|fjord|ice\b/], ["Sacred places", /monaster|mosque|temple|cathedral|church|sacred|statue/],
  ["Islands", /island|atoll|archipelago|rock\b/], ["Water", /lake|lagoon|reservoir|river|bay|waters/], ["High places", /mountain|plateau|peak/],
  ["Big machines", /mine\b|dam\b|nuclear|spaceport|observatory|bridge|station|telescope/], ["Towns", /town|city|village/],
  ["Wild places", /park|reserve|\bcape|peninsula|valley|desert|oasis|delta|arch\b|forest/],
];
export const setOf = (kind: string) => SETS.find(([, r]) => r.test(kind))?.[0] ?? "Everything else";
