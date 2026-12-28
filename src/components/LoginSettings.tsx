import {ArrowLeft, Loader2, Play, RefreshCw, Tv} from 'lucide-react';
import {useRef, useState, type FormEvent, type KeyboardEvent} from 'react';
import type {ExternalChannel, M3uPlaylistRecord} from '../data/program';
import {M3uManager, type XmltvEntry} from './M3uManager';

export interface ProviderConnectionStatus {
  connected: boolean;
  emailMasked?: string;
  statusCode?: number;
  message: string;
  channelCount: number;
}

interface LoginSettingsProps {
  sessionToken: string | null;
  onSessionToken: (token: string | null) => void;
  zattooStatus: ProviderConnectionStatus;
  onZattooUpdate: (
    status: ProviderConnectionStatus,
    channels: ExternalChannel[]
  ) => void;
  joynStatus: ProviderConnectionStatus;
  onJoynUpdate: (
    status: ProviderConnectionStatus,
    channels: ExternalChannel[]
  ) => void;
  fritzEnabled: boolean;
  onFritzEnabledChange: (enabled: boolean) => void;
  fritzStatus: ProviderConnectionStatus;
  onFritzUpdate: (
    status: ProviderConnectionStatus,
    channels: ExternalChannel[]
  ) => void;
  loadedChannels: ExternalChannel[];
  m3uPlaylists: M3uPlaylistRecord[];
  onAddM3uPlaylist: (record: M3uPlaylistRecord) => void;
  onUpdateM3uPlaylist: (id: string, patch: Partial<M3uPlaylistRecord>) => void;
  onDeleteM3uPlaylist: (id: string) => void;
  onApplyXmltvEpg: (programsByKey: Record<string, XmltvEntry>, message: string) => void;
  onOpenChannel: (channel: ExternalChannel) => void;
  onBack: () => void;
}

