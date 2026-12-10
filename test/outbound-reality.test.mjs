import assert from "node:assert/strict";
import test from "node:test";
import { buildRealityConfig, buildRealityUrl, parseRealityUrl, realityFields, REALITY_FINGERPRINTS } from "../src/outbound-reality.mjs";

const ID = "99c80931-f3f1-4f84-bffd-6eed6030f53d";
const PUBLIC_KEY = "hSDwCYkwp1R0i33ctD73Wg2_Og0mOBr066SpjqqbTmo";
const LABEL = "private-fixture-label";
const FIXTURE_PORT = 19050;

function uri({ endpoint = "relay.test:443", id = ID, params = {}, suffix = "" } = {}) {
  const query = Object.entries({ security: "reality", fp: "chrome", pbk: PUBLIC_KEY, ...params })
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
  return `vless://${id}@${endpoint}?${query}${suffix}`;
}

function rejectUri(input, reason) {
  assert.throws(() => parseRealityUrl(input), (err) => {
    assert.match(err.message, /^Invalid VLESS-REALITY URI:/);
    if (reason) assert.match(err.message, reason);
    for (const secret of [ID, PUBLIC_KEY, LABEL, "vless://"]) {
      assert.ok(!err.stack.includes(secret));
    }
    assert.equal(Object.hasOwn(err, "input"), false);
    assert.equal(Object.hasOwn(err, "cause"), false);
    return true;
  });
}

test("parses standard TCP and builds a single raw Xray outbound with no-auth loopback SOCKS", () => {
  const link = uri({ endpoint: "relay.test:8443", id: ID.toUpperCase(),
    params: { type: "tcp", headerType: "none", encryption: "none", flow: "xtls-rprx-vision",
      sni: "Origin.Example.test", sid: "007aEF12", spx: "/catalog/" },
    suffix: `#${LABEL}%20%E2%9C%93` });
  const profile = parseRealityUrl(link);
  assert.deepEqual(profile, { host: "relay.test", port: 8443, id: ID, network: "raw", serverName: "Origin.Example.test",
    fingerprint: "chrome", publicKey: PUBLIC_KEY, shortId: "007aef12", spiderX: "/catalog/", flow: "xtls-rprx-vision" });
  const config = buildRealityConfig(profile, { port: FIXTURE_PORT });
  assert.deepEqual(config, {
    log: { loglevel: "none" },
    inbounds: [{ protocol: "socks", listen: "127.0.0.1", port: FIXTURE_PORT, settings: { auth: "noauth", udp: false } }],
    outbounds: [{
      protocol: "vless",
      settings: { address: "relay.test", port: 8443, id: ID, encryption: "none", flow: "xtls-rprx-vision" },
      streamSettings: { network: "raw", security: "reality", realitySettings: { show: false,
        serverName: "Origin.Example.test", fingerprint: "chrome", password: PUBLIC_KEY, shortId: "007aef12", spiderX: "/catalog/" } }
    }]
  });
  assert.ok(!JSON.stringify(config).includes(LABEL));
  assert.ok(!JSON.stringify(config).includes("vless://"));
});

test("applies share-link defaults, accepts empty optional values, and strips IPv6 URI brackets", () => {
  const profile = parseRealityUrl(uri());
  assert.deepEqual(profile, parseRealityUrl(uri({ params: { type: "tcp", sid: "", flow: "", spx: "" } })));
  assert.equal(profile.serverName, "relay.test");
  assert.equal(profile.shortId, "");
  assert.equal(profile.spiderX, "/");
  assert.equal(profile.network, "raw");
  assert.equal(Object.hasOwn(buildRealityConfig(profile, { port: FIXTURE_PORT }).outbounds[0].settings, "flow"), false);
  for (const [endpoint, host, port] of [["192.0.2.1:1", "192.0.2.1", 1], ["[2001:db8::17]:65535", "2001:db8::17", 65535]]) {
    const parsed = parseRealityUrl(uri({ endpoint, params: { sni: "origin.test" } }));
    assert.equal(parsed.host, host);
    assert.equal(parsed.port, port);
    assert.equal(buildRealityConfig(parsed, { port: FIXTURE_PORT }).outbounds[0].settings.address, host);
  }
});

