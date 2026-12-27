import basicSsl from "@vitejs/plugin-basic-ssl";
import { defineConfig } from "vite";

const OLDEST_BROWSERS = ["chrome109", "edge109", "firefox115", "safari16.4"];

export default defineConfig({
  root: "src",
  base: "./",
  publicDir: false,
  define: { global: "globalThis" },
  plugins: [basicSsl()],
  server: { host: "127.0.0.1", port: 8080, strictPort: true },
  build: {
    outDir: "../build",
    emptyOutDir: true,
    sourcemap: true,
    target: OLDEST_BROWSERS,
  },
});
