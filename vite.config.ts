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
      // "json" emits coverage-final.json (Istanbul), which Fallow auto-detects
      // at coverage/coverage-final.json for measured CRAP scores; lcov is kept
      // for other tooling. The fallow:health / fallow:audit scripts regenerate
      // coverage first so CRAP is never computed from a stale file.
      reporter: ["text", "lcov", "json"],
      reportsDirectory: "coverage",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/**/*.spec.ts"],
      // Tiered gates: a high global floor plus strict per-glob gates on
      // critical paths, where a coverage miss usually means an untested
      // failure mode (import rejection, migration salvage, open retry).
      // src/main.ts bootstrap is covered by DOM tests (src/main.test.ts).
      // Only ratchet thresholds upward as coverage improves; never lower
      // them or exclude files to make a check pass. Add further globs
      // (domain operations, UI modules) as those layers land, and keep
      // src/main.ts thin so new logic lands in testable modules.
      thresholds: {
        lines: 95,
        functions: 95,
        branches: 95,
        statements: 95,
        "src/store.ts": {
          lines: 95,
          functions: 95,
          branches: 95,
          statements: 95,
        },
      },
    },
  },
});
