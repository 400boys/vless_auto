import { useState } from "react";
import { Ban, PauseCircle, PlayCircle, ShieldCheck, Smartphone } from "lucide-react";
import type { ProfileDeviceItem } from "../types/profile";
import { formatBytes, formatLastActivity, formatLiveSpeed } from "../utils/format";

interface DeviceListSectionProps {
  profileId: string;
  profileName: string;
  devices: ProfileDeviceItem[];
  busyKey: string | null;
  onToggleSuspend: (profileId: string, ip: string, suspended: boolean) => void;
  onBlacklist: (profileId: string, ip: string) => void;
  onUnblacklist: (ip: string) => void;
}

function parseClientLabel(userAgent: string | null): string {
  if (!userAgent) {
    return "Client VLESS";
  }
  const knownClients: Array<[RegExp, string]> = [
    [/v2rayng/i, "v2rayNG"],
    [/v2rayn/i, "v2rayN"],
    [/hiddify/i, "Hiddify"],
    [/v2box/i, "V2Box"],
    [/shadowrocket/i, "Shadowrocket"],
    [/streisand/i, "Streisand"],
    [/nekobox/i, "NekoBox"],
    [/nekoray/i, "NekoRay"],
    [/sing-box/i, "sing-box"],
    [/clash/i, "Clash"],
    [/xray/i, "Xray"],
    [/go-http-client/i, "Client Go / VLESS"],
  ];

  for (const [pattern, label] of knownClients) {
    if (pattern.test(userAgent)) {
      return label;
    }
  }

  const firstToken = userAgent.trim().split(/\s+/)[0] || "Client VLESS";
  return firstToken.length > 24 ? `${firstToken.slice(0, 23)}…` : firstToken;
}

function DeviceStatusText({ device }: { device: ProfileDeviceItem }) {
  if (device.status === "blacklisted") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-400" aria-hidden="true" />
        <span>Blacklisté</span>
      </span>
    );
  }

  if (device.status === "suspended") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
        <span>Suspendu</span>
      </span>
    );
  }

  if (device.status === "online") {
    const details: string[] = [];
    if (device.activeConnections > 0) {
      details.push(
        device.activeConnections === 1
          ? "1 conn."
          : `${device.activeConnections} conn.`
      );
    }
    if (device.currentSpeedBps > 0) {
      details.push(formatLiveSpeed(device.currentSpeedBps));
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
        <span>
          Connecté{details.length > 0 ? ` (${details.join(" · ")})` : ""}
        </span>
      </span>
    );
  }

  return <span className="text-xs font-medium text-slate-400">Inactif</span>;
}

export function DeviceListSection({
  profileId,
  profileName,
  devices,
  busyKey,
  onToggleSuspend,
  onBlacklist,
  onUnblacklist,
}: DeviceListSectionProps) {
  const [confirmBlacklistIp, setConfirmBlacklistIp] = useState<string | null>(null);

  return (
    <div
      data-testid={`device-list-${profileId}`}
      className="border-t border-white/[0.06] pt-3.5"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
          <Smartphone className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          <span>Appareils sur ce profil ({devices.length})</span>
        </h3>
      </div>

      {devices.length === 0 ? (
        <p className="py-2 text-xs text-slate-500">
          Aucun appareil connecté sur ce profil pour le moment.
        </p>
      ) : (
        <ul className="divide-y divide-white/[0.05]">
          {devices.map((device) => {
            const deviceKey = `${profileId}:${device.ip}`;
            const isBusy = busyKey === deviceKey || busyKey === `blacklist:${device.ip}`;
            const confirmingBlacklist = confirmBlacklistIp === device.ip;

            return (
              <li
                key={device.ip}
                data-testid={`device-row-${device.ip}`}
                className="flex flex-col gap-2.5 py-3 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-xs font-semibold text-white tabular-nums">
                      {device.ip}
                    </span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="text-xs text-slate-400">
                      {parseClientLabel(device.userAgent)}
                    </span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <DeviceStatusText device={device} />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                    <span>
                      Consommé :{" "}
                      <strong className="font-mono font-medium text-slate-200 tabular-nums">
                        {formatBytes(device.bytesUsed)}
                      </strong>
                    </span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span>
                      Activité :{" "}
                      <span className="text-slate-300">
                        {formatLastActivity(device.lastSeenAt, device.isOnline)}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {device.blacklisted ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onUnblacklist(device.ip)}
                      aria-label={`Retirer ${device.ip} de la liste noire`}
                      className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 whitespace-nowrap transition-colors hover:bg-emerald-500/20 cursor-pointer disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Déblacklister</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onToggleSuspend(profileId, device.ip, !device.suspended)}
                        aria-label={
                          device.suspended
                            ? `Réactiver l'appareil ${device.ip} sur ${profileName}`
                            : `Suspendre l'appareil ${device.ip} sur ${profileName}`
                        }
                        className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 ${
                          device.suspended
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                            : "border-amber-500/25 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                        }`}
                      >
                        {device.suspended ? (
                          <PlayCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <PauseCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>{device.suspended ? "Réactiver" : "Suspendre"}</span>
                      </button>

                      {confirmingBlacklist ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setConfirmBlacklistIp(null);
                              onBlacklist(profileId, device.ip);
                            }}
                            aria-label={`Confirmer le blacklistage de ${device.ip}`}
                            className="inline-flex min-h-[32px] items-center rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-rose-500 cursor-pointer disabled:opacity-50"
                          >
                            Confirmer
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBlacklistIp(null)}
                            className="inline-flex min-h-[32px] items-center rounded-lg border border-white/10 px-2.5 py-1 text-xs font-medium text-slate-300 whitespace-nowrap transition-colors hover:bg-white/[0.06] cursor-pointer"
                          >
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmBlacklistIp(device.ip)}
                          aria-label={`Blacklister l'appareil ${device.ip}`}
                          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300 whitespace-nowrap transition-colors hover:bg-rose-500/20 cursor-pointer disabled:opacity-50"
                        >
                          <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Blacklister</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
