import { useState } from "react";
import {
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Pencil,
  Power,
  QrCode,
  Smartphone,
  Trash2,
} from "lucide-react";
import type { ProfileItem } from "../types/profile";
import { DeviceListSection } from "./DeviceListSection";
import {
  formatBytes,
  formatExpirationDate,
  formatExpirationRemaining,
  formatLastActivity,
  formatLiveSpeed,
  formatQuotaGb,
  formatSpeedLimit,
} from "../utils/format";

interface ProfileCardProps {
  profile: ProfileItem;
  selected: boolean;
  busy: boolean;
  deviceBusyKey: string | null;
  onSelect: (id: string) => void;
  onToggleEnabled: (profile: ProfileItem) => void;
  onEdit: (profile: ProfileItem) => void;
  onExtend: (profile: ProfileItem) => void;
  onDelete: (id: string) => void;
  onToggleDeviceSuspend: (profileId: string, ip: string, suspended: boolean) => void;
  onBlacklistDevice: (profileId: string, ip: string) => void;
  onUnblacklistIp: (ip: string) => void;
}

function StatusLabel({ profile }: { profile: ProfileItem }) {
  switch (profile.status) {
    case "in_use": {
      const details: string[] = [];
      if (profile.activeConnections > 0) {
        details.push(
          profile.activeConnections === 1
            ? "1 connexion"
            : `${profile.activeConnections} connexions`
        );
      }
      if (profile.currentSpeedBps > 0) {
        details.push(formatLiveSpeed(profile.currentSpeedBps));
      }
      return (
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-400">
          <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
          <span>
            En cours d&apos;utilisation
            {details.length > 0 ? ` (${details.join(" · ")})` : ""}
          </span>
        </span>
      );
    }
    case "active":
      return (
        <span className="text-xs font-medium text-emerald-400">Actif</span>
      );
    case "disabled":
      return (
        <span className="text-xs font-medium text-slate-400">Désactivé</span>
      );
    case "expired":
      return (
        <span className="text-xs font-medium text-amber-400">Expiré</span>
      );
    case "quota_exceeded":
      return (
        <span className="text-xs font-medium text-rose-400">Quota atteint</span>
      );
  }
}