test("maps XHTTP modes, decoded paths and host, and gRPC names, authority and multi mode", () => {
  for (const mode of [undefined, "auto", "packet-up", "stream-up", "stream-one"]) {
    const profile = parseRealityUrl(uri({ params: { type: "xhttp", fp: "firefox", path: "/api/v1/~proxy/", host: "http.test:8443", mode } }));
    const { streamSettings } = buildRealityConfig(profile, { port: FIXTURE_PORT }).outbounds[0];
    assert.equal(streamSettings.network, "xhttp");
    assert.equal(streamSettings.realitySettings.fingerprint, "firefox");
    assert.deepEqual(streamSettings.xhttpSettings, { path: "/api/v1/~proxy/", host: "http.test:8443", mode: mode ?? "auto" });
    assert.equal(streamSettings.grpcSettings, undefined);
  }
  assert.deepEqual(parseRealityUrl(uri({ params: { type: "xhttp", host: "" } })).transportSettings, { path: "/", mode: "auto" });
  for (const [serviceName, mode, multiMode] of [["relay.v1_Stream-2", undefined, false], ["/api/Tun", "gun", false],
    ["/api/TunMulti", "multi", true]]) {
    const profile = parseRealityUrl(uri({ params: { type: "grpc", fp: "safari", serviceName, authority: "grpc.test", mode } }));
    const { streamSettings } = buildRealityConfig(profile, { port: FIXTURE_PORT }).outbounds[0];
    assert.equal(streamSettings.network, "grpc");
    assert.equal(streamSettings.realitySettings.fingerprint, "safari");
    assert.deepEqual(streamSettings.grpcSettings, { serviceName, authority: "grpc.test", multiMode });
    assert.equal(streamSettings.xhttpSettings, undefined);
  }
  const ipv6Grpc = parseRealityUrl(uri({ endpoint: "[2001:db8::17]:9443",
    params: { type: "grpc", serviceName: "relay", sni: "origin.test", authority: "" } }));
  assert.deepEqual(ipv6Grpc.transportSettings, { serviceName: "relay", multiMode: false, authority: "[2001:db8::17]:9443" });
});

test("structured Reality profiles canonicalize deterministically and round-trip every transport and fingerprint", () => {
  const base = { ...realityFields(), host: "[2001:0db8::17]", port: "8443", id: ID.toUpperCase(), serverName: "sni.test",
    publicKey: PUBLIC_KEY, shortId: "AB77", spiderX: "/private/test" };
  for (const fingerprint of REALITY_FINGERPRINTS) {
    for (const fields of [{ network: "tcp", flow: "xtls-rprx-vision" },
      { network: "xhttp", xhttpHost: "http.test", xhttpPath: "/relay/path", xhttpMode: "stream-one" },
      { network: "grpc", grpcServiceName: "relay.Service", grpcAuthority: "grpc.test:443", grpcMode: "multi" }]) {
      const link = buildRealityUrl({ ...base, ...fields, fingerprint });
      assert.match(link, /^vless:\/\/[a-f0-9-]+@\[2001:db8::17\]:8443\?type=/);
      const parsed = parseRealityUrl(link);
      assert.equal(parsed.fingerprint, fingerprint);
      assert.equal(parsed.shortId, "ab77");
      assert.equal(buildRealityUrl(realityFields(parsed)), link);
    }
  }
  for (const fields of [{ host: "target.test@wrong.test" }, { host: "[192.0.2.1]" }, { port: "1e3" }, { port: 65536 },
    { publicKey: `${PUBLIC_KEY}&fp=safari` }, { network: "grpc", flow: "xtls-rprx-vision" },
    { network: "xhttp", xhttpHost: "target.test\r\nsecret" }]) {
    assert.throws(() => buildRealityUrl({ ...base, ...fields }), /^Error: Invalid VLESS-REALITY URI:/);
  }
});

