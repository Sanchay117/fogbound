import { defineApp } from "convex/server";
import { v } from "convex/values";

// Optional, so the game runs without it. Then nobody can leave a voice, and everything else works.
export default defineApp({ env: { ASSEMBLY_API_KEY: v.optional(v.string()) } });
