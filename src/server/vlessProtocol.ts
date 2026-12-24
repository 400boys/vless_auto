import crypto from "node:crypto";

export const VLESS_CMD_TCP = 1;
export const VLESS_ADDR_IPV4 = 1;
export const VLESS_ADDR_DOMAIN = 2;
export const VLESS_ADDR_IPV6 = 3;

export interface ParsedVlessHeader {
  version: number;
  command: number;
  targetHost: string;
  targetPort: number;
  initialPayload: Buffer;
}

export type ParseVlessResult =
  | { ok: true; header: ParsedVlessHeader }
  | { ok: false; code: "INVALID_LENGTH" | "INVALID_UUID" | "UNSUPPORTED_COMMAND" | "INVALID_ADDRESS"; message: string };

/**
 * Converts a canonical UUID string (with or without hyphens) into a 16-byte Buffer.
 */
export function uuidToBuffer(uuid: string): Buffer {
  const hex = uuid.replace(/-/g, "").trim();
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) {
    throw new Error("Invalid UUID format: expected 32 hexadecimal characters.");
  }
  return Buffer.from(hex, "hex");
}

/**
 * Constant-time token comparison to protect the WebSocket upgrade endpoint.
 */
export function verifyAccessToken(provided: string | null | undefined, expected: string): boolean {
  if (!provided || !expected) {
    return false;
  }
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

/**
 * Parses and normalizes WebSocket upgrade URLs from diverse VLESS clients
 * (v2rayNG, Hiddify, V2Box, Xray, sing-box), handling both standard query
 * strings and raw percent-encoded `?`/`=` separators as well as extra params
 * such as `ed=2048`.
 */
export function parseUpgradeRequestUrl(rawUrl: string | undefined): {
  pathname: string;
  token: string | null;
} | null {
  if (!rawUrl) {
    return null;
  }

  let normalized = rawUrl.trim();
  if (/%3[fF]|%3[dD]|%2[fF]/.test(normalized)) {
    try {
      normalized = decodeURIComponent(normalized);
    } catch {
      // Keep original if malformed percent encoding
    }
  }

  // Collapse accidental leading double slashes (e.g. //vless?token=...)
  normalized = normalized.replace(/^\/+/, "/");

  try {
    const parsed = new URL(normalized, "http://localhost");
    const cleanPath =
      parsed.pathname.length > 1 && parsed.pathname.endsWith("/")
        ? parsed.pathname.slice(0, -1)
        : parsed.pathname;
    return {
      pathname: cleanPath,
      token: parsed.searchParams.get("token"),
    };
  } catch {
    return null;
  }
}

/**
 * Decodes optional VLESS 0-RTT Early Data carried inside the
 * `Sec-WebSocket-Protocol` HTTP upgrade header (base64url encoded).
 */
export function decodeEarlyDataHeader(header: string | string[] | undefined): Buffer | null {
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const firstToken = raw.split(",")[0].trim();
  if (!firstToken || firstToken.length < 24) {
    return null;
  }
  try {
    const base64 = firstToken.replace(/-/g, "+").replace(/_/g, "/");
    const padLength = (4 - (base64.length % 4)) % 4;
    const decoded = Buffer.from(base64 + "=".repeat(padLength), "base64");
    return decoded.length >= 22 ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * Normalizes an IP string by stripping IPv4-mapped IPv6 prefixes, brackets,
 * whitespace, and ports (for IPv4:port).
 */
export function normalizeClientIp(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  let value = raw.split(",")[0].trim();
  if (!value) {
    return null;
  }
  // Remove IPv6 brackets and optional port: [2001:db8::1]:12345 -> 2001:db8::1
  if (value.startsWith("[")) {
    const closeIdx = value.indexOf("]");
    if (closeIdx > 1) {
      value = value.slice(1, closeIdx);
    }
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(value)) {
    value = value.slice(0, value.lastIndexOf(":"));
  }

  if (value.toLowerCase().startsWith("::ffff:")) {
    value = value.slice(7);
  }

  // Keep only safe IPv4/IPv6 characters
  const cleaned = value.replace(/[^0-9a-fA-F.:]/g, "");
  if (!cleaned || cleaned.length > 45) {
    return null;
  }
  return cleaned;
}

/**
 * Extracts the real client IP address from reverse-proxy headers or socket.
 */
export function extractClientIp(
  headers: Record<string, string | string[] | undefined>,
  remoteAddress?: string | null
): string {
  const candidates = [
    headers["cf-connecting-ip"],
    headers["x-forwarded-for"],
    headers["x-real-ip"],
    remoteAddress,
  ];
  for (const candidate of candidates) {
    const raw = Array.isArray(candidate) ? candidate[0] : candidate;
    const normalized = normalizeClientIp(raw);
    if (normalized) {
      return normalized;
    }
  }
  return "inconnu";
}

/**
 * Extracts and sanitizes the request host from X-Forwarded-Host or Host headers.
 */
export function extractRequestHost(
  forwardedHost: string | string[] | undefined,
  hostHeader: string | string[] | undefined,
  fallbackHost = "localhost:3000"
): string {
  const rawForwarded = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost;
  const rawHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  const candidate = (rawForwarded || rawHost || fallbackHost).split(",")[0].trim();

  // Keep only safe hostname / port / IPv6 literal characters.
  const sanitized = candidate.replace(/[^a-zA-Z0-9.\-:\[\]]/g, "");
  return sanitized || fallbackHost;
}

/**
 * Builds the exact VLESS URI required by clients (v2rayNG, Hiddify, V2Box).
 */
export function buildVlessLink(params: {
  uuid: string;
  accessToken: string;
  host: string;
  wsPath?: string;
  label?: string;
}): string {
  const wsPath = params.wsPath ?? "/vless";
  const encodedPath = encodeURIComponent(`${wsPath}?token=${params.accessToken}`);
  const encodedLabel = encodeURIComponent(params.label?.trim() || "Mon Serveur VLESS");
  return `vless://${params.uuid}@firebaseremoteconfig.googleapis.com:443?type=ws&security=tls&path=${encodedPath}&host=${params.host}&sni=ws.batch.com&alpn=http%2F1.1&allowInsecure=1&encryption=none#${encodedLabel}`;
}

/**
 * Formats 16 bytes into a valid IPv6 address string.
 */
export function formatIpv6(bytes: Buffer): string {
  if (bytes.length !== 16) {
    throw new Error("IPv6 address must be 16 bytes.");
  }
  const segments: string[] = [];
  for (let i = 0; i < 16; i += 2) {
    segments.push(bytes.readUInt16BE(i).toString(16));
  }
  return segments.join(":");
}

export interface ParsedVlessPacket extends ParsedVlessHeader {
  clientUuidBytes: Buffer;
}

export type ParseVlessPacketResult =
  | { ok: true; packet: ParsedVlessPacket }
  | { ok: false; code: "INVALID_LENGTH" | "UNSUPPORTED_COMMAND" | "INVALID_ADDRESS"; message: string };

/**
 * Parses a binary VLESS request frame without binding to a single UUID,
 * enabling multi-profile UUID matching in constant time.
 */
export function parseVlessPacket(packet: Buffer): ParseVlessPacketResult {
  if (packet.length < 22) {
    return {
      ok: false,
      code: "INVALID_LENGTH",
      message: "VLESS packet too short.",
    };
  }

  const version = packet[0];
  const clientUuidBytes = packet.subarray(1, 17);
  const addonLength = packet[17];
  const commandOffset = 18 + addonLength;

  if (packet.length < commandOffset + 4) {
    return {
      ok: false,
      code: "INVALID_LENGTH",
      message: "VLESS packet truncated before address header.",
    };
  }

  const command = packet[commandOffset];
  if (command !== VLESS_CMD_TCP) {
    return {
      ok: false,
      code: "UNSUPPORTED_COMMAND",
      message: `Unsupported VLESS command: ${command}. Only TCP (1) is supported.`,
    };
  }

  const targetPort = packet.readUInt16BE(commandOffset + 1);
  if (targetPort === 0) {
    return {
      ok: false,
      code: "INVALID_ADDRESS",
      message: "Invalid target port 0.",
    };
  }

  const addressTypeOffset = commandOffset + 3;
  const addressType = packet[addressTypeOffset];
  let cursor = addressTypeOffset + 1;
  let targetHost = "";

  if (addressType === VLESS_ADDR_IPV4) {
    if (packet.length < cursor + 4) {
      return {
        ok: false,
        code: "INVALID_LENGTH",
        message: "Truncated IPv4 address.",
      };
    }
    targetHost = `${packet[cursor]}.${packet[cursor + 1]}.${packet[cursor + 2]}.${packet[cursor + 3]}`;
    cursor += 4;
  } else if (addressType === VLESS_ADDR_DOMAIN) {
    if (packet.length < cursor + 1) {
      return {
        ok: false,
        code: "INVALID_LENGTH",
        message: "Truncated domain length byte.",
      };
    }
    const domainLength = packet[cursor];
    cursor += 1;
    if (domainLength === 0 || packet.length < cursor + domainLength) {
      return {
        ok: false,
        code: "INVALID_ADDRESS",
        message: "Invalid or truncated domain name.",
      };
    }
    targetHost = packet.subarray(cursor, cursor + domainLength).toString("utf8");
    cursor += domainLength;
  } else if (addressType === VLESS_ADDR_IPV6) {
    if (packet.length < cursor + 16) {
      return {
        ok: false,
        code: "INVALID_LENGTH",
        message: "Truncated IPv6 address.",
      };
    }
    targetHost = formatIpv6(packet.subarray(cursor, cursor + 16));
    cursor += 16;
  } else {
    return {
      ok: false,
      code: "INVALID_ADDRESS",
      message: `Unsupported VLESS address type: ${addressType}.`,
    };
  }

  return {
    ok: true,
    packet: {
      version,
      clientUuidBytes,
      command,
      targetHost,
      targetPort,
      initialPayload: packet.subarray(cursor),
    },
  };
}

/**
 * Parses the initial binary VLESS request frame for a single expected UUID.
 */
export function parseVlessHeader(packet: Buffer, expectedUuidBytes: Buffer): ParseVlessResult {
  if (packet.length < 22) {
    return {
      ok: false,
      code: "INVALID_LENGTH",
      message: "VLESS packet too short.",
    };
  }

  const clientUuid = packet.subarray(1, 17);
  if (clientUuid.length !== expectedUuidBytes.length || !crypto.timingSafeEqual(clientUuid, expectedUuidBytes)) {
    return {
      ok: false,
      code: "INVALID_UUID",
      message: "Unauthorized VLESS UUID.",
    };
  }

  const parsed = parseVlessPacket(packet);
  if (!parsed.ok) {
    return parsed;
  }

  return {
    ok: true,
    header: {
      version: parsed.packet.version,
      command: parsed.packet.command,
      targetHost: parsed.packet.targetHost,
      targetPort: parsed.packet.targetPort,
      initialPayload: parsed.packet.initialPayload,
    },
  };
}
