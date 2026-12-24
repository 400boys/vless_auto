import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { ProfileItem } from "../types/profile";
import { formatExpirationDate } from "../utils/format";

interface ExtendProfileModalProps {
  profile: ProfileItem;
  submitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onConfirm: (days: number) => void;
}

const DAY_PRESETS = [7, 15, 30, 90, 365];

export function ExtendProfileModal({
  profile,
  submitting,
  serverError,
  onClose,
  onConfirm,
}: ExtendProfileModalProps) {
  const [days, setDays] = useState("30");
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

  const numericDays = Number(days);
  const validDays = Number.isFinite(numericDays) && numericDays >= 1 && numericDays <= 3650;

  const previewIso = (() => {
    if (!validDays) {
      return null;
    }
    const nowMs = Date.now();
    const currentMs = profile.expiresAt ? Date.parse(profile.expiresAt) : NaN;
    const baseMs = Number.isFinite(currentMs) && currentMs > nowMs ? currentMs : nowMs;
    return new Date(baseMs + Math.round(numericDays) * 24 * 60 * 60 * 1000).toISOString();
  })();

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!validDays) {
      setLocalError("Veuillez saisir une durée entre 1 et 3 650 jours.");
      return;
    }
    setLocalError(null);
    onConfirm(Math.round(numericDays));
  };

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
        aria-labelledby="extend-modal-title"
        className="w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#11161F] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.07] px-6 py-4">
          <h2 id="extend-modal-title" className="text-base font-semibold text-white">
            Prolonger {profile.name}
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

        <form onSubmit={handleSubmit} noValidate className="space-y-5 p-6">
          <p className="text-xs leading-relaxed text-slate-400">
            Expiration actuelle :{" "}
            <strong className="font-medium text-slate-200">
              {formatExpirationDate(profile.expiresAt)}
            </strong>
          </p>

          <div className="space-y-2.5">
            <label htmlFor="extend-days" className="block text-xs font-medium text-slate-300">
              Durée à ajouter (jours)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DAY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDays(String(preset))}
                  className={`rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors cursor-pointer ${
                    Number(days) === preset
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                      : "border-white/[0.08] bg-white/[0.02] text-slate-300 hover:bg-white/[0.06]"
                  }`}
                >
                  +{preset} j
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                id="extend-days"
                type="number"
                min="1"
                max="3650"
                step="1"
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0A0D12] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="text-xs text-slate-400 shrink-0">jours</span>
            </div>
          </div>

          {previewIso && (
            <div className="rounded-xl border border-white/[0.07] bg-[#0A0D12] px-4 py-3 text-xs text-slate-300">
              Nouvelle expiration :{" "}
              <strong className="font-semibold text-emerald-300">
                {formatExpirationDate(previewIso)}
              </strong>
            </div>
          )}

          {(localError || serverError) && (
            <p role="alert" className="text-xs font-medium text-rose-400">
              {localError || serverError}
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
              {submitting ? "Prolongation..." : "Prolonger"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
