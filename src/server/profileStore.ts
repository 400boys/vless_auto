import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { uuidToBuffer } from "./vlessProtocol.ts";

export const BYTES_PER_GB = 1024 * 1024 * 1024;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type ProfileComputedStatus =
  | "in_use"
  | "active"
  | "disabled"
  | "expired"
  | "quota_exceeded";

export interface ProfileDevice {
  ip: string;
  userAgent: string | null;
  bytesUsed: number;
  firstSeenAt: string;
  lastSeenAt: string;
  suspended: boolean;
}

export interface BlacklistedIp {
  ip: string;
  reason: string | null;
  blacklistedAt: string;
  sourceProfileId: string | null;
  sourceProfileName: string | null;
}

export interface VlessProfile {
  id: string;
  name: string;
  uuid: string;
  enabled: boolean;
  maxSpeedMbps: number | null;
  dataLimitBytes: number | null;
  bytesUsed: number;
  expiresAt: string | null;
  createdAt: string;
  lastActiveAt: string | null;
  devices: ProfileDevice[];
}

export interface CreateProfileInput {
  name: string;
  maxSpeedMbps: number | null;
  dataLimitGb: number | null;
  expiresAt: string | null;
}

export interface UpdateProfileInput {
  name?: string;
  enabled?: boolean;
  maxSpeedMbps?: number | null;
  dataLimitGb?: number | null;
  expiresAt?: string | null;
  resetUsage?: boolean;
}

export interface AccessCheckResult {
  allowed: boolean;
  reason?: "DISABLED" | "EXPIRED" | "QUOTA_EXCEEDED";
}

export function isProfileExpired(profile: VlessProfile, nowMs = Date.now()): boolean {
  if (!profile.expiresAt) {
    return false;
  }
  const expiresMs = Date.parse(profile.expiresAt);
  return Number.isFinite(expiresMs) && nowMs >= expiresMs;
}

export function isProfileQuotaExceeded(profile: VlessProfile): boolean {
  return profile.dataLimitBytes !== null && profile.bytesUsed >= profile.dataLimitBytes;
}

export function checkProfileAccess(profile: VlessProfile, nowMs = Date.now()): AccessCheckResult {
  if (!profile.enabled) {
    return { allowed: false, reason: "DISABLED" };
  }
  if (isProfileExpired(profile, nowMs)) {
    return { allowed: false, reason: "EXPIRED" };
  }
  if (isProfileQuotaExceeded(profile)) {
    return { allowed: false, reason: "QUOTA_EXCEEDED" };
  }
  return { allowed: true };
}

export const ACTIVE_WINDOW_MS = 15_000;

export function isProfileInUse(
  profile: VlessProfile,
  activeConnections: number,
  nowMs = Date.now()
): boolean {
  if (!checkProfileAccess(profile, nowMs).allowed) {
    return false;
  }
  if (activeConnections > 0) {
    return true;
  }
  if (!profile.lastActiveAt) {
    return false;
  }
  const lastMs = Date.parse(profile.lastActiveAt);
  return Number.isFinite(lastMs) && nowMs - lastMs >= 0 && nowMs - lastMs <= ACTIVE_WINDOW_MS;
}

export function computeProfileStatus(
  profile: VlessProfile,
  activeConnections: number,
  nowMs = Date.now()
): ProfileComputedStatus {
  if (!profile.enabled) {
    return "disabled";
  }
  if (isProfileExpired(profile, nowMs)) {
    return "expired";
  }
  if (isProfileQuotaExceeded(profile)) {
    return "quota_exceeded";
  }
  return isProfileInUse(profile, activeConnections, nowMs) ? "in_use" : "active";
}

