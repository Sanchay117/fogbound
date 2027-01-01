# Hackathon log

- **Project:** Fogbound
- **Event:** Build Break
- **What it does:** A shared planet under fog: drop through onto the real satellite view, follow the glints, and be the first to find what is hidden there.
- **Live app:** https://fogbound-eta.vercel.app/
- **Repo:** https://github.com/Sanchay117/fogbound
- **Frontend:** Vercel
- **Convex deployment:** https://artful-jellyfish-568.convex.cloud
- **Components:** none
- **Partner stack:** convex, assemblyai, sentry
- **Convex features:** schema, tables, indexes, queries, mutations, realtime queries, actions, scheduled functions, file storage, environment variables
- **Auth:** none
- **AI models:** assemblyai-stt-3-7
- **Started:** 2027-01-01T08:16:42Z
- **Last updated:** 2027-01-01T16:27:09Z

## Partner evidence

- **Convex:** the shared planet: who cleared each square, who found each place first, where everyone's lantern is, names, daily limits and today's five, all watched live by every open page (`convex/schema.ts`, `convex/fog.ts`, `convex/names.ts`, `src/net.ts`)
- **AssemblyAI:** the discoverer of a place can leave ten seconds of speech there. AssemblyAI writes it down, translates it and screens it before anybody else can hear it (`convex/voice.ts`, `shared/manners.ts`, `src/voice.ts`)
- **Sentry:** crashes and failures the game survives, how long a drop and a gallery take, frames per second by screen size, and the "Wrong story?" button on every card, which sends feedback about a place (`src/report.ts`, `src/main.ts`, `src/card.ts`)

## Log

### 2027-01-01 - 0d862f2
First playable version: one button drops you through the fog onto the real satellite
view, and everyone clears the same planet. Convex holds the shared fog, and the fog itself is
a shader on a MapLibre globe (`convex/fog.ts`, `src/fog-layer.ts`).
Wikidata's crater list included 2,284 craters that are not on Earth, so they are filtered out.
Convex features: schema, indexes, queries, mutations, realtime queries.

### 2027-01-01 - 4e45d7e
Made it about exploring. The first version was pretty, but there was nothing to do after you
landed. Squares went from 111 km wide to about 5.5 km, and each 111 km block is one Convex
document: 50 bytes say which of its 400 squares are clear, 400 bytes say who discovered each.
Added 26,282 places from Wikidata (shipwrecks, ghost towns, craters, caves, lighthouses) that
show as glints with a hint, never a name. Convex checks that you are really close before a find
counts. 131 places have a hand-written fact, and a script checks each against its Wikipedia
article; reading the sources had me reword 48 of them (`scripts/check-wonders.ts`).
A link to Google Street View opened a black screen at five of nine places, so it opens the map.

### 2027-01-01 - 803bf5d
Photos, names and Sentry. Every find has up to 24 photos from its Wikipedia article and from
Wikimedia Commons within 10 km. People can change their made-up name; names have their own
small Convex table, so a change shows on every old find at once (`convex/names.ts`).
Sentry gets crashes, survived failures, timings and frame rates, and "Wrong story?" on a card
sends a place with a wrong article in two taps, this game's known weak spot (`src/report.ts`).
Tested against a stand-in server that recorded everything sent: no secret key, no nickname.

### 2027-01-01 - 9c2f20d
Made the planet fair. A drop is random now, and one person gets at most ten new discoveries a
day in any one ten-degree region, checked in the Convex mutation. Before this, one person could
have taken all 1,394 places in India in an afternoon.
Added real weather and night, postcards with a link that lands a friend at the same place,
17 collections, today's five (the same for everyone on Earth), other people's lanterns gliding
live, following one, and sound made in the browser from the weather (`shared/rules.ts`,
`shared/daily.ts`, `src/sky.ts`, `src/mates.ts`, `src/postcard.ts`, `src/sound.ts`).

### 2027-01-01 - 872b57d
Connected the real Sentry project: a test crash in the running game was sent and accepted.
Made it light enough for the free plan. Two people playing for a minute made Convex read and
write 1,358 KB, mostly because each move made every open page read full records of 40 people.
Positions and speed limits now have small tables of their own, and the same minute costs 410 KB
and half as many function calls (`convex/schema.ts`, `convex/fog.ts`).
All 23 backend checks pass, including two people reaching one place at the same moment and the
obvious ways to cheat (`scripts/check-backend.ts`).

### 2027-01-01 - 5ac5783
Online. The backend runs on Convex cloud with all 26,282 places loaded, and the page is on
Vercel. The same 23 checks pass against a separate cloud copy, so no test took a first find on
the real planet. A shared link shows a picture of the game's own globe (`public/card.jpg`).

### 2027-01-01 - 891e7c2
Voices. Whoever discovers a place can leave up to ten seconds of speech there, and everyone who
arrives later hears it come out of the fog, with the words in their own language. Nobody else
can hear it until AssemblyAI has written it down and screened it (`convex/voice.ts`, `src/voice.ts`).
Trying real recordings first changed the design. The screening covers only eight languages, so
others are refused. It labels a war memorial as violently as a threat, and gave no label to a
sentence about self-harm, so the last word is with our own rules (`shared/manners.ts`).
Eleven recordings through the whole path all came out right, and so did two people in two
browsers. So did twelve more natural ones, one of them quiet and windy. The voices in those tests
came from a computer, not from people, and so does the one at Cuicuilco, which says so.
Also tried Firecrawl for better stories at 20 random places. About seven beat what the card
says now, but two were wrong, one of them a fairy tale about a different island. Left it out.
Convex features: actions, scheduled functions, file storage, environment variables.

### 2027-01-01 - d5a907d
Voices are live. Checking the live page turned up a bug: a link to a place you had already been
to dropped you there without its card, so without its voice. The logbook and the list of latest
finds did the same, so finders couldn't reopen their own place to leave a voice. All of them open
the card now (`visit` in `src/main.ts`). That check also took a first find on the real planet by
accident: Culhuacán, discovered by "Quiet Moth", is a test and not a person.

### 2027-01-01 - 85937d0
Made the demo video (https://youtu.be/3lO8Q2u-DYg, 1 min 31 s). It was filmed in a separate copy
of the game with its own Convex backend, so it used up no first find on the real planet.
Played the game through in Firefox as well as Chrome: dropping, a shared link, the card, photos
and a voice all work there, with no errors.

### 2027-01-01 - 8b1ea74
The fog could disappear for good. A browser may take the graphics away from a page and give them
back, as phones do when you switch apps. The map rebuilt itself after that, but the fog did not,
so the whole Earth was bare until a reload. Found by looking at the live page, then reproduced by
taking the graphics away on purpose: in space, during the fall and on the ground, the fog now
comes back (`src/main.ts`, `src/fog-layer.ts`).