test("a Clean IP changes only the VLESS address, not SNI or transport settings", () => {
  const user = "local-user";
  const password = "private-local_password";
  for (const params of [{}, { type: "xhttp", host: "http.test" }, { type: "grpc", serviceName: "relay" },
    { type: "grpc", serviceName: "relay", authority: "grpc.test" }]) {
    const reality = parseRealityUrl(uri({ params }));
    const options = { port: FIXTURE_PORT, user, password };
    const original = buildRealityConfig(reality, options);
    assert.deepEqual(original.inbounds, [{ protocol: "socks", listen: "127.0.0.1", port: FIXTURE_PORT,
      settings: { auth: "password", udp: false, accounts: [{ user, pass: password }] } }]);
    assert.equal(original.outbounds[0].streamSettings.realitySettings.serverName, "relay.test");
    if (params.type === "grpc") {
      assert.equal(original.outbounds[0].streamSettings.grpcSettings.authority, params.authority ?? "relay.test:443");
    }
    for (const address of ["192.0.2.2", "2001:db8::18"]) {
      const pinned = buildRealityConfig(reality, { ...options, address });
      assert.deepEqual(pinned, { ...original, outbounds: [{ ...original.outbounds[0],
        settings: { ...original.outbounds[0].settings, address } }] });
    }
    assert.equal(reality.host, "relay.test");
  }
});

test("rejects malformed or ambiguous link structure and authority without exposing inputs", () => {
  for (const endpoint of ["relay.test", "relay.test:", "relay.test:0", "relay.test:65536", "relay.test:+443", "relay.test:0443",
    "relay.test:443/", "relay.test:443/path", "relay.test.:443", "wrong..test:443", "-relay.test:443", "relay-.test:443",
    "bad_host.test:443", "relay%2etest:443", `${"x".repeat(64)}.test:443`, "127.1:443", "0x7f000001:443", "192.000.2.1:443",
    "2001:db8::1:443", "[fe80::1%25eth0]:443", "[192.0.2.1]:443", "[relay.test]:443"]) {
    rejectUri(uri({ endpoint, params: { sni: "origin.test" } }));
  }
  for (const input of [null, {}, "", ` ${uri()}`, `${uri()}\n`, uri().replace("vless", "https"),
    uri({ id: `${ID}:extra` }), uri({ id: `extra@${ID}` }), uri({ id: ID.replaceAll("-", "") }), uri({ id: "not-a-uuid" }),
    uri({ suffix: "&" }), uri({ suffix: "&fp" }), uri({ suffix: "&=x" }), uri({ suffix: "#a#b" }),
    uri({ suffix: "#bad%" }), uri({ suffix: "#bad%0d" }), uri({ suffix: "#<bad>" }),
    uri({ suffix: "#too-long" + "x".repeat(4096) })]) {
    rejectUri(input);
  }
});

test("rejects invalid REALITY credentials, ambiguous or unsupported parameters and unsafe values", () => {
  const alternateKey = PUBLIC_KEY.slice(0, -1) + "p";
  assert.deepEqual(Buffer.from(alternateKey, "base64url"), Buffer.from(PUBLIC_KEY, "base64url"));
  for (const params of [{ security: undefined }, { security: "tls" }, { encryption: "" }, { encryption: "aes-128-gcm" },
    { type: "raw" }, { type: "ws" }, { type: "TCP" }, { fp: undefined }, { fp: "unsafe" }, { fp: "chrome\n" },
    { pbk: undefined }, { pbk: "" }, { pbk: PUBLIC_KEY.slice(1) }, { pbk: PUBLIC_KEY + "=" }, { pbk: PUBLIC_KEY.replace("_", "/") },
    { pbk: alternateKey }, { sid: "0" }, { sid: "0123456789abcdef00" }, { sid: "zz" }, { sid: "0f\u0000" },
    { sni: "" }, { sni: "*.origin.test" }, { sni: "192.0.2.1" }, { sni: "origin.test:443" }, { sni: "https://origin.test" },
    { sni: "origin.test\t" }, { spx: "//other.test" }, { spx: "https://origin.test" }, { spx: "/one/../two" },
    { spx: "/path?p=100" }, { spx: "/%2fdouble-encoded" }, { flow: "xtls-rprx-vision-udp443" }, { headerType: "http" },
    { path: "/misplaced" }, { alpn: "h2" }, { allowInsecure: "true" }]) {
    rejectUri(uri({ params }));
  }
  rejectUri(uri({ endpoint: "192.0.2.1:443" }), /SNI/);
  for (const suffix of ["&fp=chrome", "&sni=origin.test&sni=backup.test", "&f%70=chrome", "&FP=chrome", `&${LABEL}=secret`,
    "&__proto__=anything", "&sni=%GG", "&sni=%FF", "&sni=origin.test%0A", "&sni=origin.test+", "&sni=origin\\.test"]) {
    rejectUri(uri({ suffix }));
  }
});

