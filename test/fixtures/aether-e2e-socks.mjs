import net from "node:net";
import { listenLocal } from "../helpers/loopback.mjs";

export async function startMockAetherSocks(workerPort, destinationPort) {
  const requests = [];
  const server = net.createServer((client) => {
    let pending = Buffer.alloc(0);
    let greeted = false;
    function parse(chunk) {
      pending = Buffer.concat([pending, chunk]);
      if (!greeted) {
        if (pending.length < 2 || pending.length < 2 + pending[1]) return;
        const end = 2 + pending[1];
        if (pending[0] !== 5 || !pending.subarray(2, end).includes(0)) {
          return void client.end(Buffer.from([5, 255]));
        }
        client.write(Buffer.from([5, 0]));
        pending = pending.subarray(end);
        greeted = true;
      }
      if (pending.length < 5) return;
      const [version, command, reserved, atyp, size] = pending;
      if (version !== 5 || command !== 1 || reserved !== 0 || (atyp !== 1 && atyp !== 3)) {
        return void client.destroy();
      }
      const portOffset = atyp === 1 ? 8 : 5 + size;
      if (pending.length < portOffset + 2) return;
      const host = atyp === 1 ? pending.subarray(4, 8).join(".") : pending.toString("ascii", 5, portOffset);
      const port = pending.readUInt16BE(portOffset);
      requests.push({ atyp, host, port });
      client.off("data", parse).pause();
      if (port !== destinationPort) return void client.destroy();

      // Map only the test destination port; never resolve or dial a SOCKS-supplied address.
      const target = net.connect({ host: "127.0.0.1", port: workerPort });
      target.once("error", () => client.destroy());
      target.once("close", () => client.destroy());
      client.once("close", () => target.destroy());
      target.once("connect", () => {
        if (client.destroyed) return;
        client.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]));
        const head = pending.subarray(portOffset + 2);
        if (head.length) target.write(head);
        client.pipe(target).pipe(client);
      });
    }
    client.on("data", parse);
  });
  return { ...await listenLocal(server), requests };
}