export function LoginSettings({
  sessionToken,
  onSessionToken,
  zattooStatus,
  onZattooUpdate,
  joynStatus,
  onJoynUpdate,
  fritzEnabled,
  onFritzEnabledChange,
  fritzStatus,
  onFritzUpdate,
  loadedChannels,
  m3uPlaylists,
  onAddM3uPlaylist,
  onUpdateM3uPlaylist,
  onDeleteM3uPlaylist,
  onApplyXmltvEpg,
  onOpenChannel,
  onBack,
}: LoginSettingsProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [zattooEmail, setZattooEmail] = useState('');
  const [zattooPassword, setZattooPassword] = useState('');
  const [zattooBusy, setZattooBusy] = useState(false);

  const [joynEmail, setJoynEmail] = useState('');
  const [joynPassword, setJoynPassword] = useState('');
  const [joynBusy, setJoynBusy] = useState(false);

  const [fritzBusy, setFritzBusy] = useState(false);

  // TV remote D-pad navigation: ArrowUp / ArrowDown cycles through focusable controls smoothly
  const handleDpadKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onBack();
      return;
    }

    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;

    const root = containerRef.current;
    if (!root) return;

    const active = document.activeElement as HTMLElement | null;
    if (active && active.tagName === 'TEXTAREA') return;

    const focusables = Array.from(
      root.querySelectorAll<HTMLElement>(
        'input:not([disabled]), button:not([disabled]), [tabindex="0"]'
      )
    ).filter((el) => el.offsetParent !== null);

    if (focusables.length === 0) return;

    const currentIndex = active ? focusables.indexOf(active) : -1;
    const nextIndex =
      e.key === 'ArrowDown'
        ? (currentIndex + 1) % focusables.length
        : (currentIndex - 1 + focusables.length) % focusables.length;

    e.preventDefault();
    focusables[nextIndex]?.focus();
  };

  const authHeaders = (): HeadersInit => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (sessionToken) {
      headers.Authorization = `Bearer ${sessionToken}`;
    }
    return headers;
  };

  const handleZattooLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (zattooBusy) return;
    setZattooBusy(true);
    try {
      const res = await fetch('/api/providers/zattoo/login', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          email: zattooEmail.trim(),
          password: zattooPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        statusCode?: number;
        sessionToken?: string;
        emailMasked?: string;
        channelCount?: number;
        channels?: ExternalChannel[];
        message?: string;
      };

      // Clear password from UI state immediately after sending
      setZattooPassword('');

      if (!res.ok || !data.ok) {
        onZattooUpdate(
          {
            connected: false,
            statusCode: data.statusCode ?? res.status,
            channelCount: 0,
            message:
              data.message ??
              `Zattoo-Anmeldung abgelehnt (HTTP ${data.statusCode ?? res.status}).`,
          },
          []
        );
        return;
      }

      if (data.sessionToken) {
        onSessionToken(data.sessionToken);
      }

      const channels = Array.isArray(data.channels) ? data.channels : [];
      onZattooUpdate(
        {
          connected: true,
          emailMasked: data.emailMasked,
          statusCode: data.statusCode ?? res.status,
          channelCount: channels.length,
          message:
            data.message ??
            `Angemeldet (${data.emailMasked ?? 'Konto'}). ${channels.length} Sender geladen.`,
        },
        channels
      );
    } catch {
      setZattooPassword('');
      onZattooUpdate(
        {
          connected: false,
          statusCode: 502,
          channelCount: 0,
          message:
            'Verbindung zum EntenTV-Server fehlgeschlagen (HTTP 502).',
        },
        []
      );
    } finally {
      setZattooBusy(false);
    }
  };

  const handleZattooLogout = async () => {
    setZattooBusy(true);
    try {
      await fetch('/api/providers/zattoo/logout', {
        method: 'POST',
        headers: authHeaders(),
      });
    } catch {
      // Clear local UI state even if server unreachable
    } finally {
      setZattooPassword('');
      onZattooUpdate(
        {
          connected: false,
          channelCount: 0,
          message: 'Abgemeldet.',
        },
        []
      );
      setZattooBusy(false);
    }
  };

  const handleJoynLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (joynBusy) return;
    setJoynBusy(true);
    try {
      const res = await fetch('/api/providers/joyn/login', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          email: joynEmail.trim(),
          password: joynPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        statusCode?: number;
        emailMasked?: string;
        channels?: ExternalChannel[];
        message?: string;
      };

      // Never keep password in React state
      setJoynPassword('');

      if (!res.ok || !data.ok) {
        onJoynUpdate(
          {
            connected: false,
            statusCode: data.statusCode ?? res.status,
            channelCount: 0,
            message:
              data.message ??
              `Joyn-Anmeldung abgelehnt (HTTP ${data.statusCode ?? res.status}).`,
          },
          []
        );
        return;
      }

      const channels = Array.isArray(data.channels) ? data.channels : [];
      onJoynUpdate(
        {
          connected: true,
          emailMasked: data.emailMasked,
          statusCode: data.statusCode ?? res.status,
          channelCount: channels.length,
          message: data.message ?? 'Mit Joyn verbunden.',
        },
        channels
      );
    } catch {
      setJoynPassword('');
      onJoynUpdate(
        {
          connected: false,
          statusCode: 502,
          channelCount: 0,
          message:
            'Verbindung zum EntenTV-Server fehlgeschlagen (HTTP 502).',
        },
        []
      );
    } finally {
      setJoynBusy(false);
    }
  };

  const handleJoynLogout = async () => {
    setJoynBusy(true);
    try {
      await fetch('/api/providers/joyn/logout', {
        method: 'POST',
        headers: authHeaders(),
      });
    } catch {
      // Ignore network errors during logout
    } finally {
      setJoynPassword('');
      onJoynUpdate(
        {
          connected: false,
          channelCount: 0,
          message: 'Abgemeldet.',
        },
        []
      );
      setJoynBusy(false);
    }
  };

  const handleFritzToggle = () => {
    const next = !fritzEnabled;
    onFritzEnabledChange(next);
    if (!next) {
      onFritzUpdate(
        {
          connected: false,
          channelCount: 0,
          message: 'Deaktiviert.',
        },
        []
      );
    } else {
      onFritzUpdate(
        {
          connected: false,
          channelCount: fritzStatus.channelCount,
          message: 'Aktiviert. Starte "Sender suchen", um die AVM-Senderliste zu prüfen.',
        },
        []
      );
    }
  };

  const handleFritzScan = async () => {
    if (!fritzEnabled || fritzBusy) return;
    setFritzBusy(true);
    try {
      const res = await fetch('/api/providers/fritzbox/scan', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        statusCode?: number;
        channels?: ExternalChannel[];
        message?: string;
      };

      const channels = Array.isArray(data.channels) ? data.channels : [];
      onFritzUpdate(
        {
          connected: Boolean(res.ok && data.ok && channels.length > 0),
          statusCode: data.statusCode ?? res.status,
          channelCount: channels.length,
          message:
            data.message ??
            (res.ok
              ? `${channels.length} Einträge aus der AVM-Liste geladen.`
              : `AVM-Senderliste nicht abrufbar (HTTP ${data.statusCode ?? res.status}).`),
        },
        channels
      );
    } catch {
      onFritzUpdate(
        {
          connected: false,
          statusCode: 502,
          channelCount: 0,
          message:
            'AVM-Senderliste konnte nicht abgerufen werden (HTTP 502).',
        },
        []
      );
    } finally {
      setFritzBusy(false);
    }
  };

  return (
    <section
      id="anmeldung"
      ref={containerRef}
      onKeyDown={handleDpadKeyDown}
      className="mx-auto max-w-[1360px] scroll-mt-20 px-6 py-16 lg:px-10"
    >
      <div className="flex flex-col gap-6 border-b border-white/10 pb-8 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-medium text-[#F2B705]">TV-Quellen</p>
          <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#E8EDF2] sm:text-4xl">
            Anmeldung
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#98A4B3]">
            Bedienbar per Touch und TV-Fernbedienung (Pfeiltasten auf/ab, Enter, Esc).
            Anmeldedaten werden direkt über den EntenTV-Server verarbeitet und nicht im Browser gespeichert.
          </p>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-12 w-fit cursor-pointer items-center gap-2 rounded-lg border border-white/14 px-5 py-2.5 text-sm font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/6 focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Zurück zu Live</span>
        </button>
      </div>

      {/* Platform notice: transparent about web/cloud vs native Android TV capabilities */}
      <div className="mt-8 rounded-xl border border-white/10 bg-[#13181E] p-5 text-sm leading-relaxed text-[#B2BCC8]">
        <p className="font-medium text-[#E8EDF2]">
          Laufzeithinweis (Web-Version vs. Android TV)
        </p>
        <p className="mt-1.5">
          In dieser Web-Anwendung sind weder Android Keystore noch eine native Media3-Multicast-DataSource
          (<span className="font-mono text-xs">rtp://QUELLE@GRUPPE:PORT</span> mit <span className="font-mono text-xs">MulticastLock</span>) verfügbar.
          Zattoo-Sitzungen werden nur flüchtig im Arbeitsspeicher des Servers gehalten.
          Auf einem echten Android-TV-Gerät mit FRITZ!Box-Heimnetz und echten Anbieterkonten konnte noch nicht getestet werden.
        </p>
      </div>

      <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-3">
        {/* 1. Zattoo */}
        <article id="provider-zattoo" className="scroll-mt-24 flex flex-col justify-between rounded-2xl bg-[#13181E] p-6">
          <div>
            <div className="flex items-center justify-between gap-4 border-b border-white/8 pb-4">
              <h3 className="font-display text-2xl font-semibold text-[#E8EDF2]">
                1. Zattoo
              </h3>
              <span
                className={`text-xs font-medium ${
                  zattooStatus.connected ? 'text-[#F2B705]' : 'text-[#98A4B3]'
                }`}
              >
                {zattooStatus.connected ? 'Verbunden' : 'Nicht angemeldet'}
              </span>
            </div>

            <form onSubmit={handleZattooLogin} className="mt-5 flex flex-col gap-4">
              <div>
                <label
                  htmlFor="zattoo-email"
                  className="mb-1.5 block text-xs font-medium text-[#98A4B3]"
                >
                  E-Mail
                </label>
                <input
                  id="zattoo-email"
                  type="email"
                  autoComplete="off"
                  required
                  value={zattooEmail}
                  onChange={(e) => setZattooEmail(e.target.value)}
                  disabled={zattooBusy || zattooStatus.connected}
                  placeholder="name@beispiel.de"
                  className="min-h-12 w-full rounded-lg border border-white/12 bg-[#0B0E11] px-4 text-sm text-[#E8EDF2] placeholder:text-[#667382] disabled:opacity-60 focus-visible:border-[#F2B705] focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="zattoo-password"
                  className="mb-1.5 block text-xs font-medium text-[#98A4B3]"
                >
                  Passwort
                </label>
                <input
                  id="zattoo-password"
                  type="password"
                  autoComplete="off"
                  required
                  value={zattooPassword}
                  onChange={(e) => setZattooPassword(e.target.value)}
                  disabled={zattooBusy || zattooStatus.connected}
                  placeholder="Passwort eingeben"
                  className="min-h-12 w-full rounded-lg border border-white/12 bg-[#0B0E11] px-4 text-sm text-[#E8EDF2] placeholder:text-[#667382] disabled:opacity-60 focus-visible:border-[#F2B705] focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
                />
              </div>

              <div className="mt-2 flex flex-wrap gap-3">
                {!zattooStatus.connected ? (
                  <button
                    type="submit"
                    disabled={zattooBusy}
                    className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#F2B705] px-5 py-2.5 text-sm font-semibold text-[#0B0E11] whitespace-nowrap transition-colors hover:bg-[#F7C733] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#FFF4CC] focus-visible:outline-none"
                  >
                    {zattooBusy && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    <span>Anmelden</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleZattooLogout}
                    disabled={zattooBusy}
                    className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/16 px-5 py-2.5 text-sm font-semibold text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/8 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
                  >
                    {zattooBusy && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    <span>Abmelden</span>
                  </button>
                )}
              </div>
            </form>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="mt-6 border-t border-white/8 pt-4 text-xs leading-relaxed text-[#98A4B3]"
          >
            <p className="font-medium text-[#E8EDF2]">Status</p>
            <p className="mt-1 break-words">{zattooStatus.message}</p>
            {typeof zattooStatus.statusCode === 'number' && (
              <p className="mt-1 font-mono text-[11px] tabular-nums text-[#98A4B3]">
                HTTP-Status: {zattooStatus.statusCode}
              </p>
            )}
          </div>
        </article>

        {/* 2. Joyn */}
        <article id="provider-joyn" className="scroll-mt-24 flex flex-col justify-between rounded-2xl bg-[#13181E] p-6">
          <div>
            <div className="flex items-center justify-between gap-4 border-b border-white/8 pb-4">
              <h3 className="font-display text-2xl font-semibold text-[#E8EDF2]">
                2. Joyn
              </h3>
              <span
                className={`text-xs font-medium ${
                  joynStatus.connected ? 'text-[#F2B705]' : 'text-[#98A4B3]'
                }`}
              >
                {joynStatus.connected ? 'Verbunden' : 'Nicht angemeldet'}
              </span>
            </div>

            <form onSubmit={handleJoynLogin} className="mt-5 flex flex-col gap-4">
              <div>
                <label
                  htmlFor="joyn-email"
                  className="mb-1.5 block text-xs font-medium text-[#98A4B3]"
                >
                  E-Mail
                </label>
                <input
                  id="joyn-email"
                  type="email"
                  autoComplete="off"
                  required
                  value={joynEmail}
                  onChange={(e) => setJoynEmail(e.target.value)}
                  disabled={joynBusy || joynStatus.connected}
                  placeholder="name@beispiel.de"
                  className="min-h-12 w-full rounded-lg border border-white/12 bg-[#0B0E11] px-4 text-sm text-[#E8EDF2] placeholder:text-[#667382] disabled:opacity-60 focus-visible:border-[#F2B705] focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="joyn-password"
                  className="mb-1.5 block text-xs font-medium text-[#98A4B3]"
                >
                  Passwort
                </label>
                <input
                  id="joyn-password"
                  type="password"
                  autoComplete="off"
                  required
                  value={joynPassword}
                  onChange={(e) => setJoynPassword(e.target.value)}
                  disabled={joynBusy || joynStatus.connected}
                  placeholder="Passwort eingeben"
                  className="min-h-12 w-full rounded-lg border border-white/12 bg-[#0B0E11] px-4 text-sm text-[#E8EDF2] placeholder:text-[#667382] disabled:opacity-60 focus-visible:border-[#F2B705] focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
                />
              </div>

              <div className="mt-2 flex flex-wrap gap-3">
                {!joynStatus.connected ? (
                  <button
                    type="submit"
                    disabled={joynBusy}
                    className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#F2B705] px-5 py-2.5 text-sm font-semibold text-[#0B0E11] whitespace-nowrap transition-colors hover:bg-[#F7C733] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#FFF4CC] focus-visible:outline-none"
                  >
                    {joynBusy && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    <span>Anmelden</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleJoynLogout}
                    disabled={joynBusy}
                    className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/16 px-5 py-2.5 text-sm font-semibold text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/8 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
                  >
                    {joynBusy && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    <span>Abmelden</span>
                  </button>
                )}
              </div>
            </form>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="mt-6 border-t border-white/8 pt-4 text-xs leading-relaxed text-[#98A4B3]"
          >
            <p className="font-medium text-[#E8EDF2]">Status</p>
            <p className="mt-1 break-words">{joynStatus.message}</p>
            {typeof joynStatus.statusCode === 'number' && (
              <p className="mt-1 font-mono text-[11px] tabular-nums text-[#98A4B3]">
                HTTP-Status: {joynStatus.statusCode}
              </p>
            )}
          </div>
        </article>

        {/* 3. FRITZ!Box Live TV */}
        <article id="provider-fritzbox" className="scroll-mt-24 flex flex-col justify-between rounded-2xl bg-[#13181E] p-6">
          <div>
            <div className="flex items-center justify-between gap-4 border-b border-white/8 pb-4">
              <h3 className="font-display text-2xl font-semibold text-[#E8EDF2]">
                3. FRITZ!Box Live TV
              </h3>
              <span
                className={`text-xs font-medium ${
                  fritzEnabled ? 'text-[#F2B705]' : 'text-[#98A4B3]'
                }`}
              >
                {fritzEnabled ? 'Ein' : 'Aus'}
              </span>
            </div>

            <div className="mt-5 flex flex-col gap-5">
              <p className="text-sm leading-relaxed text-[#B2BCC8]">
                Kein Passwort erforderlich. Verwendet die offizielle AVM-Senderliste
                (<span className="font-mono text-xs break-all">download.avm.de/tv/1/m3u/zdf.m3u</span>).
              </p>

              <div className="flex items-center justify-between gap-4 rounded-xl bg-[#0B0E11] px-4 py-3.5">
                <div className="flex items-center gap-3">
                  <Tv className="h-5 w-5 text-[#98A4B3]" aria-hidden="true" />
                  <span className="text-sm font-medium text-[#E8EDF2]">
                    FRITZ!Box Live TV
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={fritzEnabled}
                  aria-label="FRITZ!Box Live TV ein- oder ausschalten"
                  onClick={handleFritzToggle}
                  className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none ${
                    fritzEnabled ? 'bg-[#F2B705]' : 'bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-6 w-6 transform rounded-full bg-[#0B0E11] transition-transform ${
                      fritzEnabled ? 'translate-x-7' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <button
                type="button"
                onClick={handleFritzScan}
                disabled={!fritzEnabled || fritzBusy}
                className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#E8EDF2] px-5 py-2.5 text-sm font-semibold text-[#0B0E11] whitespace-nowrap transition-colors hover:bg-[#F2B705] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
              >
                {fritzBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Sender suchen</span>
              </button>
            </div>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="mt-6 border-t border-white/8 pt-4 text-xs leading-relaxed text-[#98A4B3]"
          >
            <p className="font-medium text-[#E8EDF2]">Status</p>
            <p className="mt-1 break-words">{fritzStatus.message}</p>
            {typeof fritzStatus.statusCode === 'number' && (
              <p className="mt-1 font-mono text-[11px] tabular-nums text-[#98A4B3]">
                HTTP-Status: {fritzStatus.statusCode}
              </p>
            )}
          </div>
        </article>
      </div>

      <div id="provider-m3u" className="scroll-mt-24">
        <M3uManager
          playlists={m3uPlaylists}
          onAddPlaylist={onAddM3uPlaylist}
          onUpdatePlaylist={onUpdateM3uPlaylist}
          onDeletePlaylist={onDeleteM3uPlaylist}
          onApplyXmltvEpg={onApplyXmltvEpg}
        />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <article className="rounded-2xl bg-[#13181E] p-6 text-xs leading-relaxed text-[#98A4B3]">
          <h3 className="font-display text-lg font-semibold text-[#E8EDF2]">
            5. ZDF Channels (zdf.de/live-tv)
          </h3>
          <p className="mt-2">
            Alle 18 ZDF Channels werden live aus <span className="font-mono text-[#E8EDF2]">https://www.zdf.de/live-tv</span> samt Logos geladen. Der Stream-Abruf läuft dynamisch über <span className="font-mono text-[#E8EDF2]">api.zdf.de/graphql</span> (<span className="font-mono">SortedUseCaseConfigurations</span> / <span className="font-mono">Clusterlist</span>) und <span className="font-mono text-[#E8EDF2]">PTMD</span>.
          </p>
          <p className="mt-2 text-[#B2BCC8]">
            Einschränkung: Vom Cloud-Server liefert <span className="font-mono">sortedUseCaseConfigurations</span> aktuell leere Cluster (<span className="font-mono">useCases: []</span>).
          </p>
        </article>

        <article className="rounded-2xl bg-[#13181E] p-6 text-xs leading-relaxed text-[#98A4B3]">
          <h3 className="font-display text-lg font-semibold text-[#E8EDF2]">
            6. Xiaomi TV+ (keine öffentliche API)
          </h3>
          <p className="mt-2">
            Beide Links aus Abschnitt 10 sind Presse-/Support-Seiten ohne API oder Stream-Adressen:
          </p>
          <p className="mt-1.5 break-all font-mono text-[11px] text-[#E8EDF2]">
            broadbandtvnews.com/2024/01/22/stingray-launches-fast-channels-in-europe-on-xiaomi-tv-with-thema/
          </p>
          <p className="mt-1 break-all font-mono text-[11px] text-[#E8EDF2]">
            mi.com/uk/support/article/KA-124775
          </p>
          <p className="mt-2 text-[#B2BCC8]">
            Status: HTTP 501 — erfordert Netzwerkmitschnitt der echten Xiaomi-TV+-App (Abschnitt 9).
          </p>
        </article>
      </div>

      {loadedChannels.length > 0 && (
        <div className="mt-12 border-t border-white/10 pt-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-[#F2B705]">Gefundene Sender</p>
              <h3 className="mt-1 font-display text-2xl font-semibold text-[#E8EDF2]">
                Geladene Senderliste ({loadedChannels.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="cursor-pointer rounded-lg border border-white/14 px-4 py-2 text-sm font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/6 focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
            >
              In Live-Übersicht anzeigen
            </button>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {loadedChannels.slice(0, 60).map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => onOpenChannel(ch)}
                className="flex min-h-16 cursor-pointer items-center justify-between gap-4 rounded-xl bg-[#13181E] px-4 py-3.5 text-left transition-colors hover:bg-[#192028] focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
              >
                <div className="min-w-0">
                  <p className="truncate font-display text-base font-semibold text-[#E8EDF2]">
                    {ch.title}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[#98A4B3]">
                    {ch.sourceName || ch.provider}
                    {ch.epgTitle ? ` · ${ch.epgTitle}` : ''}
                  </p>
                </div>
                <Play
                  className="h-4 w-4 shrink-0 text-[#F2B705]"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
          {loadedChannels.length > 60 && (
            <p className="mt-4 text-xs text-[#98A4B3]">
              Weitere {loadedChannels.length - 60} Sender findest du in der vollständigen Übersicht unter „Live“.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
