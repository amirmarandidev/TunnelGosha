import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readInstallerModules, readPackageVersion } from "../src/update-install.mjs";
import { buildSealedRuntime } from "../src/build-seal.mjs";
import { VERSION } from "../src/server.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => readFileSync(join(root, file));
assert.equal(readPackageVersion(read("package.json"), "VERSION").text, VERSION);
const modules = readdirSync(join(root, "src"), { withFileTypes: true })
  .filter((entry) => entry.isFile() && /(?:\.mjs|\.woff2|\.OFL\.txt)$/.test(entry.name)).map(({ name }) => name);
assert.deepEqual(readInstallerModules(read("install.sh")).sort(), modules.sort(), "RELAY_MODULES must match the application modules and assets");
buildSealedRuntime("check-only", "check-only");
for (const file of ["install.sh", "tunnelgosha-cli.sh"]) assert.equal(read(file).includes(13), false, `${file} must use LF endings`);

function* modulesIn(dir) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) yield* modulesIn(file);
    if (entry.isFile() && entry.name.endsWith(".mjs")) yield file;
  }
}

const files = ["server.mjs", ...["src", "examples", "scripts", "test"].flatMap((dir) => [...modulesIn(dir)])];
const localTests = JSON.parse(read("package.json")).scripts["test:local"].split(/\s+/);
for (const file of files.map((name) => name.replaceAll("\\", "/")).filter((name) => /^test\/[^/]+\.test\.mjs$/.test(name))) {
  assert.ok(localTests.includes(file), `${file} must run under npm run test:local`);
}
for (const file of files) {
  const { error, status } = spawnSync(process.execPath, ["--check", file], { cwd: root, stdio: "inherit" });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}
console.log(`Checked ${files.length} modules, release inventory, version, and build seal.`);
