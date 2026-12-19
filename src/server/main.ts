import { startApp } from "./app.ts";
import { defaultDatabaseFile } from "./database.ts";

// Starts the app: `npm start`. MOVIES_AND_BOOKS_DATABASE and
// MOVIES_AND_BOOKS_PORT are for trying things out without touching my list.
const databaseFile = process.env.MOVIES_AND_BOOKS_DATABASE ?? defaultDatabaseFile();
const port = Number(process.env.MOVIES_AND_BOOKS_PORT ?? 5377);

try {
  const app = await startApp({ databaseFile, port });
  console.log(`
Movies and Books Ideas is running.

  Open:         http://localhost:${port}
  My list is in: ${databaseFile}

Press Ctrl+C to stop.
`);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void app.stop().then(() => process.exit(0)));
  }
} catch (error) {
  const inUse = error instanceof Error && "code" in error && error.code === "EADDRINUSE";
  console.error(inUse ? `The app is already running: open http://localhost:${port}` : error);
  process.exitCode = 1;
}
