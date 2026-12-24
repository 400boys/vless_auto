import test from "node:test";
import assert from "node:assert/strict";
import {
  buildVlessLink,
  decodeEarlyDataHeader,
  extractClientIp,
  extractRequestHost,
  normalizeClientIp,
  parseUpgradeRequestUrl,
  parseVlessHeader,
  parseVlessPacket,
  uuidToBuffer,
  verifyAccessToken,
  VLESS_ADDR_DOMAIN,
  VLESS_ADDR_IPV4,
  VLESS_ADDR_IPV6,
  VLESS_CMD_TCP,
} from "./vlessProtocol";

const TEST_UUID = "c8f3b72a-9e4d-4a16-b58f-7d2e6c941a3b";
const TEST_UUID_BYTES = uuidToBuffer(TEST_UUID);
const TEST_TOKEN = "k9M4xR7pQ2vN8wL5";

function buildFrame(opts: {
  version?: number;
  uuidBytes?: Buffer;
  addons?: Buffer;
  command?: number;
  port?: number;
  addrType: number;
  addrBytes: Buffer;
  payload?: Buffer;
}): Buffer {
  const version = Buffer.from([opts.version ?? 0]);
  const uuidBytes = opts.uuidBytes ?? TEST_UUID_BYTES;
  const addons = opts.addons ?? Buffer.alloc(0);
  const addonLen = Buffer.from([addons.length]);
  const command = Buffer.from([opts.command ?? VLESS_CMD_TCP]);
  const port = Buffer.alloc(2);
  port.writeUInt16BE(opts.port ?? 443, 0);
  const addrType = Buffer.from([opts.addrType]);
  const payload = opts.payload ?? Buffer.alloc(0);

  return Buffer.concat([
    version,
    uuidBytes,
    addonLen,
    addons,
    command,
    port,
    addrType,
    opts.addrBytes,
    payload,
  ]);
}

test("parseVlessHeader parses IPv4 target and initial payload", () => {
  const payload = Buffer.from("GET / HTTP/1.1\r\n\r\n");
  const frame = buildFrame({
    port: 80,
    addrType: VLESS_ADDR_IPV4,
    addrBytes: Buffer.from([93, 184, 216, 34]),
    payload,
  });

  const result = parseVlessHeader(frame, TEST_UUID_BYTES);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.header.version, 0);
    assert.equal(result.header.command, VLESS_CMD_TCP);
    assert.equal(result.header.targetHost, "93.184.216.34");
    assert.equal(result.header.targetPort, 80);
    assert.deepEqual(result.header.initialPayload, payload);
  }
});

test("parseVlessHeader parses domain target and skips addon bytes", () => {
  const domain = Buffer.from("example.com", "utf8");
  const addrBytes = Buffer.concat([Buffer.from([domain.length]), domain]);
  const payload = Buffer.from("hello-vless");
  const frame = buildFrame({
    version: 0,
    addons: Buffer.from([0xaa, 0xbb, 0xcc]),
    port: 443,
    addrType: VLESS_ADDR_DOMAIN,
    addrBytes,
    payload,
  });

  const result = parseVlessHeader(frame, TEST_UUID_BYTES);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.header.targetHost, "example.com");
    assert.equal(result.header.targetPort, 443);
    assert.deepEqual(result.header.initialPayload, payload);
  }
});

test("parseVlessHeader parses IPv6 address correctly", () => {
  const ipv6Bytes = Buffer.from("20010db8000000000000ff0000428329", "hex");
  const frame = buildFrame({
    port: 8443,
    addrType: VLESS_ADDR_IPV6,
    addrBytes: ipv6Bytes,
  });

  const result = parseVlessHeader(frame, TEST_UUID_BYTES);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.header.targetHost, "2001:db8:0:0:0:ff00:42:8329");
    assert.equal(result.header.targetPort, 8443);
    assert.equal(result.header.initialPayload.length, 0);
  }
});

