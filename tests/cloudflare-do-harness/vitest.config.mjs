import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      remoteBindings: false,
      wrangler: { configPath: "./wrangler.jsonc" }
    })
  ],
  test: {
    include: ["./*.test.mjs"],
    testTimeout: 30000,
    hookTimeout: 30000,
    maxWorkers: 1
  }
});
