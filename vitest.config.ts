import { defineConfig } from "vitest/config";

// Unit-Tests laufen ohne Cloudflare-Plugin.
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
