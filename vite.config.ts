import { execSync } from "node:child_process";
import { defineConfig } from "vite";

// Sentry says which version a fault came from: the git commit it was built at.
const release = () => {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "unknown";
  }
};
export default defineConfig({
  define: { __RELEASE__: JSON.stringify(process.env.RELEASE ?? release()) },
  build: { sourcemap: true }, // the code is public anyway, and it makes Sentry's reports readable
});
