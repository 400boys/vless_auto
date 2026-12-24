const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;
export const BYTES_PER_GB = 1024 * 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0,00 Go";
  }
  if (bytes >= BYTES_PER_GB * 0.1) {
    return `${(bytes / BYTES_PER_GB).toLocaleString("fr-FR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} Go`;
  }
  if (bytes >= BYTES_PER_MB) {
    return `${(bytes / BYTES_PER_MB).toLocaleString("fr-FR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} Mo`;
  }
  if (bytes >= BYTES_PER_KB) {
    return `${(bytes / BYTES_PER_KB).toLocaleString("fr-FR", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    })} Ko`;
  }
  return `${Math.round(bytes)} o`;
}

export function formatQuotaGb(dataLimitBytes: number | null): string {
  if (dataLimitBytes === null) {
    return "Illimité";
  }
  const gb = dataLimitBytes / BYTES_PER_GB;
  const formatted = gb.toLocaleString("fr-FR", {
    minimumFractionDigits: Number.isInteger(gb) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${formatted} Go`;
}

export function formatSpeedLimit(maxSpeedMbps: number | null): string {
  if (maxSpeedMbps === null) {
    return "Illimitée";
  }
  const formatted = maxSpeedMbps.toLocaleString("fr-FR", {
    minimumFractionDigits: Number.isInteger(maxSpeedMbps) ? 0 : 1,
    maximumFractionDigits: 2,
  });
  return `${formatted} Mb/s`;
}

export function formatLiveSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return "0 kb/s";
  }
  const mbps = (bytesPerSec * 8) / 1_000_000;
  if (mbps >= 1) {
    return `${mbps.toLocaleString("fr-FR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    })} Mb/s`;
  }
  const kbps = (bytesPerSec * 8) / 1000;
  return `${Math.round(kbps)} kb/s`;
}

export function formatExpirationDate(expiresAt: string | null): string {
  if (!expiresAt) {
    return "Sans expiration";
  }
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) {
    return "Date invalide";
  }
  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatExpirationRemaining(expiresAt: string | null, nowMs = Date.now()): string {
  if (!expiresAt) {
    return "Illimitée";
  }
  const diffMs = Date.parse(expiresAt) - nowMs;
  if (!Number.isFinite(diffMs)) {
    return "Date invalide";
  }
  if (diffMs <= 0) {
    return "Expiré";
  }
  const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (totalHours < 24) {
    return totalHours <= 1 ? "Moins d'1 h" : `${totalHours} h restantes`;
  }
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return days === 1 ? "1 jour restant" : `${days} jours restants`;
}

export function formatLastActivity(lastActiveAt: string | null, isInUse: boolean): string {
  if (isInUse) {
    return "À l'instant";
  }
  if (!lastActiveAt) {
    return "Jamais utilisé";
  }
  const date = new Date(lastActiveAt);
  if (Number.isNaN(date.getTime())) {
    return "Jamais utilisé";
  }
  return date.toLocaleString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function toDateInputValue(iso: string | null): string {
  if (!iso) {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
