import "dotenv/config";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { WebSocket, WebSocketServer } from "ws";
import type { RawData } from "ws";
import {
  ACTIVE_WINDOW_MS,
  checkProfileAccess,
  computeProfileStatus,
  isProfileInUse,
  ProfileStore,
  validateCreateInput,
  validateUpdateInput,
} from "./src/server/profileStore.ts";
import type { VlessProfile } from "./src/server/profileStore.ts";
import { BandwidthLimiter, ThroughputTracker } from "./src/server/trafficControl.ts";
import {
  buildVlessLink,
  decodeEarlyDataHeader,
  extractClientIp,
  extractRequestHost,
  normalizeClientIp,
  parseUpgradeRequestUrl,
  parseVlessPacket,
  verifyAccessToken,
} from "./src/server/vlessProtocol.ts";

// Identifiants permanents générés et stables entre redémarrages
const UUID = process.env.UUID || "c8f3b72a-9e4d-4a16-b58f-7d2e6c941a3b";
const ACCESS_TOKEN = process.env.ACCESS_TOKEN || "k9M4xR7pQ2vN8wL5";
const WS_PATH = "/vless";
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

const MAX_PENDING_BYTES = 1024 * 1024; // 1 MiB max pre-connect / throttled queue per tunnel
const TCP_TIMEOUT_MS = 60_000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, "dist");
const distIndex = path.join(distDir, "index.html");
const profilesFilePath = path.resolve(__dirname, "data", "profiles.json");

const profileStore = new ProfileStore({
  filePath: profilesFilePath,
  defaultUuid: UUID,
});

interface ActiveTunnelEntry {
  profileId: string;
  ip: string;
  close: () => void;
}

const activeTunnels = new Map<string, Set<ActiveTunnelEntry>>();
const bandwidthLimiters = new Map<string, BandwidthLimiter>();
const throughputTrackers = new Map<string, ThroughputTracker>();
const deviceThroughputTrackers = new Map<string, ThroughputTracker>();
const qrCache = new Map<string, string>();

function getLimiter(profile: VlessProfile): BandwidthLimiter {
  let limiter = bandwidthLimiters.get(profile.id);
  if (!limiter) {
    limiter = new BandwidthLimiter(profile.maxSpeedMbps);
    bandwidthLimiters.set(profile.id, limiter);
  }
  return limiter;
}

function getTracker(profileId: string): ThroughputTracker {
  let tracker = throughputTrackers.get(profileId);
  if (!tracker) {
    tracker = new ThroughputTracker(3000);
    throughputTrackers.set(profileId, tracker);
  }
  return tracker;
}

function getDeviceTracker(profileId: string, ip: string): ThroughputTracker {
  const key = `${profileId}:${ip}`;
  let tracker = deviceThroughputTrackers.get(key);
  if (!tracker) {
    tracker = new ThroughputTracker(3000);
    deviceThroughputTrackers.set(key, tracker);
  }
  return tracker;
}

function disconnectProfileTunnels(profileId: string): void {
  const tunnels = activeTunnels.get(profileId);
  if (!tunnels) {
    return;
  }
  for (const entry of Array.from(tunnels)) {
    entry.close();
  }
  activeTunnels.delete(profileId);
}

function disconnectDeviceTunnels(profileId: string, ip: string): void {
  const tunnels = activeTunnels.get(profileId);
  if (!tunnels) {
    return;
  }
  for (const entry of Array.from(tunnels)) {
    if (entry.ip === ip) {
      entry.close();
    }
  }
}

function disconnectBlacklistedIpTunnels(ip: string): void {
  for (const tunnels of activeTunnels.values()) {
    for (const entry of Array.from(tunnels)) {
      if (entry.ip === ip) {
        entry.close();
      }
    }
  }
}

async function getQrDataUrl(vlessLink: string): Promise<string> {
  const cached = qrCache.get(vlessLink);
  if (cached) {
    return cached;
  }
  const dataUrl = await QRCode.toDataURL(vlessLink, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#0A0D12",
      light: "#FFFFFF",
    },
  });
  if (qrCache.size > 200) {
    qrCache.clear();
  }
  qrCache.set(vlessLink, dataUrl);
  return dataUrl;
}

