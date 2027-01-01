# Fogbound: build log

**Play it: https://fogbound-eta.vercel.app/** (no sign-up)

The whole Earth starts under fog, and everyone online shares the same planet. Drop through the fog onto the real place, follow the glints, and be the first to find what is hidden there.

## Jan 1, 2027, 4:26 pm IST: the game is online
- The page is on Vercel, built from this repository.
- A shared link now shows a picture: the game's own globe, with a clearing drawn in for the picture.
- Deployed to Convex cloud, with all 26,282 places loaded. The same 23 checks pass against a separate cloud copy, so nothing on the real planet was taken by a test.

## Jan 1, 2027, 4:23 pm IST: light enough for the free plan
- **Two people playing for a minute made Convex read and write 1,358 KB.** At that rate the free plan's 1 GB a month is gone after about a day of play in total. Most of it was one query: each time anyone moved, every open page read the full records of the last 40 people.
- Positions, and the numbers behind the speed limits, now have small tables of their own. A page reads only the lanterns lit in the last few minutes, and its logbook no longer reloads when its owner moves. The same minute now costs 410 KB, and half as many function calls.
- Your name is in the corner from the start, and a press changes it.
- `node scripts/check-backend.ts` has 23 checks, and all pass.

## Jan 1, 2027, 4:15 pm IST: Sentry connected
- The game now reports to a real Sentry project. A test crash in the running game was sent and accepted.

## Jan 1, 2027, 3:54 pm IST: a fair planet, and six new things to do on it
- **You can't pick untouched ground any more.** A drop is random. You can only choose a place somebody has already found, or go to another person.
- **Nobody can take a continent.** One person gets at most ten new discoveries a day in any one ten-degree region, and the Convex function enforces it. Before this, one person could have taken all 1,394 places in India in an afternoon. Visiting places others found is never limited.
- **Real weather and night.** Rain and snow fall at the strength and wind direction Open-Meteo reports, and after dark only your own lantern lights the ground. The globe shows where it is night right now.
- **Postcards.** A picture of the find with its photo, its fact and who discovered it, drawn in the browser, and a link that lands a friend at the same place.
- **Collections.** Every kind of place belongs to one of 17 sets, such as 843 lighthouses or 873 shipwrecks.
- **Today's five.** The same five places for everyone on Earth, new at midnight UTC. The page and the server both work out the list from the date.
- **Other people's lanterns** glide across the ground live. Follow one and you go where they go, even when they drop somewhere new.
- **Sound**, made in the browser from the weather: wind, waves near the sea, rain, distant thunder, and bells when the fog rolls back. One button turns it off.
- `node scripts/check-backend.ts` has 22 checks now, and all pass.

## Jan 1, 2027, 3:40 pm IST: photos, names and Sentry
- **A gallery for every find.** Up to 24 photos from the place's Wikipedia article and from Wikimedia Commons within 10 km, ground photos first and pictures from space last. Tap one to see them full screen.
- **Your name on your finds.** Everyone starts with a made-up name like "Lost Walrus" and can change it. Names live in their own small Convex table, so a change shows on every old find and square at once without rewriting them. Rude names and names already taken are refused.
- **Sentry**, called from `src/report.ts`:
  - crashes, and failures the game survives (Wikipedia, photos, weather, map pictures, Convex), told once a visit each;
  - how long a drop and a gallery take, and frames per second on each device;
  - a "Wrong story?" button on every card. One tap sends the place and what is wrong with it, because wrong articles are this game's known weak spot.
  - Nothing about who the visitor is. Tested against a stand-in server that recorded everything sent: no secret key and no nickname in it. Not yet connected to a real Sentry project.
- **The satellite pictures have thin dark lines drawn across very bright snow.** That is in the originals. `src/snow.ts` paints them over as snowy pictures load.
- The weather has its own line, with a small drawing of it.
- `node scripts/check-backend.ts` has 17 checks now, and all pass.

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
- The server trusts where a visitor says they are, and someone who clears their browser data starts again as a new person with a new daily limit. It limits how fast anyone can clear fog or find things, but it can't prove nobody is scripting it.
- Some places still lead to the wrong article or a dull one. A full check of all of them is about a quarter done.
- Names are checked against a list of English swear words only.

## Not done yet
- A test on a real phone.
