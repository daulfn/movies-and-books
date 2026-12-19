import { startApp } from "./app.ts";
import { readSettings } from "./settings.ts";
import { Tmdb } from "./tmdb.ts";

// Starts the app and keeps it running.
const settings = readSettings();

try {
  const app = await startApp({ ...settings, tmdb: new Tmdb() });
  console.log(`
Movies and Books Ideas is running.

  Open:         http://localhost:${settings.port}
  My list is in: ${settings.databaseFile}

Press Ctrl+C to stop.
`);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void app.stop().then(() => process.exit(0)));
  }
} catch (error) {
  const inUse = error instanceof Error && "code" in error && error.code === "EADDRINUSE";
  console.error(inUse ? `The app is already running: open http://localhost:${settings.port}` : error);
  process.exitCode = 1;
}
