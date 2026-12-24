export type ProfileStatus =
  | "in_use"
  | "active"
  | "disabled"
  | "expired"
  | "quota_exceeded";

export type DeviceStatus = "online" | "idle" | "suspended" | "blacklisted";

export interface ProfileDeviceItem {
  ip: string;
  userAgent: string | null;
  bytesUsed: number;
  firstSeenAt: string;
  lastSeenAt: string;
  suspended: boolean;
  activeConnections: number;
  currentSpeedBps: number;
  isOnline: boolean;
  blacklisted: boolean;
  status: DeviceStatus;
}

export interface BlacklistedIpItem {
  ip: string;
  reason: string | null;
  blacklistedAt: string;
  sourceProfileId: string | null;
  sourceProfileName: string | null;
}

export interface ProfileItem {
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
  devices: ProfileDeviceItem[];
  activeDevicesCount: number;
  activeConnections: number;
  isInUse: boolean;
  currentSpeedBps: number;
  status: ProfileStatus;
  vlessLink: string;
}

export interface ProfilesApiResponse {
  status: "online";
  host: string;
  wsPath: string;
  profiles: ProfileItem[];
  blacklist: BlacklistedIpItem[];
}

export interface ProfileConfigResponse {
  profile: ProfileItem;
  vlessLink: string;
  qrCodeDataUrl: string;
  host: string;
  path: string;
}

export interface ProfileFormPayload {
  name: string;
  maxSpeedMbps: number | null;
  dataLimitGb: number | null;
  expiresAt: string | null;
  resetUsage?: boolean;
}