export function validateCreateInput(raw: unknown): { ok: true; data: CreateProfileInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Corps de requête invalide." };
  }
  const obj = raw as Record<string, unknown>;

  if (typeof obj.name !== "string" || obj.name.trim().length === 0) {
    return { ok: false, error: "Le nom du profil est obligatoire." };
  }
  const name = obj.name.trim();
  if (name.length > 60) {
    return { ok: false, error: "Le nom du profil ne doit pas dépasser 60 caractères." };
  }

  let maxSpeedMbps: number | null = null;
  if (obj.maxSpeedMbps !== null && obj.maxSpeedMbps !== undefined && obj.maxSpeedMbps !== "") {
    const num = Number(obj.maxSpeedMbps);
    if (!Number.isFinite(num) || num < 0.1 || num > 10000) {
      return { ok: false, error: "La vitesse maximale doit être comprise entre 0,1 et 10 000 Mb/s." };
    }
    maxSpeedMbps = Math.round(num * 100) / 100;
  }

  let dataLimitGb: number | null = null;
  if (obj.dataLimitGb !== null && obj.dataLimitGb !== undefined && obj.dataLimitGb !== "") {
    const num = Number(obj.dataLimitGb);
    if (!Number.isFinite(num) || num < 0.01 || num > 100000) {
      return { ok: false, error: "Le quota de données doit être compris entre 0,01 et 100 000 Go." };
    }
    dataLimitGb = Math.round(num * 100) / 100;
  }

  let expiresAt: string | null = null;
  if (obj.expiresAt !== null && obj.expiresAt !== undefined && obj.expiresAt !== "") {
    if (typeof obj.expiresAt !== "string") {
      return { ok: false, error: "Date d'expiration invalide." };
    }
    const parsed = Date.parse(obj.expiresAt);
    if (!Number.isFinite(parsed)) {
      return { ok: false, error: "Format de date d'expiration invalide." };
    }
    expiresAt = new Date(parsed).toISOString();
  }

  return {
    ok: true,
    data: { name, maxSpeedMbps, dataLimitGb, expiresAt },
  };
}

export function validateUpdateInput(raw: unknown): { ok: true; data: UpdateProfileInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Corps de requête invalide." };
  }
  const obj = raw as Record<string, unknown>;
  const data: UpdateProfileInput = {};

  if ("name" in obj) {
    if (typeof obj.name !== "string" || obj.name.trim().length === 0) {
      return { ok: false, error: "Le nom du profil ne peut pas être vide." };
    }
    const trimmed = obj.name.trim();
    if (trimmed.length > 60) {
      return { ok: false, error: "Le nom du profil ne doit pas dépasser 60 caractères." };
    }
    data.name = trimmed;
  }

  if ("enabled" in obj) {
    if (typeof obj.enabled !== "boolean") {
      return { ok: false, error: "Le statut actif/désactivé doit être un booléen." };
    }
    data.enabled = obj.enabled;
  }

  if ("maxSpeedMbps" in obj) {
    if (obj.maxSpeedMbps === null || obj.maxSpeedMbps === "") {
      data.maxSpeedMbps = null;
    } else {
      const num = Number(obj.maxSpeedMbps);
      if (!Number.isFinite(num) || num < 0.1 || num > 10000) {
        return { ok: false, error: "La vitesse maximale doit être comprise entre 0,1 et 10 000 Mb/s." };
      }
      data.maxSpeedMbps = Math.round(num * 100) / 100;
    }
  }

  if ("dataLimitGb" in obj) {
    if (obj.dataLimitGb === null || obj.dataLimitGb === "") {
      data.dataLimitGb = null;
    } else {
      const num = Number(obj.dataLimitGb);
      if (!Number.isFinite(num) || num < 0.01 || num > 100000) {
        return { ok: false, error: "Le quota de données doit être compris entre 0,01 et 100 000 Go." };
      }
      data.dataLimitGb = Math.round(num * 100) / 100;
    }
  }

  if ("expiresAt" in obj) {
    if (obj.expiresAt === null || obj.expiresAt === "") {
      data.expiresAt = null;
    } else if (typeof obj.expiresAt === "string") {
      const parsed = Date.parse(obj.expiresAt);
      if (!Number.isFinite(parsed)) {
        return { ok: false, error: "Date d'expiration invalide." };
      }
      data.expiresAt = new Date(parsed).toISOString();
    } else {
      return { ok: false, error: "Date d'expiration invalide." };
    }
  }

  if ("resetUsage" in obj) {
    if (typeof obj.resetUsage !== "boolean") {
      return { ok: false, error: "Paramètre resetUsage invalide." };
    }
    data.resetUsage = obj.resetUsage;
  }

  return { ok: true, data };
}

export interface DeviceAccessResult {
  allowed: boolean;
  reason?: "BLACKLISTED" | "DEVICE_SUSPENDED";
}

function cloneProfile(profile: VlessProfile): VlessProfile {
  return {
    ...profile,
    devices: profile.devices.map((d) => ({ ...d })),
  };
}

