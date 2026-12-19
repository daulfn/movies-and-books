import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findMatches } from "../server/second-try.ts";
import { Tmdb, Unreachable } from "../server/tmdb.ts";

// npm run check-misspelled-titles: how well the app guesses, with the real
// TMDB. Needs the internet and the key, so it isn't one of the automated tests.

const lines = readFileSync(join(import.meta.dirname, "misspelled-titles.txt"), "utf8")
  .split("\n")
  .filter((line) => line.includes("=") && !line.startsWith("#"))
  .map((line) => line.split("=").map((part) => part.trim()) as [string, string]);

const tmdb = new Tmdb();
let right = 0;
try {
  for (const [typed, meant] of lines) {
    let searches = 0;
    const { matches, isGuess } = await findMatches(typed, (title) => {
      searches++;
      return tmdb.search(title);
    });
    const index = matches.findIndex(({ title, originalTitle }) => title === meant || originalTitle === meant);
    const isRight = meant ? index >= 0 : matches.length === 0;
    if (isRight) right++;
    const offered = matches.slice(0, 2).map(({ title }) => title).join("; ") || "nothing";
    const found = index >= 0 ? `number ${index + 1} of ${matches.length}` : `offers ${offered}`;
    console.log(`${isRight ? "right" : "WRONG"}  ${typed}: ${found}${isGuess ? ", guessed" : ""} (${searches} searches)`);
  }
  console.log(`\n${right} of ${lines.length} right`);
} catch (error) {
  if (!(error instanceof Unreachable)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
