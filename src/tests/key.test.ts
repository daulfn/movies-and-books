// @vitest-environment node
import { PassThrough } from "node:stream";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// Nothing here touches the real Keychain, the real key or the real TMDB: the
// macOS tool for the Keychain is a pretend one.

const keychain = vi.hoisted(() => ({
  entries: new Map<string, string>(),
  isLocked: false,
  /** Everything other programs could see while the tool runs. */
  argumentsSeen: [] as string[],
}));

vi.mock("node:child_process", () => {
  function execFile(_tool: string, args: string[], done: () => void) {
    keychain.argumentsSeen.push(...args);
    const stdin = new PassThrough();
    let typed = "";
    stdin.on("data", (text) => (typed += String(text)));
    stdin.on("end", () => {
      const [, account, entry, key] = /^add-generic-password -U -a "(.+)" -s "(.+)" -w (\S+)\n$/.exec(typed) ?? [];
      if (key && !keychain.isLocked) keychain.entries.set(`${account} in ${entry}`, key);
      done();
    });
    return { stdin };
  }
  const read = async (_tool: string, args: string[]) => {
    keychain.argumentsSeen.push(...args);
    const [, , account, , entry] = args;
    const key = keychain.entries.get(`${account} in ${entry}`);
    if (!key) throw new Error("The specified item could not be found in the keychain.");
    return { stdout: `${key}\n` };
  };
  return { execFile: Object.assign(execFile, { [promisify.custom]: read }) };
});

const KEY = "pretend.tmdb.key";
const ENTRY = "Movies and Books Ideas, only for tests";
const { checkTmdbKey, keychainEntry, readTmdbKey, saveTmdbKey } = await import("../server/tmdb-key.ts");

/** What the pretend TMDB answers: a status, or nothing at all. */
let tmdbAnswers: number | null;
let asked: { url: string; authorization: string | null }[];
let terminal: PassThrough & { isTTY: boolean; setRawMode: ReturnType<typeof vi.fn> };
let shown: string;

beforeEach(() => {
  keychain.entries.clear();
  keychain.isLocked = false;
  keychain.argumentsSeen = [];
  tmdbAnswers = 200;
  asked = [];
  shown = "";
  vi.stubEnv("MOVIES_AND_BOOKS_KEYCHAIN_ENTRY", ENTRY);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    asked.push({ url, authorization: new Headers(init.headers).get("authorization") });
    if (tmdbAnswers === null) throw new TypeError("fetch failed");
    return new Response("{}", { status: tmdbAnswers });
  });
  terminal = Object.assign(new PassThrough(), { isTTY: true, setRawMode: vi.fn() });
  vi.spyOn(process, "stdin", "get").mockReturnValue(terminal as unknown as typeof process.stdin);
  vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
  const show = (text: unknown) => {
    shown += `${String(text)}\n`;
    return true;
  };
  vi.spyOn(process.stdout, "write").mockImplementation(show);
  vi.spyOn(console, "log").mockImplementation(show);
  vi.spyOn(console, "error").mockImplementation(show);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
});

/** Runs `npm run save-tmdb-key`, and types or pastes this when it asks for the key. */
async function saveCommand(...typed: string[]) {
  vi.resetModules();
  const finished = import("../server/tmdb-key-command.ts");
  await vi.waitFor(() => expect(shown + String(process.exitCode)).toMatch(/Nothing will show|1/));
  for (const text of typed) terminal.write(text);
  await finished;
  return { failed: process.exitCode === 1 };
}

const saved = () => keychain.entries.get(`TMDB key in ${ENTRY}`);

// Covers CON-5
test("the key is kept in the macOS Keychain, and other programs can't see it on its way there", async () => {
  expect(await readTmdbKey()).toBeNull();
  expect(await saveTmdbKey(KEY)).toBe(true);
  expect(saved()).toBe(KEY);
  expect(await readTmdbKey()).toBe(KEY);
  expect(await saveTmdbKey("another.tmdb.key")).toBe(true);
  expect(await readTmdbKey()).toBe("another.tmdb.key");
  expect(keychain.argumentsSeen.join(" ")).not.toContain("tmdb.key");
});