function serializeProfile(profile: VlessProfile, detectedHost: string) {
  const nowMs = Date.now();
  const tunnelSet = activeTunnels.get(profile.id);
  const activeConnections = tunnelSet?.size ?? 0;

  const deviceConns = new Map<string, number>();
  if (tunnelSet) {
    for (const entry of tunnelSet) {
      deviceConns.set(entry.ip, (deviceConns.get(entry.ip) ?? 0) + 1);
    }
  }

  const inUse = isProfileInUse(profile, activeConnections, nowMs);
  const tracker = throughputTrackers.get(profile.id);
  const currentSpeedBps = inUse && tracker ? tracker.getBytesPerSecond(nowMs) : 0;
  const status = computeProfileStatus(profile, activeConnections, nowMs);
  const vlessLink = buildVlessLink({
    uuid: profile.uuid,
    accessToken: ACCESS_TOKEN,
    host: detectedHost,
    wsPath: WS_PATH,
    label: profile.name,
  });

  const devices = profile.devices
    .map((device) => {
      const conns = deviceConns.get(device.ip) ?? 0;
      const blacklisted = profileStore.isBlacklisted(device.ip);
      const lastMs = Date.parse(device.lastSeenAt);
      const recentlyActive =
        Number.isFinite(lastMs) && nowMs - lastMs >= 0 && nowMs - lastMs <= ACTIVE_WINDOW_MS;
      const isOnline = !blacklisted && !device.suspended && (conns > 0 || recentlyActive);
      const dTracker = deviceThroughputTrackers.get(`${profile.id}:${device.ip}`);
      const deviceSpeedBps = isOnline && dTracker ? dTracker.getBytesPerSecond(nowMs) : 0;

      const deviceStatus = blacklisted
        ? "blacklisted"
        : device.suspended
          ? "suspended"
          : isOnline
            ? "online"
            : "idle";

      return {
        ...device,
        activeConnections: conns,
        currentSpeedBps: deviceSpeedBps,
        isOnline,
        blacklisted,
        status: deviceStatus,
      };
    })
    .sort((a, b) => {
      const rank = (s: string) =>
        s === "online" ? 0 : s === "suspended" ? 1 : s === "blacklisted" ? 2 : 3;
      const diff = rank(a.status) - rank(b.status);
      if (diff !== 0) {
        return diff;
      }
      return Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt);
    });

  const activeDevicesCount = devices.filter((d) => d.isOnline).length;

  return {
    ...profile,
    devices,
    activeDevicesCount,
    activeConnections,
    isInUse: inUse,
    currentSpeedBps,
    status,
    vlessLink,
  };
}

function rawDataToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) {
    return data;
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data);
  }
  return Buffer.from(data);
}

// Maintenance périodique : persistance des compteurs et coupure automatique à expiration
const maintenanceTimer = setInterval(() => {
  profileStore.flushIfDirty();
  const nowMs = Date.now();
  for (const [profileId, tunnels] of activeTunnels.entries()) {
    if (tunnels.size === 0) {
      continue;
    }
    const profile = profileStore.getById(profileId);
    if (!profile || !checkProfileAccess(profile, nowMs).allowed) {
      disconnectProfileTunnels(profileId);
    }
  }
}, 3000);
maintenanceTimer.unref();

