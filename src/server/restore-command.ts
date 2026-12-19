import { connect } from "node:net";
import { createInterface } from "node:readline/promises";
import { listBackups } from "./backups.ts";
import { restore } from "./restore.ts";
import { readSettings } from "./settings.ts";

// Puts a backup back: `npm run restore`.

const { databaseFile, backupPlaces, port } = readSettings();

if (await isRunning(port)) {
  fail("The app is running. Stop it first with: npm run stop-app\nThen run this again.");
} else {
  const backups = listBackups(backupPlaces);
  if (backups.length === 0) fail("There are no backups yet.");
  else await choose(backups);
}

async function choose(backups: ReturnType<typeof listBackups>) {
  console.log("\nYour backups, newest first:\n");
  backups.forEach(({ day, place }, index) => {
    const date = new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { dateStyle: "full" });
    console.log(`${String(index + 1).padStart(4)}. ${date} (${place})`);
  });
  console.log("\nYour list will be as it was in that backup. Anything changed since is replaced.");

  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  // Closing the window or pressing Ctrl+D counts as choosing nothing.
  const closed = new Promise<string>((done) => terminal.once("close", () => done("")));
  const typed = (await Promise.race([
    terminal.question("\nWhich one? Type its number, or just press Enter to change nothing: "), closed,
  ])).trim();
  terminal.close();

  const chosen = /^\d+$/.test(typed) ? backups[Number(typed) - 1] : undefined;
  if (!chosen) return fail(typed ? `There's no number ${typed}. Nothing was changed.` : "Nothing was changed.");
  try {
    const replaced = restore(chosen.file, databaseFile);
    console.log("\nDone: the backup is in place.");
    if (replaced) console.log(`The list it replaced is kept in:\n  ${replaced}`);
    console.log("\nNow start the app with: npm run start-app\nThen open it and check your list.");
  } catch (error) {
    console.error(error);
    fail("That backup couldn't be used. Your list is as it was.");
  }
}

function fail(message: string) {
  console.error(`\n${message}`);
  process.exitCode = 1;
}

function isRunning(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
  });
}
