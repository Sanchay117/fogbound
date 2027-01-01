# Fogbound: build log

The whole Earth starts under fog, and everyone online shares the same planet. Drop through the fog onto the real place, follow the glints, and be the first to find what is hidden there.

## Jan 1, 2027, 2:50 pm IST: made it about exploring
The first version had squares 111 km wide and let you name them. It was pretty, but there was nothing to do after you landed. So:
- **Small squares.** About 5.5 km wide, 400 to each old one. You only see what is close to you, and the fog lifts as you move. Each 111 km block is one Convex document: 50 bytes say which squares are clear, 400 bytes say who discovered each one.
- **No naming.** Every square and every find says who discovered it.
- **26,282 places to find**, from Wikidata: shipwrecks, ghost towns, craters, caves, lighthouses. They show as glints in the fog with a hint, never a name. Convex checks that you are really close before it counts.
- **131 of them have a hand-written fact**, and a script checks each one against its Wikipedia article. Reading the sources had me reword 48 of them, most because they said more than the article did.
- **Other places** get their fact from Wikipedia, in the visitor's browser. Plain rules pick the most surprising sentence. Not every place has one.
- **Where am I?** A small globe in the corner, and one tap to pull back to a map with borders and city names.
- **Photos from the ground** come from Wikimedia Commons. A link opens the same spot in Google Maps. It went straight to Street View at first, but five of the nine places tried had no picture there and opened a black screen.
- `node scripts/check-backend.ts` plays two visitors and tries to cheat. All 14 checks pass, including two people reaching the same place at the same moment.

## Jan 1, 2027, 1:50 pm IST: first playable version
- Convex holds the shared planet, and the fog is a shader drawn on a MapLibre globe over the Sentinel-2 cloudless mosaic by EOX.
- Wikidata's crater list included 2,284 craters that are not on Earth. They are filtered out.

## Limits
- The pictures show about 10 metres to the dot, so you can see a harbour but not a boat.
- The server trusts where a visitor says they are. It limits how fast anyone can clear fog or find things, but it can't prove nobody is scripting it.
- Some places still lead to the wrong article or a dull one. A full check of all of them is running.

## Not done yet
- Error reporting with Sentry, hosting, and a test on a real phone.
