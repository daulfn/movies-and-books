import { DEFAULT_PORT } from "../shared/port.ts";
import { CantDo, install, start, stop, thisMac, uninstall } from "./install.ts";

// `npm run install-app`, `start-app`, `stop-app` and `uninstall-app`.

const ADDRESS = `http://localhost:${DEFAULT_PORT}`;

const COMMANDS: Record<string, () => Promise<string>> = {
  async install() {
    await install(thisMac);
    return `The app is installed and running, and starts by itself when you log in.\nOpen it, and bookmark it: ${ADDRESS}`;
  },
  async start() {
    await start(thisMac);
    return `The app is running: ${ADDRESS}`;
  },
  async stop() {
    await stop(thisMac);
    return "The app is stopped. Start it again with: npm run start-app";
  },
  async uninstall() {
    await uninstall(thisMac);
    return "The app no longer starts when you log in. Your list and its backups are still there.";
  },
};

const command = COMMANDS[process.argv[2] ?? ""];
try {
  if (process.platform !== "darwin") throw new CantDo("This only works on a Mac.");
  if (!command) throw new CantDo("Unknown command.");
  console.log(`\n${await command()}`);
} catch (error) {
  console.error(error instanceof CantDo ? `\n${error.message}` : error);
  process.exitCode = 1;
}
