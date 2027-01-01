import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // Which squares are clear, packed as one bit each. 18 rows, one per ten degrees of
  // latitude, so a new discovery only re-sends a few hundred bytes to everyone.
  bands: defineTable({ band: v.number(), bits: v.bytes(), land: v.number() }).index("by_band", ["band"]),

  // One row per cleared square: who got there first, and what they called it.
  squares: defineTable({
    cell: v.number(),
    explorer: v.id("explorers"),
    nick: v.string(),
    near: v.optional(v.string()),
    name: v.optional(v.string()),
    lat: v.optional(v.number()), // where they were when they named it
    lon: v.optional(v.number()),
    namedAt: v.optional(v.number()),
    reports: v.optional(v.number()),
  })
    .index("by_cell", ["cell"])
    .index("by_named", ["namedAt"]),

  // `key` is the visitor's secret, kept in their browser. It never leaves the server.
  explorers: defineTable({
    key: v.string(),
    nick: v.string(),
    lat: v.optional(v.number()),
    lon: v.optional(v.number()),
    seenAt: v.number(),
    cleared: v.number(),
    allowance: v.number(),
    allowanceAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_seen", ["seenAt"]),

  reports: defineTable({ cell: v.number(), explorer: v.id("explorers") }).index("by_cell", ["cell", "explorer"]),
});