test("enforces XHTTP and gRPC allowlists and strict routing fields", () => {
  for (const params of [{ path: "" }, { path: "relative" }, { path: "//host.test/path" }, { path: "/bad\r\nheader" },
    { path: "/a/./b" }, { path: "/path?query=value" }, { path: "/path#label" }, { path: "/a\\b" }, { path: "/a b" },
    { path: "/" + "x".repeat(1024) }, { mode: "multi" }, { mode: "" }, { host: "a.test,b.test" }, { host: "a.test:0" },
    { host: "bad.test@other.test" }, { flow: "xtls-rprx-vision" }, { extra: "{}" }, { serviceName: "relay" }]) {
    rejectUri(uri({ params: { type: "xhttp", ...params } }));
  }
  for (const params of [{ serviceName: undefined }, { serviceName: "" }, { serviceName: "../relay" }, { serviceName: "/relay" },
    { serviceName: "/api/Service|other" }, { serviceName: "/api/Service/" }, { serviceName: "r?name" }, { serviceName: "a..b" },
    { serviceName: "a".repeat(129) }, { mode: "guna" }, { mode: "stream-one" }, { authority: "https://grpc.test" },
    { authority: "grpc.test:65536" }, { flow: "xtls-rprx-vision" }, { path: "/wrong" }, { host: "grpc.test" }]) {
    rejectUri(uri({ params: { type: "grpc", serviceName: "relay", ...params } }));
  }
});

test("rejects invalid config-only overrides, incomplete auth and unvalidated profiles", () => {
  const reality = parseRealityUrl(uri());
  const valid = { port: FIXTURE_PORT };
  for (const port of [undefined, null, "19050", 0, 1.5, 65536, Infinity]) {
    assert.throws(() => buildRealityConfig(reality, { port }), /Invalid VLESS-REALITY SOCKS port/);
  }
  for (const address of [null, "", "https://relay.test", "relay.test:443", "localhost\n", "192.0.2.1 ", "127.1",
    "[2001:db8::18]", "fe80::1%eth0", `${LABEL}@relay.test`]) {
    assert.throws(() => buildRealityConfig(reality, { ...valid, address }), /Invalid VLESS-REALITY dial address/);
  }
  for (const options of [{ user: LABEL }, { password: LABEL }, { user: "", password: "" }, { user: "auth", password: null },
    { user: "not a token", password: LABEL }, { user: "auth", password: `${LABEL}%` }, { user: "auth", password: "a".repeat(256) }]) {
    assert.throws(() => buildRealityConfig(reality, { ...valid, ...options }), (err) => {
      assert.match(err.message, /requires a valid user and password/);
      assert.ok(!err.stack.includes(LABEL));
      return true;
    });
  }
  assert.throws(() => buildRealityConfig(reality), /SOCKS port/);
  assert.throws(() => buildRealityConfig(reality, { ...valid, listen: "0.0.0.0" }), /Invalid VLESS-REALITY config options/);
  assert.throws(() => buildRealityConfig({ ...reality, serverName: LABEL }, valid), /already parsed VLESS-REALITY profile/);
});
