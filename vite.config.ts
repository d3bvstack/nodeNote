import { defineConfig } from "vite";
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
});
