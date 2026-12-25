import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { readPort } from "../shared/port.ts";
import { createConnector } from "./connector.ts";

// The Claude desktop app starts this, and ends it when it closes.
const appUrl = `http://127.0.0.1:${readPort(process.env)}`;
serveStdio(() => createConnector(appUrl));
