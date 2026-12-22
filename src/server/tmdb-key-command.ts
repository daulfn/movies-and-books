import { checkTmdbKey, looksLikeTmdbKey, saveTmdbKey } from "./tmdb-key.ts";

// Puts my TMDB key in the macOS Keychain: `npm run save-tmdb-key`.

const CTRL_C = "\u0003";
const CTRL_D = "\u0004";
const BACKSPACES = ["\u007f", "\b"];

if (process.platform !== "darwin") fail("This only works on a Mac.");
else if (!process.stdin.isTTY) fail("Run this in a Terminal window, so it can ask for the key.");
else await askAndSave();

async function askAndSave() {
  const key = await askHidden("\nPaste your TMDB key (the long API Read Access Token), then press Enter.\nNothing will show: ");
  if (!key) return fail("Nothing was changed.");
  if (!looksLikeTmdbKey(key)) {
    return fail("That isn't the long API Read Access Token. Copy the whole token from TMDB and try again. Nothing was changed.");
  }
  if (!(await saveTmdbKey(key))) return fail("macOS couldn't save the key in the Keychain.");
  console.log(`\nSaved in the macOS Keychain, all ${key.length} characters. Checking it with TMDB...`);
  const answer = await checkTmdbKey(key);
  if (answer === "works") console.log("\nDone: TMDB accepts the key.");
  if (answer === "refused") fail("TMDB doesn't accept this key. Copy it again from TMDB and run this again.");
  if (answer === "unreachable") console.log("\nTMDB can't be reached now, so the key is saved but not checked.");
}

/** Reads one line without showing it. */
function askHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  // Before asking, so that even a very quick paste never shows.
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdout.write(question);
  return new Promise((done) => {
    let typed = "";
    const finish = (answer: string) => {
      stdin.off("data", read);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      done(answer.trim());
    };
    const read = (text: string) => {
      for (const character of text) {
        if (character === "\r" || character === "\n") return finish(typed);
        if (character === CTRL_C || character === CTRL_D) return finish("");
        typed = BACKSPACES.includes(character) ? typed.slice(0, -1) : typed + character;
      }
    };
    stdin.on("data", read);
  });
}

function fail(message: string) {
  console.error(`\n${message}`);
  process.exitCode = 1;
}
