# Fogbound

**The whole Earth is under fog, and everyone online shares the same planet.**

**[Play it](https://fogbound-eta.vercel.app/)** (no sign-up) · [Build log](hackathon.md)

[![The Earth wrapped in fog, with Africa and the Mediterranean showing through a clearing](public/card.jpg)](https://fogbound-eta.vercel.app/)

You drop through the fog at a random spot and land on the real satellite view. Glints in the fog mark hidden places: shipwrecks, ghost towns, craters, lighthouses. Follow one. If nobody has been there before, everyone who comes after you sees "Discovered by" and your name.

(The clearing in the picture was drawn in for the picture. The real planet is as clear as its visitors have made it.)

## For the judges

**See it in two minutes**
1. **Go straight to a real find:** [open this link](https://fogbound-eta.vercel.app/?at=1143307) and press **Take me there**. You land at Cuicuilco in Mexico and get its story, photos, the weather there right now, and who discovered it.
2. **Find one yourself:** press **Keep exploring**, then **Drop somewhere else**. You drift along on your own. Drag the ground or use the arrow keys to steer, and tap a glint to head for it.
3. **See that it is shared:** open [the game](https://fogbound-eta.vercel.app/) in a private window too, which counts as a second person. Tap the lantern with your first window's name on it. The second window now follows the first, live.

**What to check, and where**

| Question | Where to look |
|---|---|
| Is Convex really the backend? | [`convex/schema.ts`](convex/schema.ts) and [`convex/fog.ts`](convex/fog.ts) hold the planet. [`src/net.ts`](src/net.ts) is where the page watches it. |
| Can somebody fake being first? | `discover` in [`convex/fog.ts`](convex/fog.ts) decides on the server. [`scripts/check-backend.ts`](scripts/check-backend.ts) tries to cheat it. What it can't stop is under [Limits](#limits). |
| Is Sentry really running? | [`src/report.ts`](src/report.ts), and the **Wrong story?** button on every card. On the live page, filter the browser's network panel for `sentry` (an ad blocker may hide it). |
| Is it new for Build Break? | The first commit is from January 1, 2027. The [build log](hackathon.md) follows it from there. |

Also in the game: **today's five** (the same five places for everyone on Earth, new at midnight UTC), 17 collections, and postcards that land a friend at the same place.

## What Convex does
Convex is the planet. Every page watches the same data, so a clearing, a find or a moving lantern shows up everywhere without a reload.

- **Who was first is settled on the server.** A find is one mutation: it checks that you are really close, writes down the discoverer and rolls back the fog, all together. When two people arrive at the same moment, only one is the discoverer.
- **Limits are on the server too.** One person gets at most ten new discoveries a day in any one ten-degree region, so nobody takes a continent.
- **The fog is small.** Each 111 km block is one document: 50 bytes say which of its 400 squares are clear, 400 bytes say who cleared each one.

Files: [`convex/schema.ts`](convex/schema.ts), [`convex/fog.ts`](convex/fog.ts), [`convex/names.ts`](convex/names.ts), and the page's side in [`src/net.ts`](src/net.ts).

## What Sentry does
The stories come from Wikipedia, and some places lead to the wrong article. So every card has a **Wrong story?** button, and two taps send the place and what is wrong with it to Sentry as feedback. Sentry also gets:

- crashes, and the failures the game survives (Wikipedia, photos, weather, map pictures, Convex), once a visit each;
- how long a drop and a photo gallery take, and frames per second by screen size.

Nothing about who the visitor is gets sent. File: [`src/report.ts`](src/report.ts).

## Limits
- The pictures show about 10 metres to the dot, so you can see a harbour but not a boat.
- The server trusts where a visitor says they are, and someone who clears their browser data starts again as a new person. It limits how fast anyone can clear fog or find things, but can't prove nobody is scripting it.
- Some places still lead to the wrong article or a dull one. A full check of all 26,282 is about a quarter done.
- Names are checked against a list of English swear words only.

## Run it yourself
Needs Node 24. Without a Convex account, the backend runs on your own machine.

```bash
npm ci
npx convex dev
```

Leave that running. In a second terminal:

```bash
node scripts/list-places.ts
npx convex import --table places --replace scripts/raw/places.jsonl
npm run dev
```

`node scripts/check-backend.ts` plays two visitors against the local backend and tries to cheat. Sentry is optional: see [`.env.example`](.env.example).

## Credits
- **Satellite pictures:** [Sentinel-2 cloudless](https://cloudless.eox.at) 2020 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- **Places:** [Wikidata](https://www.wikidata.org), CC0. **Stories:** Wikipedia, CC BY-SA, linked from every card.
- **Photos:** Wikimedia Commons, each with its author and licence.
- **Weather:** [Open-Meteo](https://open-meteo.com), CC BY 4.0.
- **Made with:** [Convex](https://www.convex.dev), [Sentry](https://sentry.io), [MapLibre](https://maplibre.org), [Vite](https://vite.dev).
