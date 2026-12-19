import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Builds the browser screen into dist/, where the background program finds it.
export default defineConfig({ plugins: [react()] });
