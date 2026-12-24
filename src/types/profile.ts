export type ProfileStatus =
  | "in_use"
  | "active"
  | "disabled"
  | "expired"
  | "quota_exceeded";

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
