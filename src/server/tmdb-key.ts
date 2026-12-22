import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

const SECURITY = "/usr/bin/security";
const ACCOUNT = "TMDB key";

/** The entry in the macOS Keychain. Another name is for trying things out. */
export function keychainEntry(env: NodeJS.ProcessEnv = process.env): string {
  return env.MOVIES_AND_BOOKS_KEYCHAIN_ENTRY ?? "Movies and Books Ideas";
}

/** TMDB's long "API Read Access Token": three parts with dots between them. */
export function looksLikeTmdbKey(text: string): boolean {
  return /^[\w-]+\.[\w-]+\.[\w-]+$/.test(text);
}

/** Null when there is no key yet. Never put the key in a message or a log. */
export async function readTmdbKey(entry = keychainEntry()): Promise<string | null> {
  try {
    const { stdout } = await run(SECURITY, ["find-generic-password", "-a", ACCOUNT, "-s", entry, "-w"]);
    return stdout.trim() || null;
  } catch {
    // Not passed on: what went wrong could be shown somewhere, and it's about the key.
    return null;
  }
}

/**
 * Saves the key, replacing the one before. It goes to macOS's `security` tool
 * through its input, because other programs can see a command's arguments. The
 * tool's own hidden prompt can't be used: it cuts the key to 128 characters.
 */
export async function saveTmdbKey(key: string, entry = keychainEntry()): Promise<boolean> {
  if (!looksLikeTmdbKey(key)) return false;
  await new Promise<void>((done) => {
    const security = execFile(SECURITY, ["-i"], () => done());
    security.stdin!.on("error", () => undefined);
    security.stdin!.end(`add-generic-password -U -a "${ACCOUNT}" -s "${entry}" -w ${key}\n`);
  });
  return (await readTmdbKey(entry)) === key;
}

export async function checkTmdbKey(key: string): Promise<"works" | "refused" | "unreachable"> {
  try {
    const { status } = await fetch("https://api.themoviedb.org/3/authentication", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (status === 200) return "works";
    return status === 401 ? "refused" : "unreachable";
  } catch {
    return "unreachable";
  }
}
