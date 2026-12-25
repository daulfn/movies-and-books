import { defineConfig } from "vite";

/**
 * Packs the connector for Claude into one file, dist-connector/connector.mjs,
 * so it works without node_modules in the installed app.
 */
export default defineConfig({
  ssr: { noExternal: true },
  build: {
    ssr: "src/connector/main.ts",
    outDir: "dist-connector",
    target: "node24",
    rolldownOptions: { output: { entryFileNames: "connector.mjs", codeSplitting: false } },
  },
});