export function ProfileCard({
  profile,
  selected,
  busy,
  deviceBusyKey,
  onSelect,
  onToggleEnabled,
  onEdit,
  onExtend,
  onDelete,
  onToggleDeviceSuspend,
  onBlacklistDevice,
  onUnblacklistIp,
}: ProfileCardProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [devicesOpenOverride, setDevicesOpenOverride] = useState<boolean | null>(null);
  const showDevices = devicesOpenOverride ?? (selected && profile.devices.length > 0);

  const usagePercent =
    profile.dataLimitBytes && profile.dataLimitBytes > 0
      ? Math.min(100, (profile.bytesUsed / profile.dataLimitBytes) * 100)
      : null;

  const progressColor =
    usagePercent === null
      ? "bg-emerald-500"
      : usagePercent >= 95
        ? "bg-rose-500"
        : usagePercent >= 80
          ? "bg-amber-400"
          : "bg-emerald-500";

  return (
    <article
      data-testid={`profile-row-${profile.id}`}
      className={`p-5 sm:p-6 transition-colors ${
        selected ? "bg-[#151C28]" : "bg-transparent hover:bg-white/[0.02]"
      }`}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button
                type="button"
                onClick={() => onSelect(profile.id)}
                className="text-left text-base font-semibold tracking-tight text-white hover:text-emerald-300 focus-visible:outline-none focus-visible:underline cursor-pointer"
              >
                {profile.name}
              </button>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <StatusLabel profile={profile} />
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
              <span>
                Vitesse :{" "}
                <strong className="font-mono font-medium text-slate-200 tabular-nums">
                  {formatSpeedLimit(profile.maxSpeedMbps)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>
                Expiration :{" "}
                <strong
                  className={`font-medium ${
                    profile.status === "expired" ? "text-amber-300" : "text-slate-200"
                  }`}
                >
                  {formatExpirationDate(profile.expiresAt)}
                </strong>
                {profile.expiresAt && (
                  <span className="ml-1 text-slate-500">
                    ({formatExpirationRemaining(profile.expiresAt)})
                  </span>
                )}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelect(profile.id)}
            aria-label={`Afficher le QR Code et le lien de ${profile.name}`}
            aria-pressed={selected}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              selected
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07] hover:text-white"
            }`}
          >
            <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{selected ? "Config affichée" : "Voir config"}</span>
          </button>
        </div>

        {/* Consommation en Go */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span className="text-slate-400">
              Données utilisées :{" "}
              <strong className="font-mono font-medium text-slate-100 tabular-nums">
                {formatBytes(profile.bytesUsed)}
              </strong>{" "}
              <span className="text-slate-500">/</span>{" "}
              <span className="font-mono text-slate-300 tabular-nums">
                {formatQuotaGb(profile.dataLimitBytes)}
              </span>
            </span>

            <span className="text-slate-500">
              Dernière activité :{" "}
              <span className="text-slate-300">
                {formatLastActivity(profile.lastActiveAt, profile.isInUse)}
              </span>
            </span>
          </div>

          {usagePercent !== null && (
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]"
              role="progressbar"
              aria-label={`Quota utilisé pour ${profile.name}`}
              aria-valuenow={Math.round(usagePercent)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${progressColor}`}
                style={{ width: `${Math.max(usagePercent, profile.bytesUsed > 0 ? 2 : 0)}%` }}
              />
            </div>
          )}
        </div>

        {/* Actions directes du profil */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => onToggleEnabled(profile)}
              aria-label={
                profile.enabled
                  ? `Désactiver ${profile.name}`
                  : `Activer ${profile.name}`
              }
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                profile.enabled
                  ? "border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.08]"
                  : "border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
              }`}
            >
              <Power className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{profile.enabled ? "Désactiver" : "Activer"}</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => onExtend(profile)}
              aria-label={`Prolonger ${profile.name}`}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:bg-white/[0.08] cursor-pointer disabled:opacity-50"
            >
              <CalendarPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Prolonger</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => onEdit(profile)}
              aria-label={`Modifier ${profile.name}`}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:bg-white/[0.08] cursor-pointer disabled:opacity-50"
            >
              <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Modifier</span>
            </button>

            <button
              type="button"
              onClick={() => setDevicesOpenOverride(!showDevices)}
              aria-expanded={showDevices}
              aria-label={`Afficher les appareils de ${profile.name}`}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                profile.activeDevicesCount > 0
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                  : showDevices
                    ? "border-white/20 bg-white/[0.08] text-white"
                    : "border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.08]"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Appareils ({profile.devices.length})
              </span>
              {showDevices ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
            </button>
          </div>

          {confirmDelete ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmDelete(false);
                  onDelete(profile.id);
                }}
                aria-label={`Confirmer la suppression de ${profile.name}`}
                className="inline-flex min-h-[34px] items-center rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-rose-500 cursor-pointer disabled:opacity-50"
              >
                Confirmer
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="inline-flex min-h-[34px] items-center rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-slate-300 whitespace-nowrap shrink-0 transition-colors hover:bg-white/[0.06] cursor-pointer"
              >
                Annuler
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
              aria-label={`Supprimer ${profile.name}`}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/5 px-2.5 py-1.5 text-xs font-medium text-rose-300 whitespace-nowrap shrink-0 transition-colors hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Supprimer</span>
            </button>
          )}
        </div>

        {showDevices && (
          <DeviceListSection
            profileId={profile.id}
            profileName={profile.name}
            devices={profile.devices}
            busyKey={deviceBusyKey}
            onToggleSuspend={onToggleDeviceSuspend}
            onBlacklist={onBlacklistDevice}
            onUnblacklist={onUnblacklistIp}
          />
        )}
      </div>
    </article>
  );
}
