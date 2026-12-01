import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const BUILD_SEAL = "zJW4Kbx1ixKsVkg17jKxxjgAUEspRPJLFIIsmO7oyjiXCQ1gf7nwtTh0ZYoSDKcwyEsS456dh2XtNDi4oj2NQqCzbllidDxvVqQey6Moo863bP52HKJSlSlSiDEikJF1QMCyRQaLDip_Dt6HfsR2qd_WimlOjHR_pWya1Rl-KIX1tPHuTVJsHGLyDZKqUBNc3-aNCB683UgX5I2-6KusizOxiPpHP2-qtfWL_dfJHTOy-jfRoa7IguSM7fCbKlFW";
const BUILD_SEAL_DIGEST = "55C34s9ut9sCDHINCh31sMxX3fIWjskAlTVqV-q6q40";
const STREAM_DOMAIN = "tunnelgosha-footer-stream-v1\0";
const INTEGRITY_DOMAIN = "tunnelgosha-footer-integrity-v1\0";
const MAX_SEAL_BYTES = 4096;

function xorStream(bytes) {
  const out = Buffer.alloc(bytes.length);
  const counter = Buffer.alloc(4);
  for (let offset = 0, block = 0; offset < bytes.length; offset += 32, block++) {
    counter.writeUInt32BE(block);
    const stream = createHash("sha256").update(STREAM_DOMAIN).update(counter).digest();
    for (let i = 0; i < 32 && offset + i < bytes.length; i++) out[offset + i] = bytes[offset + i] ^ stream[i];
  }
  return out;
}

function digestOf(bytes) {
  return createHash("sha256").update(INTEGRITY_DOMAIN).update(bytes).digest();
}

function footerPayload(value) {
  const text = (s, max) => typeof s === "string" && s.length > 0 && s.length <= max && s === s.trim() && !/[\x00-\x1f\x7f]/.test(s);
  if (!value || !text(value.credit, 80) || !Array.isArray(value.wallets) || value.wallets.length > 12) throw new Error("Invalid footer payload.");
  const labels = new Set();
  const wallets = value.wallets.map((wallet) => {
    if (!wallet || !text(wallet.label, 40) || labels.has(wallet.label) ||
        typeof wallet.address !== "string" || !/^[A-Za-z0-9]{12,128}$/.test(wallet.address)) throw new Error("Invalid wallet entry.");
    labels.add(wallet.label);
    return Object.freeze({ label: wallet.label, address: wallet.address });
  });
  return Object.freeze({ credit: value.credit, wallets: Object.freeze(wallets) });
}

export function encodeFooterSeal(payload) {
  const bytes = Buffer.from(JSON.stringify(footerPayload(payload)));
  if (bytes.length > MAX_SEAL_BYTES) throw new Error("Footer payload is too large.");
  return { encoded: xorStream(bytes).toString("base64url"), digest: digestOf(bytes).toString("base64url") };
}

export function unseal() {
  return { bytes: xorStream(Buffer.from(BUILD_SEAL, "base64url")) };
}

export function buildSealedRuntime(panelKey, relayKey, seal = unseal()) {
  const failure = () => Object.assign(new Error("Build seal integrity check failed."), { code: "ERR_TG_BUILD_SEAL" });
  if (!Buffer.isBuffer(seal?.bytes) || !seal.bytes.length || seal.bytes.length > MAX_SEAL_BYTES) throw failure();
  const digest = digestOf(seal.bytes);
  const expected = Buffer.from(BUILD_SEAL_DIGEST, "base64url");
  if (expected.length !== digest.length || !timingSafeEqual(digest, expected)) throw failure();

  let footer;
  try {
    footer = footerPayload(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(seal.bytes)));
  } catch {
    throw failure();
  }
  // The rendered payload and private signing keys must come from the same verified bytes.
  const key = createHmac("sha256", `${panelKey}\0${relayKey}`).update("tunnelgosha-panel-key-v2\0").update(digest).update(seal.bytes).digest();
  return Object.freeze({
    footer,
    sign(domain, payload) {
      return createHmac("sha256", key).update(domain).update("\0").update(payload).digest("base64url");
    }
  });
}
