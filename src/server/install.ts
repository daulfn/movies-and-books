import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { defaultDatabaseFile } from "./database.ts";
import { DEFAULT_PORT } from "../shared/port.ts";

const run = promisify(execFile);

const PROJECT_FOLDER = resolve(import.meta.dirname, "../..");
const CONNECTOR_FILE = "connector.mjs";
const LABEL = "com.movies-and-books-ideas";

/** How long to wait for the app to start or stop. macOS itself ends it after 20 seconds, if it's still busy. */
const PATIENCE = 30_000;

export class CantDo extends Error {}

/** The parts of the Mac this touches, so tests can use pretend ones. */
export interface Mac {
  home: string;
  /** Runs macOS's own tool for background programs. */
  launchctl(...args: string[]): Promise<void>;
  isAppRunning(): Promise<boolean>;
}

export const thisMac: Mac = {
  home: homedir(),
  launchctl: async (...args) => void (await run("launchctl", args)),
  isAppRunning: () => isListening(DEFAULT_PORT),
};

export function isListening(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
  });
}

export function installedPlaces(home: string) {
  const data = dirname(defaultDatabaseFile(home));
  const app = join(data, "App");
  return {
    app,
    /** What the Claude desktop app starts, to reach my list. */
    connector: join(app, "connector", CONNECTOR_FILE),
    log: join(data, "log.txt"),
    /** macOS starts everything described in this folder when I log in. */
    loginItem: join(home, "Library", "LaunchAgents", `${LABEL}.plist`),
  };
}

/**
 * Installs the app, or updates it, and starts it (CON-1). What runs is a copy,
 * so unfinished work in the project folder can't touch my list.
 */
export async function install(mac: Mac) {
  const { app, log, loginItem } = installedPlaces(mac.home);
  const next = `${app}.new`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(next, { recursive: true });
  for (const part of ["src/server", "src/shared", "package.json"]) {
    cpSync(join(PROJECT_FOLDER, part), join(next, part), { recursive: true });
  }
  await build(join(next, "dist"));
  await buildConnector(join(next, "connector"));

  // Only now, with the new copy complete, does the old one stop.
  await stop(mac);
  rmSync(app, { recursive: true, force: true });
  renameSync(next, app);
  mkdirSync(dirname(loginItem), { recursive: true });
  writeFileSync(loginItem, loginItemFor(join(app, "src", "server", "main.ts"), log));
  await start(mac);
}

/** Packs the connector for Claude into one file, so it works without node_modules. */
export async function buildConnector(folder: string): Promise<string> {
  await build(folder, "--config", "vite.connector.config.ts");
  return join(folder, CONNECTOR_FILE);
}

async function build(folder: string, ...options: string[]) {
  const vite = join(PROJECT_FOLDER, "node_modules", "vite", "bin", "vite.js");
  const args = [vite, "build", ...options, "--logLevel", "warn", "--outDir", folder, "--emptyOutDir"];
  await run(process.execPath, args, { cwd: PROJECT_FOLDER });
}

export async function uninstall(mac: Mac) {
  const { app, log, loginItem } = installedPlaces(mac.home);
  if (existsSync(loginItem)) await stop(mac);
  rmSync(loginItem, { force: true });
  rmSync(app, { recursive: true, force: true });
  rmSync(log, { force: true });
}

export async function start(mac: Mac) {
  const { loginItem } = installedPlaces(mac.home);
  if (!existsSync(loginItem)) throw new CantDo("The app isn't installed yet. Install it with: npm run install-app");
  if (await mac.isAppRunning()) return;
  await mac.launchctl("bootstrap", userSession(), loginItem);
  if (!(await waitUntil(() => mac.isAppRunning()))) {
    throw new CantDo(`The app didn't start. What went wrong is in:\n  ${installedPlaces(mac.home).log}`);
  }
}

/** Stops the app until I start it, or log in again. */
export async function stop(mac: Mac) {
  // This fails when it isn't running, which is fine.
  const service = `${userSession()}/${LABEL}`;
  await mac.launchctl("bootout", service).catch(() => undefined);
  // The app stops answering before it has ended, and macOS can't start it again until then.
  const hasEnded = () => mac.launchctl("print", service).then(() => false, () => true);
  if (!(await waitUntil(hasEnded))) throw new CantDo("The app is taking too long to stop. Try again in a minute.");
  if (!(await waitUntil(async () => !(await mac.isAppRunning())))) {
    throw new CantDo("The app is still running in another window. Press Ctrl+C there, then run this again.");
  }
}

function userSession(): string {
  return `gui/${process.getuid!()}`;
}

async function waitUntil(isTrue: () => Promise<boolean>): Promise<boolean> {
  const end = Date.now() + PATIENCE;
  while (!(await isTrue())) {
    if (Date.now() > end) return false;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return true;
}

/** Starts at login, and again if the app ever crashes, but not after I stop it. */
function loginItemFor(program: string, log: string): string {
  const command = [stableNode(), "--disable-warning=ExperimentalWarning", program];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${command.map((part) => `    <string>${escapeXml(part)}</string>`).join("\n")}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>StandardOutPath</key>
  <string>${escapeXml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(log)}</string>
</dict>
</plist>
`;
}

function escapeXml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/**
 * Node's address that stays the same after Node is updated. Homebrew's real one
 * has the version in it, so the app would stop starting after an update.
 */
function stableNode(): string {
  const candidates = (process.env.PATH ?? "").split(delimiter).map((folder) => join(folder, "node"));
  return candidates.find((file) => existsSync(file) && realpathSync(file) === process.execPath) ?? process.execPath;
}