// Covers CON-5
test("without another name for trying things out, the entry is called Movies and Books Ideas", () => {
  expect(keychainEntry({})).toBe("Movies and Books Ideas");
  expect(keychainEntry()).toBe(ENTRY);
});

// Covers CON-5
test("something that isn't a key never reaches the Keychain", async () => {
  expect(await saveTmdbKey('x" -w y\ndelete-keychain')).toBe(false);
  expect(keychain.argumentsSeen).toEqual([]);
});

// Covers CON-5
test.each([[200, "works"], [401, "refused"], [500, "unreachable"], [null, "unreachable"]] as const)(
  "checking the key when TMDB answers %s",
  async (answer, result) => {
    tmdbAnswers = answer;
    expect(await checkTmdbKey(KEY)).toBe(result);
    expect(asked).toEqual([{ url: "https://api.themoviedb.org/3/authentication", authorization: `Bearer ${KEY}` }]);
  },
);

// Covers CON-5
test("npm run save-tmdb-key saves the key I paste and checks it, without ever showing it", async () => {
  expect(await saveCommand(`${KEY}\r`)).toEqual({ failed: false });
  expect(saved()).toBe(KEY);
  expect(shown).toContain("Paste your TMDB key");
  expect(shown).toContain("Done: TMDB accepts the key.");
  expect(shown).not.toContain(KEY);
  expect(terminal.setRawMode.mock.calls).toEqual([[true], [false]]);
});

// Covers CON-5
test("npm run save-tmdb-key: a typing mistake can be corrected", async () => {
  await saveCommand("pretend.tmdb.kez", "\u007fy", "\n");
  expect(saved()).toBe(KEY);
});

// Covers CON-5
test.each([
  ["nothing", "\r", "Nothing was changed."],
  ["Ctrl+C", `${KEY}\u0003`, "Nothing was changed."],
  ["the short API key", "0123456789\r", "That isn't the long API Read Access Token."],
])("npm run save-tmdb-key with %s changes nothing", async (_what, typed, message) => {
  keychain.entries.set(`TMDB key in ${ENTRY}`, "the.old.key");
  expect(await saveCommand(typed)).toEqual({ failed: true });
  expect(shown).toContain(message);
  expect(saved()).toBe("the.old.key");
  expect(asked).toEqual([]);
});

// Covers CON-5
test.each([
  [401, true, "TMDB doesn't accept this key."],
  [null, false, "TMDB can't be reached now, so the key is saved but not checked."],
] as const)("npm run save-tmdb-key when TMDB answers %s", async (answer, failed, message) => {
  tmdbAnswers = answer;
  expect(await saveCommand(`${KEY}\r`)).toEqual({ failed });
  expect(shown).toContain(message);
  expect(shown).not.toContain(KEY);
});

// Covers CON-5
test("npm run save-tmdb-key says so when macOS couldn't save the key", async () => {
  keychain.isLocked = true;
  expect(await saveCommand(`${KEY}\r`)).toEqual({ failed: true });
  expect(shown).toContain("macOS couldn't save the key in the Keychain.");
  expect(asked).toEqual([]);
});

// Covers CON-5
test("npm run save-tmdb-key only works in a Terminal window on a Mac", async () => {
  terminal.isTTY = false;
  expect(await saveCommand()).toEqual({ failed: true });
  expect(shown).toContain("Run this in a Terminal window");
  vi.spyOn(process, "platform", "get").mockReturnValue("linux");
  shown = "";
  await saveCommand();
  expect(shown).toContain("This only works on a Mac.");
  expect(keychain.argumentsSeen).toEqual([]);
});
