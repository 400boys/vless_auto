import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { ExtendProfileModal } from "./components/ExtendProfileModal";
import { ProfileCard } from "./components/ProfileCard";
import { ProfileConfigInspector } from "./components/ProfileConfigInspector";
import { ProfileFormModal } from "./components/ProfileFormModal";
import type {
  ProfileConfigResponse,
  ProfileFormPayload,
  ProfileItem,
  ProfilesApiResponse,
} from "./types/profile";
import { copyTextToClipboard } from "./utils/clipboard";
import { formatBytes } from "./utils/format";

type FilterTab = "all" | "active" | "in_use" | "inactive";

export default function App() {
  const [profiles, setProfiles] = useState<ProfileItem[]>([]);
  const [host, setHost] = useState("");
  const [wsPath, setWsPath] = useState("/vless");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterTab>("all");

  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [loadingQr, setLoadingQr] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyProfileId, setBusyProfileId] = useState<string | null>(null);

  const [formModal, setFormModal] = useState<
    { open: false } | { open: true; mode: "create" } | { open: true; mode: "edit"; profile: ProfileItem }
  >({ open: false });
  const [extendTarget, setExtendTarget] = useState<ProfileItem | null>(null);
  const [modalSubmitting, setModalSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const fetchProfiles = useCallback(async (isInitial = false) => {
    if (isInitial) {
      setLoading(true);
    }
    try {
      const response = await fetch("/api/profiles", {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as ProfilesApiResponse;
      setProfiles(data.profiles);
      setHost(data.host);
      setWsPath(data.wsPath);
      setError(null);
      setSelectedId((prev) => {
        if (prev && data.profiles.some((p) => p.id === prev)) {
          return prev;
        }
        return data.profiles[0]?.id ?? null;
      });
    } catch {
      if (isInitial) {
        setError("Impossible de contacter le serveur VLESS.");
      }
    } finally {
      if (isInitial) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void fetchProfiles(true);
    const interval = window.setInterval(() => {
      void fetchProfiles(false);
    }, 3000);
    return () => {
      window.clearInterval(interval);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [fetchProfiles]);

  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedId) ?? null,
    [profiles, selectedId]
  );

  const selectedVlessLink = selectedProfile?.vlessLink ?? null;
  const currentQrDataUrl = selectedVlessLink ? qrMap[selectedVlessLink] ?? null : null;

  useEffect(() => {
    if (!selectedProfile || !selectedVlessLink || qrMap[selectedVlessLink]) {
      return;
    }

    let cancelled = false;
    setLoadingQr(true);

    fetch(`/api/profiles/${encodeURIComponent(selectedProfile.id)}/config`, {
      headers: { Accept: "application/json" },
    })
      .then((res) => (res.ok ? (res.json() as Promise<ProfileConfigResponse>) : null))
      .then((data) => {
        if (!cancelled && data?.qrCodeDataUrl) {
          setQrMap((prev) => ({ ...prev, [data.vlessLink]: data.qrCodeDataUrl }));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setLoadingQr(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedProfile, selectedVlessLink, qrMap]);

  const handleCopy = useCallback(async () => {
    if (!selectedProfile) {
      return;
    }
    const success = await copyTextToClipboard(selectedProfile.vlessLink);
    if (success) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 2400);
    }
  }, [selectedProfile]);

  const handleFormSubmit = async (payload: ProfileFormPayload) => {
    setModalSubmitting(true);
    setModalError(null);
    try {
      if (formModal.open && formModal.mode === "create") {
        const res = await fetch("/api/profiles", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as {
          profile?: ProfileItem;
          vlessLink?: string;
          qrCodeDataUrl?: string;
          message?: string;
        };
        if (!res.ok || !data.profile) {
          setModalError(data.message || "Impossible de créer le profil.");
          return;
        }
        if (data.vlessLink && data.qrCodeDataUrl) {
          setQrMap((prev) => ({ ...prev, [data.vlessLink!]: data.qrCodeDataUrl! }));
        }
        setProfiles((prev) => [...prev, data.profile!]);
        setSelectedId(data.profile.id);
        setFormModal({ open: false });
      } else if (formModal.open && formModal.mode === "edit") {
        const res = await fetch(`/api/profiles/${encodeURIComponent(formModal.profile.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as { profile?: ProfileItem; message?: string };
        if (!res.ok || !data.profile) {
          setModalError(data.message || "Impossible de modifier le profil.");
          return;
        }
        setProfiles((prev) =>
          prev.map((item) => (item.id === data.profile!.id ? data.profile! : item))
        );
        setFormModal({ open: false });
      }
    } catch {
      setModalError("Erreur réseau lors de l'enregistrement.");
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleToggleEnabled = async (profile: ProfileItem) => {
    setBusyProfileId(profile.id);
    try {
      const res = await fetch(`/api/profiles/${encodeURIComponent(profile.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !profile.enabled }),
      });
      if (res.ok) {
        const data = (await res.json()) as { profile: ProfileItem };
        setProfiles((prev) =>
          prev.map((item) => (item.id === data.profile.id ? data.profile : item))
        );
      }
    } finally {
      setBusyProfileId(null);
    }
  };

  const handleExtendConfirm = async (days: number) => {
    if (!extendTarget) {
      return;
    }
    setModalSubmitting(true);
    setModalError(null);
    try {
      const res = await fetch(`/api/profiles/${encodeURIComponent(extendTarget.id)}/extend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days }),
      });
      const data = (await res.json()) as { profile?: ProfileItem; message?: string };
      if (!res.ok || !data.profile) {
        setModalError(data.message || "Impossible de prolonger ce profil.");
        return;
      }
      setProfiles((prev) =>
        prev.map((item) => (item.id === data.profile!.id ? data.profile! : item))
      );
      setExtendTarget(null);
    } catch {
      setModalError("Erreur réseau lors de la prolongation.");
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyProfileId(id);
    try {
      const res = await fetch(`/api/profiles/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setProfiles((prev) => {
          const remaining = prev.filter((item) => item.id !== id);
          setSelectedId((curr) => (curr === id ? remaining[0]?.id ?? null : curr));
          return remaining;
        });
      }
    } finally {
      setBusyProfileId(null);
    }
  };

  const stats = useMemo(() => {
    let inUseCount = 0;
    let activeCount = 0;
    let totalBytes = 0;
    for (const p of profiles) {
      totalBytes += p.bytesUsed;
      if (p.isInUse) {
        inUseCount += 1;
      }
      if (p.status === "active" || p.status === "in_use") {
        activeCount += 1;
      }
    }
    return { total: profiles.length, inUseCount, activeCount, totalBytes };
  }, [profiles]);

  const filteredProfiles = useMemo(() => {
    switch (filter) {
      case "active":
        return profiles.filter((p) => p.status === "active" || p.status === "in_use");
      case "in_use":
        return profiles.filter((p) => p.isInUse);
      case "inactive":
        return profiles.filter(
          (p) => p.status === "disabled" || p.status === "expired" || p.status === "quota_exceeded"
        );
      default:
        return profiles;
    }
  }, [profiles, filter]);

  return (
    <div className="min-h-screen bg-[#0A0D12] text-slate-100">
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        {/* En-tête */}
        <header className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h1
                className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
                style={{ textWrap: "balance" }}
              >
                Serveur VLESS WebSocket
              </h1>
              {!error && !loading && (
                <div
                  data-testid="server-status-badge"
                  className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-400 whitespace-nowrap shrink-0"
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                  <span>Serveur actif</span>
                </div>
              )}
            </div>
            <p className="text-sm text-slate-400">
              Gérez vos profils VLESS, leurs limites de vitesse, quotas en Go et dates d&apos;expiration.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setModalError(null);
              setFormModal({ open: true, mode: "create" });
            }}
            className="inline-flex min-h-[44px] w-fit items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0D12] cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Nouveau profil</span>
          </button>
        </header>

        {/* Bandeau de synthèse compact */}
        {!loading && !error && (
          <dl className="mb-8 grid grid-cols-2 gap-6 border-y border-white/[0.08] py-5 sm:grid-cols-4">
            <div className="space-y-1">
              <dt className="text-xs text-slate-400">Profils configurés</dt>
              <dd className="font-mono text-2xl font-semibold text-white tabular-nums">
                {stats.total}
              </dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-slate-400">En cours d&apos;utilisation</dt>
              <dd
                className={`font-mono text-2xl font-semibold tabular-nums ${
                  stats.inUseCount > 0 ? "text-emerald-400" : "text-white"
                }`}
              >
                {stats.inUseCount}
              </dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-slate-400">Trafic total consommé</dt>
              <dd className="font-mono text-2xl font-semibold text-white tabular-nums">
                {formatBytes(stats.totalBytes)}
              </dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-slate-400">Profils autorisés</dt>
              <dd className="font-mono text-2xl font-semibold text-white tabular-nums">
                {stats.activeCount}
              </dd>
            </div>
          </dl>
        )}

        {loading ? (
          <div
            aria-busy="true"
            aria-label="Chargement des profils"
            className="grid grid-cols-1 gap-6 lg:grid-cols-12"
          >
            <div className="h-72 animate-pulse rounded-2xl border border-white/[0.08] bg-[#11161F] lg:col-span-7" />
            <div className="h-96 animate-pulse rounded-2xl border border-white/[0.08] bg-[#11161F] lg:col-span-5" />
          </div>
        ) : error ? (
          <section className="flex flex-col items-center justify-center gap-5 rounded-2xl border border-white/[0.08] bg-[#11161F] p-12 text-center">
            <p className="max-w-md text-sm text-rose-300">{error}</p>
            <button
              type="button"
              onClick={() => void fetchProfiles(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-slate-800 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-700 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Réessayer</span>
            </button>
          </section>
        ) : (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Liste des profils */}
            <section aria-label="Liste des profils VLESS" className="space-y-4 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Filtrer les profils"
                  className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#11161F] p-1"
                >
                  {(
                    [
                      { id: "all", label: `Tous (${profiles.length})` },
                      { id: "active", label: "Actifs" },
                      { id: "in_use", label: "En cours" },
                      { id: "inactive", label: "Inactifs" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={filter === tab.id}
                      onClick={() => setFilter(tab.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        filter === tab.id
                          ? "bg-slate-800 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11161F] divide-y divide-white/[0.07]">
                {filteredProfiles.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-4 px-6 py-12 text-center">
                    <p className="text-sm text-slate-400">
                      {profiles.length === 0
                        ? "Aucun profil configuré pour le moment."
                        : "Aucun profil ne correspond à ce filtre."}
                    </p>
                    {profiles.length === 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setModalError(null);
                          setFormModal({ open: true, mode: "create" });
                        }}
                        className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 cursor-pointer"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>Créer un premier profil</span>
                      </button>
                    )}
                  </div>
                ) : (
                  filteredProfiles.map((profile) => (
                    <ProfileCard
                      key={profile.id}
                      profile={profile}
                      selected={profile.id === selectedId}
                      busy={busyProfileId === profile.id}
                      onSelect={setSelectedId}
                      onToggleEnabled={(p) => void handleToggleEnabled(p)}
                      onEdit={(p) => {
                        setModalError(null);
                        setFormModal({ open: true, mode: "edit", profile: p });
                      }}
                      onExtend={(p) => {
                        setModalError(null);
                        setExtendTarget(p);
                      }}
                      onDelete={(id) => void handleDelete(id)}
                    />
                  ))
                )}
              </div>
            </section>

            {/* Panneau QR Code & lien VLESS du profil sélectionné */}
            <div className="lg:sticky lg:top-6 lg:col-span-5">
              <ProfileConfigInspector
                profile={selectedProfile}
                host={host}
                qrCodeDataUrl={currentQrDataUrl}
                loadingQr={loadingQr}
                copied={copied}
                onCopy={() => void handleCopy()}
              />
            </div>
          </div>
        )}

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-white/[0.06] pt-5 text-xs text-slate-500">
          <span>Protocole VLESS · WebSocket TLS · Port 443</span>
          <span>Chemin : {wsPath}</span>
        </footer>
      </main>

      {formModal.open && (
        <ProfileFormModal
          mode={formModal.mode}
          initialProfile={formModal.mode === "edit" ? formModal.profile : null}
          submitting={modalSubmitting}
          serverError={modalError}
          onClose={() => setFormModal({ open: false })}
          onSubmit={(payload) => void handleFormSubmit(payload)}
        />
      )}

      {extendTarget && (
        <ExtendProfileModal
          profile={extendTarget}
          submitting={modalSubmitting}
          serverError={modalError}
          onClose={() => setExtendTarget(null)}
          onConfirm={(days) => void handleExtendConfirm(days)}
        />
      )}
    </div>
  );
}
