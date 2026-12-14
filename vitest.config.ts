import { defineConfig } from "vitest/config";
import path from "node:path";
import fs from "node:fs";

// Load .env / .env.local for DATABASE_URL (DB-backed tests) without extra deps.
for (const f of [".env", ".env.local"]) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
}

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname) } },
  test: { include: ["tests/**/*.test.ts"], testTimeout: 30_000, fileParallelism: false, env: { MOCK_PROVIDERS: "1", MOCK_COACH: "1" } },
});
