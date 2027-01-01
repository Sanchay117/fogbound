import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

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
  })
    .index("by_q", ["q"])
    .index("by_tile", ["tile"]),

  // Each visitor's own logbook.
  visits: defineTable({ explorer: v.id("explorers"), q: v.number(), find: v.id("finds"), first: v.boolean() })
    .index("by_explorer", ["explorer", "q"]),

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
  explorers: defineTable({
    key: v.string(),
    nick: v.string(),
    lat: v.optional(v.number()),
    lon: v.optional(v.number()),
    seenAt: v.number(),
    squares: v.number(),
    finds: v.number(),
    foundAt: v.number(),
    allowance: v.number(),
    allowanceAt: v.number(),
    // What they have taken today, region by region. Starts again at midnight UTC.
    today: v.optional(v.object({ day: v.number(), finds: v.record(v.string(), v.number()), squares: v.record(v.string(), v.number()) })),
  })
    .index("by_key", ["key"])
    .index("by_seen", ["seenAt"]),
});
