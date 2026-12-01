import fs from "node:fs";
import net from "node:net";
import { fileURLToPath } from "node:url";

const loopback = "127.0.0.1";
const success = Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]);

export function aetherFixture({ targetPort, requests = [], stall = false } = {}) {
  return net.createServer((client) => {
    client.on("error", () => client.destroy());
    if (stall) return;
    let pending = Buffer.alloc(0);
    let greeted = false;
    const consume = (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      if (!greeted) {
        if (pending.length < 2 || pending.length < 2 + pending[1]) return;
        const end = 2 + pending[1];
        if (pending[0] !== 5 || !pending.subarray(2, end).includes(0)) return void client.end(Buffer.from([5, 255]));
        client.write(Buffer.from([5, 0]));
        greeted = true;
        pending = pending.subarray(end);
      }
      if (pending.length < 5) return;
      const type = pending[3];
      const offset = type === 1 ? 8 : type === 3 ? 5 + pending[4] : 0;
      if (pending[0] !== 5 || pending[1] !== 1 || pending[2] !== 0 || !offset) return void client.destroy();
      if (pending.length < offset + 2) return;
      const host = type === 1 ? pending.subarray(4, 8).join(".") : pending.toString("ascii", 5, offset);
      requests.push({ type, host, port: pending.readUInt16BE(offset) });
      const head = pending.subarray(offset + 2);
      client.off("data", consume);
      if (!targetPort) {
        client.write(success);
        if (head.length) client.write(head);
        client.pipe(client);
        return;
      }
      client.pause();
      const target = net.connect({ host: loopback, port: targetPort });
      target.once("error", () => client.destroy()).once("close", () => client.destroy());
      client.once("close", () => target.destroy());
      target.once("connect", () => {
        if (client.destroyed) return;
        client.write(success);
        if (head.length) target.write(head);
        client.pipe(target).pipe(client);
      });
    };
    client.on("data", consume);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , mode, ...args] = process.argv;
  if (process.platform === "linux" && !/^NoNewPrivs:[ \t]+1$/m.test(fs.readFileSync("/proc/thread-self/status", "utf8"))) {
    throw new Error("Fixture process gained privileges");
  }
  const bind = /^127\.0\.0\.1:([1-9][0-9]{3,4})$/.exec(args[args.indexOf("--bind") + 1]);
  if (!bind || !args.includes("--config")) throw new Error("Invalid fixture invocation");
  fs.writeFileSync(args[args.indexOf("--config") + 1], "fixture identity\n", { mode: 0o600, flag: "wx" });
  if (mode === "exit") {
    process.stderr.write("PRIVATE FIXTURE OUTPUT\n");
    process.exitCode = 3;
  } else {
    aetherFixture({ stall: mode === "stall" }).listen(Number(bind[1]), loopback);
  }
}
