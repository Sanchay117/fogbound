# Fogbound: build log

The whole Earth starts under fog. Everyone online clears the same planet. Drop somewhere real, lift the fog for everybody, and name the place if you got there first.

## Jan 1, 2027: first playable version
- Cut the Earth into 41,252 squares about 111 km wide. 11,391 of them count as land (Natural Earth shapes, Antarctica left out because the free satellite mosaic has no usable pictures there).
- Convex holds the shared planet. The cleared squares are packed as bits in 18 rows, one per ten degrees of latitude, so a new discovery re-sends a few hundred bytes to everyone, not the whole map.
- Landing spots come from Wikidata (CC0). 7,110 land squares, 62%, have a named place to land on. The first download included 2,284 craters that are not on Earth. They are filtered out.
- The fog is a shader drawn on a MapLibre globe, over the Sentinel-2 cloudless mosaic by EOX.
- Names are checked on the server: no slurs, links, phone numbers or markup. Two different visitors reporting a name hides it.
- `node scripts/check-backend.ts` plays a second visitor and tries to cheat: clearing squares far away, naming someone else's square, renaming, racing across the map. All 15 checks pass.

## Not done yet
- Error reporting with Sentry, hosting, and a test on a real phone.