export class ProfileStore {
  private readonly filePath: string;
  private readonly defaultUuid: string;
  private profiles: VlessProfile[] = [];
  private blacklist: BlacklistedIp[] = [];
  private blacklistSet = new Set<string>();
  private uuidBuffers = new Map<string, Buffer>();
  private dirty = false;

  constructor(opts: { filePath: string; defaultUuid: string }) {
    this.filePath = opts.filePath;
    this.defaultUuid = opts.defaultUuid;
    this.load();
  }

  private load(): void {
    let loaded: VlessProfile[] = [];
    let loadedBlacklist: BlacklistedIp[] = [];

    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, "utf8");
        const parsed = JSON.parse(raw) as {
          profiles?: Array<Partial<VlessProfile>>;
          blacklist?: Array<Partial<BlacklistedIp>>;
        };
        if (Array.isArray(parsed.profiles)) {
          loaded = parsed.profiles
            .filter(
              (p): p is Partial<VlessProfile> & { id: string; name: string; uuid: string } =>
                Boolean(
                  p &&
                    typeof p.id === "string" &&
                    typeof p.name === "string" &&
                    typeof p.uuid === "string"
                )
            )
            .map((p) => ({
              id: p.id,
              name: p.name,
              uuid: p.uuid,
              enabled: p.enabled !== false,
              maxSpeedMbps: typeof p.maxSpeedMbps === "number" ? p.maxSpeedMbps : null,
              dataLimitBytes: typeof p.dataLimitBytes === "number" ? p.dataLimitBytes : null,
              bytesUsed: typeof p.bytesUsed === "number" ? p.bytesUsed : 0,
              expiresAt: typeof p.expiresAt === "string" ? p.expiresAt : null,
              createdAt: typeof p.createdAt === "string" ? p.createdAt : new Date().toISOString(),
              lastActiveAt: typeof p.lastActiveAt === "string" ? p.lastActiveAt : null,
              devices: Array.isArray(p.devices)
                ? p.devices
                    .filter((d): d is ProfileDevice => Boolean(d && typeof d.ip === "string"))
                    .map((d) => ({
                      ip: d.ip,
                      userAgent: typeof d.userAgent === "string" ? d.userAgent : null,
                      bytesUsed: typeof d.bytesUsed === "number" ? d.bytesUsed : 0,
                      firstSeenAt:
                        typeof d.firstSeenAt === "string"
                          ? d.firstSeenAt
                          : new Date().toISOString(),
                      lastSeenAt:
                        typeof d.lastSeenAt === "string"
                          ? d.lastSeenAt
                          : new Date().toISOString(),
                      suspended: Boolean(d.suspended),
                    }))
                : [],
            }));
        }
        if (Array.isArray(parsed.blacklist)) {
          loadedBlacklist = parsed.blacklist
            .filter((b): b is Partial<BlacklistedIp> & { ip: string } =>
              Boolean(b && typeof b.ip === "string" && b.ip.trim().length > 0)
            )
            .map((b) => ({
              ip: b.ip.trim(),
              reason: typeof b.reason === "string" ? b.reason : null,
              blacklistedAt:
                typeof b.blacklistedAt === "string"
                  ? b.blacklistedAt
                  : new Date().toISOString(),
              sourceProfileId: typeof b.sourceProfileId === "string" ? b.sourceProfileId : null,
              sourceProfileName:
                typeof b.sourceProfileName === "string" ? b.sourceProfileName : null,
            }));
        }
      } catch (err) {
        console.error("Impossible de lire le fichier des profils, réinitialisation par défaut:", err);
      }
    }

    this.blacklist = loadedBlacklist;
    this.rebuildBlacklistIndex();

    if (loaded.length === 0) {
      loaded = [
        {
          id: "default",
          name: "Mon Serveur VLESS",
          uuid: this.defaultUuid,
          enabled: true,
          maxSpeedMbps: null,
          dataLimitBytes: null,
          bytesUsed: 0,
          expiresAt: null,
          createdAt: new Date().toISOString(),
          lastActiveAt: null,
          devices: [],
        },
      ];
      this.profiles = loaded;
      this.rebuildUuidIndex();
      this.saveNow();
      return;
    }

    this.profiles = loaded;
    this.rebuildUuidIndex();
  }

  private rebuildUuidIndex(): void {
    this.uuidBuffers.clear();
    for (const profile of this.profiles) {
      try {
        this.uuidBuffers.set(profile.id, uuidToBuffer(profile.uuid));
      } catch {
        // Ignore corrupted entries
      }
    }
  }

  private rebuildBlacklistIndex(): void {
    this.blacklistSet.clear();
    for (const item of this.blacklist) {
      this.blacklistSet.add(item.ip);
    }
  }

  saveNow(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(
      tempPath,
      JSON.stringify({ profiles: this.profiles, blacklist: this.blacklist }, null, 2),
      "utf8"
    );
    fs.renameSync(tempPath, this.filePath);
    this.dirty = false;
  }

  flushIfDirty(): void {
    if (this.dirty) {
      this.saveNow();
    }
  }

  list(): VlessProfile[] {
    return this.profiles.map(cloneProfile);
  }

  getById(id: string): VlessProfile | undefined {
    const found = this.profiles.find((p) => p.id === id);
    return found ? cloneProfile(found) : undefined;
  }

  getPrimary(): VlessProfile | undefined {
    const defaultProfile = this.profiles.find((p) => p.id === "default");
    const first = defaultProfile ?? this.profiles[0];
    return first ? cloneProfile(first) : undefined;
  }

  /**
   * Matches a 16-byte binary UUID from a VLESS handshake in constant time.
   */
  findByUuidBytes(clientUuidBytes: Buffer): VlessProfile | undefined {
    if (clientUuidBytes.length !== 16) {
      return undefined;
    }
    let matchedId: string | null = null;
    for (const [id, buf] of this.uuidBuffers.entries()) {
      if (buf.length === 16 && crypto.timingSafeEqual(clientUuidBytes, buf)) {
        matchedId = id;
      }
    }
    if (!matchedId) {
      return undefined;
    }
    return this.profiles.find((p) => p.id === matchedId);
  }

  create(input: CreateProfileInput): VlessProfile {
    const profile: VlessProfile = {
      id: crypto.randomUUID(),
      name: input.name,
      uuid: crypto.randomUUID(),
      enabled: true,
      maxSpeedMbps: input.maxSpeedMbps,
      dataLimitBytes:
        input.dataLimitGb !== null ? Math.round(input.dataLimitGb * BYTES_PER_GB) : null,
      bytesUsed: 0,
      expiresAt: input.expiresAt,
      createdAt: new Date().toISOString(),
      lastActiveAt: null,
      devices: [],
    };

    this.profiles.push(profile);
    this.uuidBuffers.set(profile.id, uuidToBuffer(profile.uuid));
    this.saveNow();
    return cloneProfile(profile);
  }

  update(id: string, patch: UpdateProfileInput): VlessProfile | null {
    const profile = this.profiles.find((p) => p.id === id);
    if (!profile) {
      return null;
    }

    if (patch.name !== undefined) {
      profile.name = patch.name;
    }
    if (patch.enabled !== undefined) {
      profile.enabled = patch.enabled;
    }
    if (patch.maxSpeedMbps !== undefined) {
      profile.maxSpeedMbps = patch.maxSpeedMbps;
    }
    if (patch.dataLimitGb !== undefined) {
      profile.dataLimitBytes =
        patch.dataLimitGb !== null ? Math.round(patch.dataLimitGb * BYTES_PER_GB) : null;
    }
    if (patch.expiresAt !== undefined) {
      profile.expiresAt = patch.expiresAt;
    }
    if (patch.resetUsage) {
      profile.bytesUsed = 0;
      for (const device of profile.devices) {
        device.bytesUsed = 0;
      }
    }

    this.saveNow();
    return cloneProfile(profile);
  }

  /**
   * Extends expiration by `days` from the current expiration date if still in
   * the future, or from `nowMs` if expired or unlimited.
   */
  extend(id: string, days: number, nowMs = Date.now()): VlessProfile | null {
    const profile = this.profiles.find((p) => p.id === id);
    if (!profile) {
      return null;
    }

    const currentExpMs = profile.expiresAt ? Date.parse(profile.expiresAt) : NaN;
    const baseMs = Number.isFinite(currentExpMs) && currentExpMs > nowMs ? currentExpMs : nowMs;
    profile.expiresAt = new Date(baseMs + days * MS_PER_DAY).toISOString();

    this.saveNow();
    return cloneProfile(profile);
  }

  delete(id: string): boolean {
    const idx = this.profiles.findIndex((p) => p.id === id);
    if (idx === -1) {
      return false;
    }
    this.profiles.splice(idx, 1);
    this.uuidBuffers.delete(id);
    this.saveNow();
    return true;
  }

  recordTraffic(id: string, bytes: number, nowMs = Date.now(), clientIp?: string): VlessProfile | null {
    const profile = this.profiles.find((p) => p.id === id);
    if (!profile) {
      return null;
    }
    const iso = new Date(nowMs).toISOString();
    if (bytes > 0) {
      profile.bytesUsed += bytes;
    }
    profile.lastActiveAt = iso;

    if (clientIp) {
      const device = profile.devices.find((d) => d.ip === clientIp);
      if (device) {
        if (bytes > 0) {
          device.bytesUsed += bytes;
        }
        device.lastSeenAt = iso;
      }
    }

    this.dirty = true;
    return profile;
  }

  markActive(id: string, nowMs = Date.now(), clientIp?: string, userAgent?: string | null): void {
    const profile = this.profiles.find((p) => p.id === id);
    if (!profile) {
      return;
    }
    const iso = new Date(nowMs).toISOString();
    const wasNeverUsed = profile.lastActiveAt === null;
    profile.lastActiveAt = iso;

    let isNewDevice = false;
    if (clientIp) {
      let device = profile.devices.find((d) => d.ip === clientIp);
      if (!device) {
        device = {
          ip: clientIp,
          userAgent: userAgent ? userAgent.slice(0, 120) : null,
          bytesUsed: 0,
          firstSeenAt: iso,
          lastSeenAt: iso,
          suspended: false,
        };
        profile.devices.push(device);
        isNewDevice = true;
      } else {
        device.lastSeenAt = iso;
        if (userAgent && !device.userAgent) {
          device.userAgent = userAgent.slice(0, 120);
        }
      }
    }

    this.dirty = true;
    if (wasNeverUsed || isNewDevice) {
      this.saveNow();
    }
  }

  checkDeviceAccess(profileId: string, clientIp: string): DeviceAccessResult {
    if (this.blacklistSet.has(clientIp)) {
      return { allowed: false, reason: "BLACKLISTED" };
    }
    const profile = this.profiles.find((p) => p.id === profileId);
    if (profile) {
      const device = profile.devices.find((d) => d.ip === clientIp);
      if (device?.suspended) {
        return { allowed: false, reason: "DEVICE_SUSPENDED" };
      }
    }
    return { allowed: true };
  }

  setDeviceSuspended(profileId: string, ip: string, suspended: boolean): VlessProfile | null {
    const profile = this.profiles.find((p) => p.id === profileId);
    if (!profile) {
      return null;
    }
    const nowIso = new Date().toISOString();
    let device = profile.devices.find((d) => d.ip === ip);
    if (!device) {
      device = {
        ip,
        userAgent: null,
        bytesUsed: 0,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
        suspended,
      };
      profile.devices.push(device);
    } else {
      device.suspended = suspended;
    }
    this.saveNow();
    return cloneProfile(profile);
  }

  isBlacklisted(ip: string): boolean {
    return this.blacklistSet.has(ip);
  }

  listBlacklist(): BlacklistedIp[] {
    return this.blacklist.map((b) => ({ ...b }));
  }

  addToBlacklist(params: {
    ip: string;
    reason?: string | null;
    profileId?: string | null;
  }): BlacklistedIp {
    const existing = this.blacklist.find((b) => b.ip === params.ip);
    if (existing) {
      return { ...existing };
    }
    const sourceProfile = params.profileId
      ? this.profiles.find((p) => p.id === params.profileId)
      : undefined;

    const entry: BlacklistedIp = {
      ip: params.ip,
      reason: params.reason?.trim() ? params.reason.trim().slice(0, 120) : null,
      blacklistedAt: new Date().toISOString(),
      sourceProfileId: sourceProfile?.id ?? null,
      sourceProfileName: sourceProfile?.name ?? null,
    };

    this.blacklist.unshift(entry);
    this.blacklistSet.add(entry.ip);
    this.saveNow();
    return { ...entry };
  }

  removeFromBlacklist(ip: string): boolean {
    const idx = this.blacklist.findIndex((b) => b.ip === ip);
    if (idx === -1) {
      return false;
    }
    this.blacklist.splice(idx, 1);
    this.blacklistSet.delete(ip);
    this.saveNow();
    return true;
  }
}
