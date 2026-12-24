import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { ProfileFormPayload, ProfileItem } from "../types/profile";
import { BYTES_PER_GB, formatBytes, toDateInputValue } from "../utils/format";

interface ProfileFormModalProps {
  mode: "create" | "edit";
  initialProfile?: ProfileItem | null;
  submitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (payload: ProfileFormPayload) => void;
}

const SPEED_PRESETS = [1, 2, 5, 10, 50];
const QUOTA_PRESETS = [5, 10, 25, 50, 100];
const EXPIRY_DAY_PRESETS = [7, 30, 90];

export function ProfileFormModal({
  mode,
  initialProfile,
  submitting,
  serverError,
  onClose,
  onSubmit,
}: ProfileFormModalProps) {
  const [name, setName] = useState(initialProfile?.name ?? "");

  const [speedLimited, setSpeedLimited] = useState(
    initialProfile ? initialProfile.maxSpeedMbps !== null : false
  );
  const [speedValue, setSpeedValue] = useState(
    initialProfile?.maxSpeedMbps != null ? String(initialProfile.maxSpeedMbps) : "2"
  );

  const [quotaLimited, setQuotaLimited] = useState(
    initialProfile ? initialProfile.dataLimitBytes !== null : false
  );
  const [quotaValue, setQuotaValue] = useState(
    initialProfile?.dataLimitBytes != null
      ? String(Math.round((initialProfile.dataLimitBytes / BYTES_PER_GB) * 100) / 100)
      : "10"
  );

  const [hasExpiration, setHasExpiration] = useState(
    initialProfile ? initialProfile.expiresAt !== null : false
  );
  const [expiryDate, setExpiryDate] = useState(() => {
    if (initialProfile?.expiresAt) {
      return toDateInputValue(initialProfile.expiresAt);
    }
    const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    return toDateInputValue(in30Days.toISOString());
  });

  const [resetUsage, setResetUsage] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const setExpiryFromToday = (days: number) => {
    setHasExpiration(true);
    const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    setExpiryDate(toDateInputValue(target.toISOString()));
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setLocalError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setLocalError("Veuillez saisir un nom pour ce profil.");
      return;
    }

    let maxSpeedMbps: number | null = null;
    if (speedLimited) {
      const parsedSpeed = Number(speedValue.replace(",", "."));
      if (!Number.isFinite(parsedSpeed) || parsedSpeed < 0.1 || parsedSpeed > 10000) {
        setLocalError("Veuillez indiquer une vitesse valide entre 0,1 et 10 000 Mb/s.");
        return;
      }
      maxSpeedMbps = parsedSpeed;
    }

    let dataLimitGb: number | null = null;
    if (quotaLimited) {
      const parsedQuota = Number(quotaValue.replace(",", "."));
      if (!Number.isFinite(parsedQuota) || parsedQuota < 0.01 || parsedQuota > 100000) {
        setLocalError("Veuillez indiquer un quota valide entre 0,01 et 100 000 Go.");
        return;
      }
      dataLimitGb = parsedQuota;
    }

    let expiresAt: string | null = null;
    if (hasExpiration) {
      if (!expiryDate) {
        setLocalError("Veuillez choisir une date d'expiration.");
        return;
      }
      // Fin de journée locale pour la date sélectionnée
      const [y, m, d] = expiryDate.split("-").map(Number);
      const endOfDay = new Date(y, m - 1, d, 23, 59, 59);
      if (Number.isNaN(endOfDay.getTime())) {
        setLocalError("Date d'expiration invalide.");
        return;
      }
      expiresAt = endOfDay.toISOString();
    }

    onSubmit({
      name: trimmedName,
      maxSpeedMbps,
      dataLimitGb,
      expiresAt,
      ...(mode === "edit" && resetUsage ? { resetUsage: true } : {}),
    });
  };

  const errorMessage = localError || serverError;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-modal-title"
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#11161F] shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] px-6 py-4">
          <h2 id="profile-modal-title" className="text-base font-semibold text-white">
            {mode === "create" ? "Créer un profil VLESS" : "Modifier le profil"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fenêtre"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-5 overflow-y-auto p-6">
          {/* Nom du profil */}
          <div className="space-y-1.5">
            <label htmlFor="profile-name" className="block text-xs font-medium text-slate-300">
              Nom du profil
            </label>
            <input
              id="profile-name"
              type="text"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex : Téléphone principal, Client 10 Go..."
              autoFocus
              className="w-full rounded-xl border border-white/10 bg-[#0A0D12] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* Vitesse maximale */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">Vitesse maximale</span>
              <div className="inline-flex rounded-lg bg-[#0A0D12] p-0.5 border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setSpeedLimited(false)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    !speedLimited
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Illimitée
                </button>
                <button
                  type="button"
                  onClick={() => setSpeedLimited(true)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    speedLimited
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Limitée (Mb/s)
                </button>
              </div>
            </div>

            {speedLimited && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    id="profile-speed"
                    aria-label="Vitesse maximale en Mb/s"
                    type="number"
                    step="any"
                    min="0.1"
                    max="10000"
                    value={speedValue}
                    onChange={(e) => setSpeedValue(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#0A0D12] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-emerald-500 focus:outline-none"
                  />
                  <span className="text-xs font-mono text-slate-400 shrink-0">Mb/s</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SPEED_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSpeedValue(String(preset))}
                      className={`rounded-lg border px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                        Number(speedValue) === preset
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                          : "border-white/[0.08] bg-white/[0.02] text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {preset} Mb/s
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Quota de données (Go) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">Quota de données</span>
              <div className="inline-flex rounded-lg bg-[#0A0D12] p-0.5 border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setQuotaLimited(false)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    !quotaLimited
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Illimité
                </button>
                <button
                  type="button"
                  onClick={() => setQuotaLimited(true)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    quotaLimited
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Limité (Go)
                </button>
              </div>
            </div>

            {quotaLimited && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    id="profile-quota"
                    aria-label="Quota maximal en Go"
                    type="number"
                    step="any"
                    min="0.01"
                    max="100000"
                    value={quotaValue}
                    onChange={(e) => setQuotaValue(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#0A0D12] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-emerald-500 focus:outline-none"
                  />
                  <span className="text-xs font-mono text-slate-400 shrink-0">Go</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUOTA_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQuotaValue(String(preset))}
                      className={`rounded-lg border px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                        Number(quotaValue) === preset
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                          : "border-white/[0.08] bg-white/[0.02] text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {preset} Go
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Date d'expiration */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">Date d&apos;expiration</span>
              <div className="inline-flex rounded-lg bg-[#0A0D12] p-0.5 border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setHasExpiration(false)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    !hasExpiration
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Sans expiration
                </button>
                <button
                  type="button"
                  onClick={() => setHasExpiration(true)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    hasExpiration
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Date définie
                </button>
              </div>
            </div>

            {hasExpiration && (
              <div className="space-y-2">
                <input
                  id="profile-expiry"
                  aria-label="Date d'expiration"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#0A0D12] px-3.5 py-2 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none [color-scheme:dark]"
                />
                <div className="flex flex-wrap gap-1.5">
                  {EXPIRY_DAY_PRESETS.map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setExpiryFromToday(days)}
                      className="rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1 text-xs text-slate-300 transition-colors hover:bg-white/[0.06] cursor-pointer"
                    >
                      +{days} jours
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Réinitialisation consommation en mode édition */}
          {mode === "edit" && initialProfile && initialProfile.bytesUsed > 0 && (
            <label className="flex items-center gap-2.5 rounded-xl border border-white/[0.07] bg-[#0A0D12] px-3.5 py-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={resetUsage}
                onChange={(e) => setResetUsage(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-500"
              />
              <span>
                Réinitialiser le compteur de données (actuellement{" "}
                <strong className="font-mono text-white">
                  {formatBytes(initialProfile.bytesUsed)}
                </strong>
                )
              </span>
            </label>
          )}

          {errorMessage && (
            <p role="alert" className="text-xs font-medium text-rose-400">
              {errorMessage}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-white/[0.07] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/[0.05] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
            >
              {submitting
                ? "Enregistrement..."
                : mode === "create"
                  ? "Créer le profil"
                  : "Enregistrer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
