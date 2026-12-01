import { readFileSync } from "node:fs";
import { encodeFooterSeal } from "../src/build-seal.mjs";

try {
  const { encoded, digest } = encodeFooterSeal(JSON.parse(readFileSync(0, "utf8")));
  console.log(`const BUILD_SEAL = "${encoded}";\nconst BUILD_SEAL_DIGEST = "${digest}";`);
} catch {
  console.error("Supply a JSON object on stdin with a credit string and a wallets array of { label, address } entries.");
  process.exitCode = 1;
}
