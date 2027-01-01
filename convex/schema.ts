import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const taken = v.object({ day: v.number(), finds: v.record(v.string(), v.number()), squares: v.record(v.string(), v.number()) });

export default defineSchema({
  // The view from space: how clear each 111 km block is, one byte each. 18 rows, one per ten
  // degrees of latitude, so a change re-sends a few thousand bytes, not the planet.
  bands: defineTable({ band: v.number(), levels: v.bytes(), squares: v.number(), finds: v.number() }).index("by_band", ["band"]),

  // Up close: one row per block that anybody has been to. 400 small squares as bits, and for
  // each square one byte saying which of `people` discovered it.
  blocks: defineTable({
    block: v.number(),
    bits: v.bytes(),
    who: v.bytes(),
    people: v.array(v.object({ id: v.id("explorers"), nick: v.string() })),
    count: v.number(),
    told: v.number(), // the count when the view from space was last updated
  }).index("by_block", ["block"]),

  // Everything there is to find. Loaded from Wikidata with `npx convex import`, never by visitors.
  places: defineTable({
    q: v.number(), tile: v.number(), name: v.string(), kind: v.string(),
    lat: v.number(), lon: v.number(), roll: v.number(), wonder: v.boolean(),
  }).index("by_q", ["q"]),

  // Places somebody has found, and who got there first.
  finds: defineTable({
    q: v.number(), tile: v.number(), name: v.string(), kind: v.string(),
    lat: v.number(), lon: v.number(), wonder: v.boolean(),
    explorer: v.id("explorers"), nick: v.string(), visitors: v.number(),
    voiced: v.optional(v.boolean()), // whoever found it left their voice here
  })
    .index("by_q", ["q"])
    .index("by_tile", ["tile"]),

  // Each visitor's own logbook.
  visits: defineTable({ explorer: v.id("explorers"), q: v.number(), find: v.id("finds"), first: v.boolean() })
    .index("by_explorer", ["explorer", "q"]),

  // What discoverers said at the places they found, at most one to a place. Others hear it only while it is `live`.
  voices: defineTable({
    q: v.number(), explorer: v.id("explorers"), sound: v.optional(v.id("_storage")), seconds: v.number(), shape: v.array(v.number()),
    state: v.union(v.literal("checking"), v.literal("live"), v.literal("refused"), v.literal("hidden")),
    why: v.optional(v.string()),
    language: v.optional(v.string()), said: v.optional(v.string()), texts: v.optional(v.record(v.string(), v.string())),
  }).index("by_q", ["q"]),
  complaints: defineTable({ voice: v.id("voices"), explorer: v.id("explorers") }).index("by_voice", ["voice"]),
  // How many voices were left on a day, by each person and (without `explorer`) by everyone.
  voiceDays: defineTable({ day: v.number(), explorer: v.optional(v.id("explorers")), count: v.number() })
    .index("by_explorer", ["explorer", "day"]),

  // Names people chose for themselves. Kept apart from `explorers`, which changes all the time,
  // so reading a name doesn't make every open page reload. `plain` is for spotting the same name twice.
  names: defineTable({ explorer: v.id("explorers"), nick: v.string(), plain: v.string(), at: v.number() })
    .index("by_explorer", ["explorer"])
    .index("by_plain", ["plain"]),

  // Who has reached how many of a day's five places. `at` is when they reached their latest one.
  expeditions: defineTable({ day: v.number(), explorer: v.id("explorers"), nick: v.string(), done: v.array(v.number()), left: v.number(), at: v.number() })
    .index("by_explorer", ["explorer", "day"])
    .index("by_rank", ["day", "left", "at"]),

  // `key` is the visitor's secret, kept in their browser. It never leaves the server.
  // Hardly ever changes, because every open logbook reads it again when it does. What changes all
  // the time is in the two tables below.
  explorers: defineTable({
    key: v.string(),
    nick: v.string(),
    seenAt: v.number(),
    // Only in rows from before those two tables.
    lat: v.optional(v.number()),
    lon: v.optional(v.number()),
    squares: v.optional(v.number()),
    finds: v.optional(v.number()),
    foundAt: v.optional(v.number()),
    allowance: v.optional(v.number()),
    allowanceAt: v.optional(v.number()),
    today: v.optional(taken),
  }).index("by_key", ["key"]),

  // How fast each visitor is going, and what they have taken today, region by region (from midnight UTC).
  paces: defineTable({
    explorer: v.id("explorers"), squares: v.number(), finds: v.number(), foundAt: v.number(),
    allowance: v.number(), allowanceAt: v.number(), today: v.optional(taken),
  }).index("by_explorer", ["explorer"]),

  // Where each lantern is. Small, because everyone online reads all the lit ones each time one moves.
  lamps: defineTable({ explorer: v.id("explorers"), nick: v.string(), lat: v.number(), lon: v.number(), at: v.number() })
    .index("by_explorer", ["explorer"])
    .index("by_at", ["at"]),
});
