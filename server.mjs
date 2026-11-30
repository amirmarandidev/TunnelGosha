#!/usr/bin/env node
import { fileURLToPath, pathToFileURL } from "node:url";
import { runCli } from "./src/server.mjs";

export * from "./src/server.mjs";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runCli(fileURLToPath(new URL(".env", import.meta.url)));
}