async function createServer() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  app.use(express.json({ limit: "64kb" }));

  const getHost = (req: express.Request) =>
    extractRequestHost(req.headers["x-forwarded-host"], req.headers.host, `localhost:${PORT}`);

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  // Route historique conservée pour compatibilité directe
  app.get("/api/link", async (req, res) => {
    try {
      const detectedHost = getHost(req);
      const primary = profileStore.getPrimary();
      const activeUuid = primary ? primary.uuid : UUID;
      const activeLabel = primary ? primary.name : "Mon Serveur VLESS";

      const vlessLink = buildVlessLink({
        uuid: activeUuid,
        accessToken: ACCESS_TOKEN,
        host: detectedHost,
        wsPath: WS_PATH,
        label: activeLabel,
      });

      const qrCodeDataUrl = await getQrDataUrl(vlessLink);

      res.status(200).json({
        status: "online",
        vlessLink,
        qrCodeDataUrl,
        host: detectedHost,
        uuid: activeUuid,
        path: `${WS_PATH}?token=${ACCESS_TOKEN}`,
      });
    } catch (error) {
      console.error("Erreur lors de la génération du lien VLESS:", error);
      res.status(500).json({
        status: "error",
        message: "Impossible de générer la configuration VLESS.",
      });
    }
  });

  // Liste tous les profils avec leur état en direct, appareils et liste noire
  app.get("/api/profiles", (req, res) => {
    const detectedHost = getHost(req);
    const profiles = profileStore.list().map((p) => serializeProfile(p, detectedHost));
    res.status(200).json({
      status: "online",
      host: detectedHost,
      wsPath: WS_PATH,
      profiles,
      blacklist: profileStore.listBlacklist(),
    });
  });

  // Récupère le lien VLESS et le QR Code d'un profil spécifique
  app.get("/api/profiles/:id/config", async (req, res) => {
    try {
      const profile = profileStore.getById(req.params.id);
      if (!profile) {
        res.status(404).json({ message: "Profil introuvable." });
        return;
      }
      const detectedHost = getHost(req);
      const serialized = serializeProfile(profile, detectedHost);
      const qrCodeDataUrl = await getQrDataUrl(serialized.vlessLink);

      res.status(200).json({
        profile: serialized,
        vlessLink: serialized.vlessLink,
        qrCodeDataUrl,
        host: detectedHost,
        path: `${WS_PATH}?token=${ACCESS_TOKEN}`,
      });
    } catch (error) {
      console.error("Erreur lors de la génération de la configuration du profil:", error);
      res.status(500).json({ message: "Impossible de générer le QR Code." });
    }
  });

  // Crée un nouveau profil VLESS
  app.post("/api/profiles", async (req, res) => {
    const validation = validateCreateInput(req.body);
    if (!validation.ok) {
      res.status(400).json({ message: validation.error });
      return;
    }

    try {
      const created = profileStore.create(validation.data);
      const detectedHost = getHost(req);
      const serialized = serializeProfile(created, detectedHost);
      const qrCodeDataUrl = await getQrDataUrl(serialized.vlessLink);

      res.status(201).json({
        profile: serialized,
        vlessLink: serialized.vlessLink,
        qrCodeDataUrl,
      });
    } catch (error) {
      console.error("Erreur lors de la création du profil:", error);
      res.status(500).json({ message: "Impossible de créer le profil." });
    }
  });

  // Met à jour un profil (activation/désactivation, débit, quota, expiration, reset)
  app.patch("/api/profiles/:id", (req, res) => {
    const validation = validateUpdateInput(req.body);
    if (!validation.ok) {
      res.status(400).json({ message: validation.error });
      return;
    }

    const updated = profileStore.update(req.params.id, validation.data);
    if (!updated) {
      res.status(404).json({ message: "Profil introuvable." });
      return;
    }

    // Met à jour le limiteur de débit en temps réel
    const existingLimiter = bandwidthLimiters.get(updated.id);
    if (existingLimiter) {
      existingLimiter.updateLimit(updated.maxSpeedMbps);
    }

    // Coupe immédiatement les tunnels actifs si le profil n'est plus autorisé
    if (!checkProfileAccess(updated).allowed) {
      disconnectProfileTunnels(updated.id);
    }

    const detectedHost = getHost(req);
    res.status(200).json({
      profile: serializeProfile(updated, detectedHost),
    });
  });

  // Prolonge la date d'expiration d'un profil de N jours
  app.post("/api/profiles/:id/extend", (req, res) => {
    const rawDays = (req.body as Record<string, unknown> | undefined)?.days;
    const days = Number(rawDays);
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      res.status(400).json({ message: "La durée de prolongation doit être comprise entre 1 et 3650 jours." });
      return;
    }

    const extended = profileStore.extend(req.params.id, Math.round(days));
    if (!extended) {
      res.status(404).json({ message: "Profil introuvable." });
      return;
    }

    const detectedHost = getHost(req);
    res.status(200).json({
      profile: serializeProfile(extended, detectedHost),
    });
  });

  // Supprime un profil et ferme immédiatement ses connexions actives
  app.delete("/api/profiles/:id", (req, res) => {
    const { id } = req.params;
    const existing = profileStore.getById(id);
    if (!existing) {
      res.status(404).json({ message: "Profil introuvable." });
      return;
    }

    disconnectProfileTunnels(id);
    bandwidthLimiters.delete(id);
    throughputTrackers.delete(id);
    for (const key of Array.from(deviceThroughputTrackers.keys())) {
      if (key.startsWith(`${id}:`)) {
        deviceThroughputTrackers.delete(key);
      }
    }
    profileStore.delete(id);

    res.status(200).json({ deleted: true, id });
  });

  // Suspendre ou réactiver un appareil spécifique (par IP) sur un profil
  app.post("/api/profiles/:id/devices/suspend", (req, res) => {
    const { id } = req.params;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const normalizedIp = normalizeClientIp(typeof body.ip === "string" ? body.ip : null);
    if (!normalizedIp) {
      res.status(400).json({ message: "Adresse IP d'appareil invalide." });
      return;
    }
    if (typeof body.suspended !== "boolean") {
      res.status(400).json({ message: "Le paramètre suspended doit être un booléen." });
      return;
    }

    const updated = profileStore.setDeviceSuspended(id, normalizedIp, body.suspended);
    if (!updated) {
      res.status(404).json({ message: "Profil introuvable." });
      return;
    }

    if (body.suspended) {
      disconnectDeviceTunnels(id, normalizedIp);
    }

    const detectedHost = getHost(req);
    res.status(200).json({
      profile: serializeProfile(updated, detectedHost),
    });
  });

  // Ajouter une IP à la liste noire globale (bloque sur tous les profils)
  app.post("/api/blacklist", (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const normalizedIp = normalizeClientIp(typeof body.ip === "string" ? body.ip : null);
    if (!normalizedIp) {
      res.status(400).json({ message: "Adresse IP invalide." });
      return;
    }
    const reason = typeof body.reason === "string" ? body.reason : null;
    const profileId = typeof body.profileId === "string" ? body.profileId : null;

    const entry = profileStore.addToBlacklist({
      ip: normalizedIp,
      reason,
      profileId,
    });
    disconnectBlacklistedIpTunnels(normalizedIp);

    res.status(201).json({
      entry,
      blacklist: profileStore.listBlacklist(),
    });
  });

  // Retirer une IP de la liste noire globale
  app.delete("/api/blacklist/:ip", (req, res) => {
    const normalizedIp = normalizeClientIp(req.params.ip);
    if (!normalizedIp) {
      res.status(400).json({ message: "Adresse IP invalide." });
      return;
    }
    const removed = profileStore.removeFromBlacklist(normalizedIp);
    if (!removed) {
      res.status(404).json({ message: "IP introuvable dans la liste noire." });
      return;
    }
    res.status(200).json({
      removed: true,
      ip: normalizedIp,
      blacklist: profileStore.listBlacklist(),
    });
  });

  const useViteDev =
    process.env.npm_lifecycle_event === "dev" ||
    (process.env.NODE_ENV !== "production" && !fs.existsSync(distIndex));

  if (useViteDev) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distIndex)) {
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(distIndex);
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (req, socket, head) => {
    const parsedUrl = parseUpgradeRequestUrl(req.url);
    if (!parsedUrl || parsedUrl.pathname !== WS_PATH || !verifyAccessToken(parsedUrl.token, ACCESS_TOKEN)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    // Rejette immédiatement toute IP présente dans la liste noire globale
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    if (profileStore.isBlacklisted(clientIp)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws, req) => {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rawUserAgent = Array.isArray(req.headers["user-agent"])
      ? req.headers["user-agent"][0]
      : req.headers["user-agent"] ?? null;

    let initialized = false;
    let tcpConnected = false;
    let closed = false;
    let activeProfileId: string | null = null;
    let tunnelEntry: ActiveTunnelEntry | null = null;
    let limiter: BandwidthLimiter | null = null;
    let tracker: ThroughputTracker | null = null;
    let deviceTracker: ThroughputTracker | null = null;
    let tcpSocket: net.Socket | null = null;
    let pendingChunks: Buffer[] = [];
    let pendingBytes = 0;
    const throttleTimers = new Set<ReturnType<typeof setTimeout>>();

    const cleanup = () => {
      if (closed) {
        return;
      }
      closed = true;
      pendingChunks = [];
      pendingBytes = 0;

      for (const timer of throttleTimers) {
        clearTimeout(timer);
      }
      throttleTimers.clear();

      if (activeProfileId) {
        const set = activeTunnels.get(activeProfileId);
        if (set && tunnelEntry) {
          set.delete(tunnelEntry);
          if (set.size === 0) {
            activeTunnels.delete(activeProfileId);
          }
        }
        profileStore.flushIfDirty();
        activeProfileId = null;
        tunnelEntry = null;
      }

      if (tcpSocket) {
        tcpSocket.removeAllListeners();
        if (!tcpSocket.destroyed) {
          tcpSocket.destroy();
        }
        tcpSocket = null;
      }

      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    };

    const recordAndCheckQuota = (byteCount: number): boolean => {
      if (!activeProfileId || closed) {
        return false;
      }
      const updated = profileStore.recordTraffic(activeProfileId, byteCount, Date.now(), clientIp);
      if (!updated) {
        cleanup();
        return false;
      }
      if (byteCount > 0) {
        tracker?.record(byteCount);
        deviceTracker?.record(byteCount);
      }
      const access = checkProfileAccess(updated);
      if (!access.allowed) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1008, access.reason || "Access revoked");
        }
        cleanup();
        return false;
      }
      const deviceAccess = profileStore.checkDeviceAccess(activeProfileId, clientIp);
      if (!deviceAccess.allowed) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1008, deviceAccess.reason || "Device blocked");
        }
        cleanup();
        return false;
      }
      return true;
    };

    const writeToTcpWithThrottle = (chunk: Buffer) => {
      if (closed || !tcpSocket || !tcpSocket.writable) {
        return;
      }
      if (!recordAndCheckQuota(chunk.length)) {
        return;
      }

      const delayMs = limiter ? limiter.consume(chunk.length) : 0;
      if (delayMs > 0) {
        const timer = setTimeout(() => {
          throttleTimers.delete(timer);
          if (!closed && tcpSocket && tcpSocket.writable) {
            tcpSocket.write(chunk);
          }
        }, delayMs);
        throttleTimers.add(timer);
      } else {
        tcpSocket.write(chunk);
      }
    };

    const handleIncomingChunk = (chunk: Buffer) => {
      if (closed) {
        return;
      }

      if (!initialized) {
        const parsed = parseVlessPacket(chunk);
        if (!parsed.ok) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.close(1008, parsed.message);
          }
          cleanup();
          return;
        }

        const profile = profileStore.findByUuidBytes(parsed.packet.clientUuidBytes);
        if (!profile) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.close(1008, "Unauthorized VLESS UUID");
          }
          cleanup();
          return;
        }

        const access = checkProfileAccess(profile);
        if (!access.allowed) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.close(1008, access.reason || "Profile unavailable");
          }
          cleanup();
          return;
        }

        const deviceAccess = profileStore.checkDeviceAccess(profile.id, clientIp);
        if (!deviceAccess.allowed) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.close(1008, deviceAccess.reason || "Device blocked");
          }
          cleanup();
          return;
        }

        initialized = true;
        activeProfileId = profile.id;
        limiter = getLimiter(profile);
        tracker = getTracker(profile.id);
        deviceTracker = getDeviceTracker(profile.id, clientIp);
        tunnelEntry = { profileId: profile.id, ip: clientIp, close: cleanup };

        let tunnelSet = activeTunnels.get(profile.id);
        if (!tunnelSet) {
          tunnelSet = new Set();
          activeTunnels.set(profile.id, tunnelSet);
        }
        tunnelSet.add(tunnelEntry);
        profileStore.markActive(profile.id, Date.now(), clientIp, rawUserAgent);

        const { version, targetHost, targetPort, initialPayload } = parsed.packet;

        const remoteSocket = net.createConnection({
          host: targetHost,
          port: targetPort,
        });
        tcpSocket = remoteSocket;
        remoteSocket.setNoDelay(true);
        remoteSocket.setTimeout(TCP_TIMEOUT_MS);

        remoteSocket.on("connect", () => {
          if (closed || ws.readyState !== WebSocket.OPEN) {
            cleanup();
            return;
          }

          tcpConnected = true;

          // En-tête de réponse VLESS binaire : [version, 0x00]
          ws.send(Buffer.from([version, 0x00]), { binary: true }, (err) => {
            if (err) {
              cleanup();
            }
          });

          if (initialPayload.length > 0) {
            writeToTcpWithThrottle(initialPayload);
          }

          if (pendingChunks.length > 0 && !closed) {
            const queued = pendingChunks;
            pendingChunks = [];
            pendingBytes = 0;
            for (const buffered of queued) {
              if (closed) {
                break;
              }
              writeToTcpWithThrottle(buffered);
            }
          }
        });

        remoteSocket.on("data", (data: Buffer) => {
          if (closed || ws.readyState !== WebSocket.OPEN) {
            return;
          }
          if (!recordAndCheckQuota(data.length)) {
            return;
          }

          const delayMs = limiter ? limiter.consume(data.length) : 0;
          if (delayMs > 0) {
            remoteSocket.pause();
            const timer = setTimeout(() => {
              throttleTimers.delete(timer);
              if (closed || ws.readyState !== WebSocket.OPEN) {
                return;
              }
              ws.send(data, { binary: true }, (err) => {
                if (err) {
                  cleanup();
                  return;
                }
                if (!closed && !remoteSocket.destroyed) {
                  remoteSocket.resume();
                }
              });
            }, delayMs);
            throttleTimers.add(timer);
            return;
          }

          ws.send(data, { binary: true }, (err) => {
            if (err) {
              cleanup();
            }
          });
        });

        remoteSocket.on("timeout", () => {
          cleanup();
        });

        remoteSocket.on("end", () => {
          cleanup();
        });

        remoteSocket.on("close", () => {
          cleanup();
        });

        remoteSocket.on("error", () => {
          cleanup();
        });

        return;
      }

      if (!tcpConnected) {
        pendingBytes += chunk.length;
        if (pendingBytes > MAX_PENDING_BYTES) {
          ws.close(1009, "Pre-connect buffer limit exceeded");
          cleanup();
          return;
        }
        pendingChunks.push(chunk);
        return;
      }

      writeToTcpWithThrottle(chunk);
    };

    ws.on("message", (rawData: RawData) => {
      handleIncomingChunk(rawDataToBuffer(rawData));
    });

    ws.on("close", () => {
      cleanup();
    });

    ws.on("error", () => {
      cleanup();
    });

    // Support VLESS 0-RTT Early Data transporté dans Sec-WebSocket-Protocol
    const earlyData = decodeEarlyDataHeader(req.headers["sec-websocket-protocol"]);
    if (earlyData) {
      handleIncomingChunk(earlyData);
    }
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`Serveur VLESS WebSocket actif sur http://${HOST}:${PORT}`);
  });
}

createServer().catch((error) => {
  console.error("Échec du démarrage du serveur:", error);
  process.exit(1);
});
