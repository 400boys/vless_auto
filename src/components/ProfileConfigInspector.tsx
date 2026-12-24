import { Check, Copy } from "lucide-react";
import type { ProfileItem } from "../types/profile";
import {
  formatBytes,
  formatExpirationDate,
  formatQuotaGb,
  formatSpeedLimit,
} from "../utils/format";

interface ProfileConfigInspectorProps {
  profile: ProfileItem | null;
  host: string;
  qrCodeDataUrl: string | null;
  loadingQr: boolean;
  copied: boolean;
  onCopy: () => void;
}

export function ProfileConfigInspector({
  profile,
  host,
  qrCodeDataUrl,
  loadingQr,
  copied,
  onCopy,
}: ProfileConfigInspectorProps) {
  if (!profile) {
    return (
      <aside
        aria-label="Configuration du profil sélectionné"
        className="rounded-2xl border border-white/[0.08] bg-[#11161F] p-8 text-center"
      >
        <p className="text-sm text-slate-400">
          Sélectionnez ou créez un profil pour afficher son lien VLESS et son QR Code.
        </p>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Configuration du profil sélectionné"
      className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11161F]"
    >
      <div className="space-y-5 p-6">
        <div className="space-y-1">
          <h2 className="text-base font-semibold tracking-tight text-white">
            {profile.name}
          </h2>
          <p className="text-xs text-slate-400">
            Lien VLESS et QR Code prêts à importer dans v2rayNG, Hiddify ou V2Box.
          </p>
        </div>

        {/* QR Code centré sur fond blanc haute lisibilité */}
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.06] bg-[#0D1219] px-4 py-6">
          {loadingQr || !qrCodeDataUrl ? (
            <div
              aria-busy="true"
              className="h-[212px] w-[212px] animate-pulse rounded-2xl bg-slate-800"
            />
          ) : (
            <div className="rounded-2xl bg-white p-3.5 shadow-sm">
              <img
                src={qrCodeDataUrl}
                alt={`QR Code VLESS pour ${profile.name}`}
                width={200}
                height={200}
                className="block h-[196px] w-[196px]"
              />
            </div>
          )}
          <span className="text-xs text-slate-400">
            Scanner avec v2rayNG, Hiddify ou V2Box
          </span>
        </div>

        {/* Bloc URI VLESS */}
        <div
          data-testid="vless-link-block"
          className="rounded-xl border border-white/[0.08] bg-[#070A0E] p-3.5"
        >
          <code className="block max-h-28 select-all overflow-y-auto break-all font-mono text-xs leading-relaxed text-slate-200 tabular-nums">
            {profile.vlessLink}
          </code>
        </div>

        {/* Bouton principal Copier */}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onCopy}
            className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl px-5 py-3 text-sm font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#11161F] cursor-pointer ${
              copied
                ? "bg-emerald-500 text-slate-950"
                : "bg-emerald-600 text-white hover:bg-emerald-500 active:scale-[0.99]"
            }`}
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Copié !</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Copier la config</span>
              </>
            )}
          </button>

          <span role="status" aria-live="polite" className="sr-only">
            {copied ? "Configuration copiée dans le presse-papiers" : ""}
          </span>
        </div>

        {/* Avertissement contextuel uniquement sur l'URL privée d'aperçu ais-dev-* */}
        {host.startsWith("ais-dev-") && (
          <p className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200/90">
            L&apos;URL d&apos;aperçu privé (<span className="font-mono">ais-dev-…</span>) exige une session navigateur. Pour que vos clients VLESS externes se connectent et remontent leur trafic ici, utilisez l&apos;URL publique déployée.
          </p>
        )}

        {/* Détails techniques */}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-white/[0.07] pt-5 text-xs">
          <div className="space-y-0.5">
            <dt className="text-slate-500">Débit maximal</dt>
            <dd className="font-mono text-slate-200 tabular-nums">
              {formatSpeedLimit(profile.maxSpeedMbps)}
            </dd>
          </div>
          <div className="space-y-0.5">
            <dt className="text-slate-500">Consommation</dt>
            <dd className="font-mono text-slate-200 tabular-nums">
              {formatBytes(profile.bytesUsed)} / {formatQuotaGb(profile.dataLimitBytes)}
            </dd>
          </div>
          <div className="space-y-0.5">
            <dt className="text-slate-500">Expiration</dt>
            <dd className="text-slate-200">{formatExpirationDate(profile.expiresAt)}</dd>
          </div>
          <div className="min-w-0 space-y-0.5">
            <dt className="text-slate-500">Hôte</dt>
            <dd className="truncate font-mono text-slate-200 tabular-nums" title={host}>
              {host}
            </dd>
          </div>
          <div className="col-span-2 space-y-0.5">
            <dt className="text-slate-500">Identifiant UUID</dt>
            <dd className="break-all font-mono text-[11px] text-slate-300 tabular-nums">
              {profile.uuid}
            </dd>
          </div>
        </dl>
      </div>
    </aside>
  );
}
