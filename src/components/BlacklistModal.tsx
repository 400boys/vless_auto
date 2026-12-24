import { useEffect, useState } from "react";
import { ShieldBan, Trash2, X } from "lucide-react";
import type { BlacklistedIpItem } from "../types/profile";
import { formatLastActivity } from "../utils/format";

interface BlacklistModalProps {
  entries: BlacklistedIpItem[];
  submitting: boolean;
  busyKey: string | null;
  serverError: string | null;
  onClose: () => void;
  onAdd: (payload: { ip: string; reason?: string }) => Promise<boolean>;
  onRemove: (ip: string) => void;
}

export function BlacklistModal({
  entries,
  submitting,
  busyKey,
  serverError,
  onClose,
  onAdd,
  onRemove,
}: BlacklistModalProps) {
  const [ipInput, setIpInput] = useState("");
  const [reasonInput, setReasonInput] = useState("");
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

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedIp = ipInput.trim();
    if (!trimmedIp) {
      setLocalError("Veuillez saisir une adresse IPv4 ou IPv6.");
      return;
    }
    setLocalError(null);
    const ok = await onAdd({
      ip: trimmedIp,
      reason: reasonInput.trim() || undefined,
    });
    if (ok) {
      setIpInput("");
      setReasonInput("");
    }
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
        aria-labelledby="blacklist-modal-title"
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/10 bg-[#11161F] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.07] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <ShieldBan className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
            <h2 id="blacklist-modal-title" className="text-base font-semibold text-white">
              Liste noire globale ({entries.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la liste noire"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          <p className="text-xs leading-relaxed text-slate-400">
            Toute adresse IP ajoutée ici est immédiatement déconnectée et bloquée sur tous les
            profils du serveur.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="blacklist-ip-input" className="block text-xs font-medium text-slate-300">
                  Adresse IP à bloquer
                </label>
                <input
                  id="blacklist-ip-input"
                  type="text"
                  value={ipInput}
                  onChange={(e) => setIpInput(e.target.value)}
                  placeholder="ex : 203.0.113.42"
                  className="w-full rounded-xl border border-white/10 bg-[#0A0D12] px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="blacklist-reason-input" className="block text-xs font-medium text-slate-300">
                  Motif (optionnel)
                </label>
                <input
                  id="blacklist-reason-input"
                  type="text"
                  maxLength={140}
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder="ex : Partage non autorisé"
                  className="w-full rounded-xl border border-white/10 bg-[#0A0D12] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {(localError || serverError) && (
              <p role="alert" className="text-xs font-medium text-rose-400">
                {localError || serverError}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[38px] rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500 cursor-pointer disabled:opacity-50"
              >
                {submitting ? "Blocage..." : "Ajouter à la liste noire"}
              </button>
            </div>
          </form>

          <div className="max-h-72 overflow-y-auto border-t border-white/[0.07] pt-3">
            {entries.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Aucune adresse IP blacklistée pour le moment.
              </p>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {entries.map((entry) => {
                  const isBusy = busyKey === `blacklist:${entry.ip}`;
                  return (
                    <li
                      key={entry.ip}
                      data-testid={`blacklist-row-${entry.ip}`}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono text-sm font-semibold text-white tabular-nums">
                            {entry.ip}
                          </span>
                          {entry.sourceProfileName && (
                            <>
                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className="text-xs text-slate-400">
                                depuis {entry.sourceProfileName}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                          <span>Bloqué : {formatLastActivity(entry.blacklistedAt, false)}</span>
                          {entry.reason && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-400">{entry.reason}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onRemove(entry.ip)}
                        aria-label={`Retirer ${entry.ip} de la liste noire`}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.08] cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Retirer</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
