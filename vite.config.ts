import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    tsconfigPaths(),
    VitePWA({
      register: true,
      includeAssets: [
        "/favicon.ico",
        "/manifest.json",
        "/icons-192x192.png",
        "/icons-512x512.png",
      ],
      manifestPath: "/manifest.json",
      workboxOptions: {
        runtimeCaching: [],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        assetFileNames: "assets/[name][extname]",
        chunkFileNames: "assets/[name]-[hash].js",
        entryFileNames: "assets/[name]-[hash].js",
      },
    },
  },
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      reportsDirectory: "coverage",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/**/*.spec.ts"],
      // Baseline (vitest 4 / v8): only src/contracts.ts runtime constant is
      // exercised by the smoke test; main/store have no tests yet. Ratchet
      // upward as data-layer tests land (AGENTS.md next steps).
      thresholds: {
        lines: 1,
        functions: 0,
        branches: 0,
        statements: 1,
      },
    },
  },
});
