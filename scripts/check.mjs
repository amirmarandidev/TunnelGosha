import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

function* modulesIn(dir) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) yield* modulesIn(file);
    if (entry.isFile() && entry.name.endsWith(".mjs")) yield file;
  }
}

const files = ["server.mjs", ...["src", "examples", "scripts", "test"].flatMap((dir) => [...modulesIn(dir)])];
for (const file of files) {
  const { error, status } = spawnSync(process.execPath, ["--check", file], { cwd: root, stdio: "inherit" });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}
console.log(`Checked ${files.length} modules.`);