test("parseVlessHeader rejects invalid UUID and unsupported commands", () => {
  const wrongUuid = uuidToBuffer("11111111-2222-4333-8444-555555555555");
  const badUuidFrame = buildFrame({
    uuidBytes: wrongUuid,
    addrType: VLESS_ADDR_IPV4,
    addrBytes: Buffer.from([1, 1, 1, 1]),
  });

  const uuidRes = parseVlessHeader(badUuidFrame, TEST_UUID_BYTES);
  assert.equal(uuidRes.ok, false);
  if (!uuidRes.ok) {
    assert.equal(uuidRes.code, "INVALID_UUID");
  }

  const udpFrame = buildFrame({
    command: 2,
    addrType: VLESS_ADDR_IPV4,
    addrBytes: Buffer.from([1, 1, 1, 1]),
  });
  const cmdRes = parseVlessHeader(udpFrame, TEST_UUID_BYTES);
  assert.equal(cmdRes.ok, false);
  if (!cmdRes.ok) {
    assert.equal(cmdRes.code, "UNSUPPORTED_COMMAND");
  }
});

test("buildVlessLink matches the exact required URI specification", () => {
  const link = buildVlessLink({
    uuid: TEST_UUID,
    accessToken: TEST_TOKEN,
    host: "my-app.run.app",
  });

  assert.equal(
    link,
    `vless://${TEST_UUID}@firebaseremoteconfig.googleapis.com:443?type=ws&security=tls&path=%2Fvless%3Ftoken%3D${TEST_TOKEN}&host=my-app.run.app&sni=ws.batch.com&alpn=http%2F1.1&allowInsecure=1&encryption=none#Mon%20Serveur%20VLESS`
  );
});

test("extractRequestHost prefers x-forwarded-host and sanitizes unsafe characters", () => {
  assert.equal(
    extractRequestHost("proxy.example.com, internal.local", "localhost:3000"),
    "proxy.example.com"
  );
  assert.equal(extractRequestHost(undefined, "localhost:3000"), "localhost:3000");
  assert.equal(extractRequestHost("evil.com\r\nX-Injected: 1", "localhost:3000"), "evil.comX-Injected:1");
});

test("verifyAccessToken performs strict constant-time verification", () => {
  assert.equal(verifyAccessToken(TEST_TOKEN, TEST_TOKEN), true);
  assert.equal(verifyAccessToken("wrong-token", TEST_TOKEN), false);
  assert.equal(verifyAccessToken(null, TEST_TOKEN), false);
  assert.equal(verifyAccessToken("", TEST_TOKEN), false);
});

test("parseUpgradeRequestUrl handles standard, percent-encoded, and ed=2048 paths", () => {
  assert.deepEqual(parseUpgradeRequestUrl(`/vless?token=${TEST_TOKEN}`), {
    pathname: "/vless",
    token: TEST_TOKEN,
  });
  assert.deepEqual(parseUpgradeRequestUrl(`/vless%3Ftoken%3D${TEST_TOKEN}`), {
    pathname: "/vless",
    token: TEST_TOKEN,
  });
  assert.deepEqual(parseUpgradeRequestUrl(`//vless/?token=${TEST_TOKEN}&ed=2048`), {
    pathname: "/vless",
    token: TEST_TOKEN,
  });
});

test("decodeEarlyDataHeader decodes base64url VLESS early data from Sec-WebSocket-Protocol", () => {
  const frame = buildFrame({
    port: 443,
    addrType: VLESS_ADDR_IPV4,
    addrBytes: Buffer.from([1, 1, 1, 1]),
    payload: Buffer.from("EARLY"),
  });
  const encoded = frame
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const decoded = decodeEarlyDataHeader(encoded);
  assert.ok(decoded);
  const parsed = parseVlessPacket(decoded!);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.packet.targetHost, "1.1.1.1");
    assert.deepEqual(parsed.packet.initialPayload, Buffer.from("EARLY"));
  }
  assert.equal(decodeEarlyDataHeader("vless"), null);
});

test("extractClientIp extracts real client IP from proxy headers and strips IPv4-mapped prefix", () => {
  assert.equal(
    extractClientIp({ "x-forwarded-for": "102.244.12.34, 10.0.0.1" }, "::ffff:127.0.0.1"),
    "102.244.12.34"
  );
  assert.equal(extractClientIp({}, "::ffff:192.168.1.5"), "192.168.1.5");
  assert.equal(normalizeClientIp("[2001:db8::1]:443"), "2001:db8::1");
});
