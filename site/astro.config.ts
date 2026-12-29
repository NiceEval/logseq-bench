import { defineConfig } from "astro/config";

export default defineConfig({
  base: process.env.LOGSEQ_BENCH_RELEASE === "1" ? "/logseq-bench/" : "/",
  server: { host: "127.0.0.1", port: 4173 },
  devToolbar: { enabled: false },
  vite: {
    server: {
      strictPort: true,
      fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.niceeval*/**"] },
    },
  },
});
