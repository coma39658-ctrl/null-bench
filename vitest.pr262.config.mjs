import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: "./signaling/cloudflare/wrangler.signaling-pr261-staging-20261129.jsonc",
      },
    }),
  ],
  test: {
    include: ["tests/ezero_pr262_durable_object_workerd_runtime_20261201.test.js"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
