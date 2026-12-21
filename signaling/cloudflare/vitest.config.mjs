import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      remoteBindings: false,
      wrangler: {
        configPath: "./wrangler.root-approved-android-enrollment-candidate-v1.jsonc"
      }
    })
  ],
  test: {
    include: ["./test/**/*.test.js"],
    testTimeout: 30000,
    hookTimeout: 30000
  }
});
