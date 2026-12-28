import {
  ChevronLeft,
  ChevronRight,
  Play,
  Radio,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {ChannelDirectory, type DecoderPrefs} from './components/ChannelDirectory';
import {Header, type NavSection} from './components/Header';
import {
  LoginSettings,
  type ProviderConnectionStatus,
} from './components/LoginSettings';
import {type XmltvEntry} from './components/M3uManager';
import {VideoPlayerModal} from './components/VideoPlayerModal';
import {
  type ExternalChannel,
  type M3uPlaylistRecord,
  type ShowItem,
} from './data/program';

const STORAGE_KEYS = {
  channelFavorites: 'ententv_channel_favorites_v1',
  channelHidden: 'ententv_channel_hidden_v1',
  channelOrder: 'ententv_channel_order_v1',
  m3uPlaylists: 'ententv_m3u_playlists_v1',
  decoderPrefs: 'ententv_decoder_prefs_v1',
} as const;

function normalizeChannelKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(hd|sd|uhd|de|germany|austria|swiss)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('live');
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [externalPlayback, setExternalPlayback] = useState<{
    show: ShowItem;
    streamUrl: string | null;
    streamError: string | null;
  } | null>(null);

  // Provider session state (held strictly in JS memory, never in localStorage)
  const [providerSessionToken, setProviderSessionToken] = useState<string | null>(
    null
  );
  const [zattooStatus, setZattooStatus] = useState<ProviderConnectionStatus>({
    connected: false,
    channelCount: 0,
    message: 'Nicht angemeldet.',
  });
  const [zattooChannels, setZattooChannels] = useState<ExternalChannel[]>([]);
  const [joynStatus, setJoynStatus] = useState<ProviderConnectionStatus>({
    connected: false,
    channelCount: 0,
    message: 'Nicht angemeldet.',
  });
  const [joynChannels, setJoynChannels] = useState<ExternalChannel[]>([]);
  const [fritzEnabled, setFritzEnabled] = useState(false);
  const [fritzStatus, setFritzStatus] = useState<ProviderConnectionStatus>({
    connected: false,
    channelCount: 0,
    message: 'Deaktiviert.',
  });
  const [fritzChannels, setFritzChannels] = useState<ExternalChannel[]>([]);
  const [ardZdfChannels, setArdZdfChannels] = useState<ExternalChannel[]>([]);
  const [ardZdfLoading, setArdZdfLoading] = useState(false);
  const [ardZdfMessage, setArdZdfMessage] = useState('');
  const [zdfChannels, setZdfChannels] = useState<ExternalChannel[]>([]);
  const [zdfChannelsLoading, setZdfChannelsLoading] = useState(false);
  const [zdfChannelsMessage, setZdfChannelsMessage] = useState('');
  const [plutoChannels, setPlutoChannels] = useState<ExternalChannel[]>([]);
  const [plutoLoading, setPlutoLoading] = useState(false);
  const [plutoMessage, setPlutoMessage] = useState('');

  const [m3uPlaylists, setM3uPlaylists] = useState<M3uPlaylistRecord[]>(() =>
    readStorage<M3uPlaylistRecord[]>(STORAGE_KEYS.m3uPlaylists, [])
  );
  const [channelFavorites, setChannelFavorites] = useState<string[]>(() =>
    readStorage<string[]>(STORAGE_KEYS.channelFavorites, [])
  );
  const [channelHidden, setChannelHidden] = useState<string[]>(() =>
    readStorage<string[]>(STORAGE_KEYS.channelHidden, [])
  );
  const [channelOrder, setChannelOrder] = useState<string[]>(() =>
    readStorage<string[]>(STORAGE_KEYS.channelOrder, [])
  );
  const [decoderPrefs, setDecoderPrefs] = useState<DecoderPrefs>(() =>
    readStorage<DecoderPrefs>(STORAGE_KEYS.decoderPrefs, {
      globalVideo: false,
      globalAudio: false,
      perChannel: {},
    })
  );
  const [xmltvMap, setXmltvMap] = useState<Record<string, XmltvEntry>>({});
  const [epgMessage, setEpgMessage] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.m3uPlaylists, JSON.stringify(m3uPlaylists));
    } catch {
      // Ignore storage quota errors
    }
  }, [m3uPlaylists]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.channelFavorites, JSON.stringify(channelFavorites));
    } catch {
      // Ignore storage quota errors
    }
  }, [channelFavorites]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.channelHidden, JSON.stringify(channelHidden));
    } catch {
      // Ignore storage quota errors
    }
  }, [channelHidden]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.channelOrder, JSON.stringify(channelOrder));
    } catch {
      // Ignore storage quota errors
    }
  }, [channelOrder]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.decoderPrefs, JSON.stringify(decoderPrefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [decoderPrefs]);

  const loadArdZdfChannels = useCallback(async () => {
    setArdZdfLoading(true);
    try {
      const res = await fetch('/api/providers/ardzdf/channels');
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        channels?: ExternalChannel[];
        message?: string;
      };
      const list = Array.isArray(data.channels) ? data.channels : [];
      setArdZdfChannels(list);
      setArdZdfMessage(data.message || `${list.length} ARD/ZDF-Streams geladen.`);
    } catch {
      setArdZdfMessage('ARD/ZDF-Abruf fehlgeschlagen.');
    } finally {
      setArdZdfLoading(false);
    }
  }, []);

  const loadPlutoChannels = useCallback(async () => {
    setPlutoLoading(true);
    try {
      const res = await fetch('/api/providers/pluto/channels');
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        channels?: ExternalChannel[];
        message?: string;
      };
      const list = Array.isArray(data.channels) ? data.channels : [];
      setPlutoChannels(list);
      setPlutoMessage(data.message || `${list.length} Pluto-TV-Sender geladen.`);
    } catch {
      setPlutoMessage('Pluto-TV-Abruf fehlgeschlagen.');
    } finally {
      setPlutoLoading(false);
    }
  }, []);

  const loadZdfChannels = useCallback(async () => {
    setZdfChannelsLoading(true);
    try {
      const res = await fetch('/api/providers/zdfchannels/channels');
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        channels?: ExternalChannel[];
        message?: string;
      };
      const list = Array.isArray(data.channels) ? data.channels : [];
      setZdfChannels(list);
      setZdfChannelsMessage(data.message || `${list.length} ZDF Channels geladen.`);
    } catch {
      setZdfChannelsMessage('ZDF-Channels-Abruf fehlgeschlagen.');
    } finally {
      setZdfChannelsLoading(false);
    }
  }, []);

  // Automatically load open sources (ARD/ZDF + ZDF Channels + Pluto TV) on startup
  useEffect(() => {
    loadArdZdfChannels();
    loadZdfChannels();
    loadPlutoChannels();
  }, [loadArdZdfChannels, loadZdfChannels, loadPlutoChannels]);

  // Periodic auto-refresh for M3U playlists with refreshIntervalMinutes > 0
  useEffect(() => {
    const dueTimers: number[] = [];
    for (const pl of m3uPlaylists) {
      if (!pl.enabled || pl.sourceType !== 'url' || !pl.url) continue;
      const mins = pl.refreshIntervalMinutes ?? 0;
      if (mins <= 0) continue;
      const timer = window.setInterval(async () => {
        try {
          const res = await fetch('/api/providers/m3u/fetch', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({name: pl.name, url: pl.url}),
          });
          const data = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            xmltvUrl?: string;
            channels?: ExternalChannel[];
          };
          if (!res.ok || !data.ok) return;
          const channels = (data.channels ?? []).map((ch, idx) => ({
            ...ch,
            id: `m3u-${pl.id}-${idx + 1}`,
            sourceName: pl.name,
          }));
          setM3uPlaylists((prev) =>
            prev.map((item) =>
              item.id === pl.id
                ? {
                    ...item,
                    channels,
                    xmltvUrl: item.xmltvUrl || data.xmltvUrl,
                    lastUpdated: new Date().toLocaleTimeString('de-DE', {
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  }
                : item
            )
          );
        } catch {
          // Skip transient refresh failure
        }
      }, mins * 60_000);
      dueTimers.push(timer);
    }
    return () => dueTimers.forEach((t) => window.clearInterval(t));
  }, [m3uPlaylists]);

  const handleApplyXmltvEpg = useCallback(
    (programsByKey: Record<string, XmltvEntry>, message: string) => {
      setXmltvMap((prev) => ({...prev, ...programsByKey}));
      setEpgMessage(message);
    },
    []
  );

  const externalChannels = useMemo(() => {
    const custom = m3uPlaylists
      .filter((p) => p.enabled)
      .flatMap((p) => p.channels);
    const combined = [
      ...ardZdfChannels,
      ...zdfChannels,
      ...plutoChannels,
      ...fritzChannels,
      ...zattooChannels,
      ...joynChannels,
      ...custom,
    ];

    // LogoLookup: fill missing logos (e.g. FRITZ!Box / M3U) from loaded reference sources
    const logoByNorm = new Map<string, string>();
    for (const ch of combined) {
      if (ch.logoUrl) {
        const k = normalizeChannelKey(ch.title);
        if (k && !logoByNorm.has(k)) logoByNorm.set(k, ch.logoUrl);
      }
    }

    return combined.map((ch) => {
      const k = normalizeChannelKey(ch.title);
      const logoUrl = ch.logoUrl || logoByNorm.get(k);
      const epg =
        xmltvMap[ch.cid.toLowerCase()] ??
        xmltvMap[`n:${k}`];
      if (!epg) {
        return logoUrl !== ch.logoUrl ? {...ch, logoUrl} : ch;
      }
      return {
        ...ch,
        logoUrl,
        epgTitle: ch.epgTitle && !ch.isMulticast ? ch.epgTitle : epg.title,
        epgDescription: ch.epgDescription || epg.description,
        epgTimeRange: ch.epgTimeRange || epg.range,
        epgStartMs: ch.epgStartMs || epg.startMs,
        epgEndMs: ch.epgEndMs || epg.endMs,
        epgNextTitle: ch.epgNextTitle || epg.nextTitle,
      };
    });
  }, [ardZdfChannels, zdfChannels, plutoChannels, fritzChannels, zattooChannels, joynChannels, m3uPlaylists, xmltvMap]);

  // Real active Live-TV channel (never falls back to dummy Kanal 1 / Kanal 2)
  const activeChannel = useMemo(() => {
    if (externalChannels.length === 0) return null;
    if (activeChannelId) {
      const found = externalChannels.find((ch) => ch.id === activeChannelId);
      if (found) return found;
    }
    return externalChannels[0];
  }, [externalChannels, activeChannelId]);

  const activeChannelIndex = useMemo(() => {
    if (!activeChannel) return -1;
    return externalChannels.findIndex((ch) => ch.id === activeChannel.id);
  }, [externalChannels, activeChannel]);

  const activeChannelProgress = useMemo(() => {
    if (!activeChannel?.epgStartMs || !activeChannel?.epgEndMs) return null;
    if (activeChannel.epgEndMs <= activeChannel.epgStartMs) return null;
    const now = Date.now();
    const progress = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          ((now - activeChannel.epgStartMs) /
            (activeChannel.epgEndMs - activeChannel.epgStartMs)) *
            100
        )
      )
    );
    const remainingMin = Math.max(0, Math.round((activeChannel.epgEndMs - now) / 60000));
    return {progress, remainingMin};
  }, [activeChannel]);

  const handleToggleChannelFavorite = useCallback((channelId: string) => {
    setChannelFavorites((prev) =>
      prev.includes(channelId)
        ? prev.filter((id) => id !== channelId)
        : [...prev, channelId]
    );
  }, []);

  const handleToggleChannelHidden = useCallback((channelId: string) => {
    setChannelHidden((prev) =>
      prev.includes(channelId)
        ? prev.filter((id) => id !== channelId)
        : [...prev, channelId]
    );
  }, []);

  const handleMoveChannel = useCallback(
    (channelId: string, direction: 'up' | 'down', visibleOrderedIds: string[]) => {
      const idx = visibleOrderedIds.indexOf(channelId);
      if (idx < 0) return;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= visibleOrderedIds.length) return;
      const nextOrder = [...visibleOrderedIds];
      const temp = nextOrder[idx];
      nextOrder[idx] = nextOrder[targetIdx];
      nextOrder[targetIdx] = temp;
      setChannelOrder(nextOrder);
    },
    []
  );

  const handleOpenExternalChannel = async (channel: ExternalChannel) => {
    setActiveChannelId(channel.id);

    const providerLabel =
      channel.sourceName ||
      (channel.provider === 'zattoo'
        ? 'Zattoo'
        : channel.provider === 'joyn'
          ? 'Joyn'
          : channel.provider === 'pluto'
            ? 'Pluto TV'
            : channel.provider === 'ardzdf'
              ? 'ARD & ZDF'
              : channel.provider === 'zdfchannels'
                ? 'ZDF Channels'
                : channel.provider === 'm3u'
                  ? 'Eigene M3U'
                  : 'FRITZ!Box Live TV');

    const synopsisParts = [
      channel.epgTitle ? `${channel.epgTitle}${channel.epgTimeRange ? ` (${channel.epgTimeRange})` : ''}` : '',
      channel.epgDescription ?? '',
      channel.epgNextTitle ? `Danach: ${channel.epgNextTitle}` : '',
    ].filter(Boolean);

    const tempShow: ShowItem = {
      id: channel.id,
      title: channel.title,
      subtitle: channel.epgTitle ?? providerLabel,
      category: 'Live-Cams',
      year: new Date().getFullYear(),
      ageRating: 'FSK 0',
      durationLabel: 'Live',
      durationSec: 3600,
      image: channel.logoUrl,
      editorialArt: 'waves',
      synopsis: synopsisParts.length > 0 ? synopsisParts.join(' · ') : `Sender über ${providerLabel}.`,
      location: providerLabel,
      director: providerLabel,
      isLive: true,
      audioProfile: 'pond',
      episodes: [
        {
          id: `${channel.id}-live`,
          number: 1,
          title: channel.epgTitle ?? 'Live-Sendung',
          durationSec: 3600,
          durationLabel: 'Live',
          synopsis: synopsisParts.length > 0 ? synopsisParts.join(' · ') : `Live-Kanal über ${providerLabel}.`,
        },
      ],
    };

    if (channel.provider === 'zdfchannels') {
      setExternalPlayback({
        show: tempShow,
        streamUrl: null,
        streamError: 'Stream wird über ZDF GraphQL/PTMD angefragt...',
      });
      try {
        const res = await fetch('/api/providers/zdfchannels/watch', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({channelId: channel.cid}),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          streamUrl?: string;
          message?: string;
        };
        if (!res.ok || !data.ok || !data.streamUrl) {
          setExternalPlayback({
            show: tempShow,
            streamUrl: null,
            streamError:
              data.message ??
              'ZDF Channels lieferte von diesem Server keine Stream-URL.',
          });
          return;
        }
        setExternalPlayback({
          show: tempShow,
          streamUrl: data.streamUrl,
          streamError: null,
        });
      } catch {
        setExternalPlayback({
          show: tempShow,
          streamUrl: null,
          streamError: 'Verbindung zum EntenTV-Server fehlgeschlagen (HTTP 502).',
        });
      }
      return;
    }

    if (channel.provider === 'fritzbox') {
      setExternalPlayback({
        show: tempShow,
        streamUrl: null,
        streamError: channel.isMulticast
          ? `RTP-Multicast (${channel.streamUrl}) kann im Webbrowser nicht abgespielt werden. Dafür ist die native Android-App mit eigener Media3-DataSource, MulticastLock und Zugriff auf das FRITZ!Box-Heimnetz erforderlich.`
          : 'Direkte Wiedergabe dieses FRITZ!Box-Eintrags ist in der Web-Version nicht verfügbar.',
      });
      return;
    }

    if (channel.provider === 'zattoo') {
      setExternalPlayback({
        show: tempShow,
        streamUrl: null,
        streamError: 'Stream wird bei Zattoo angefragt...',
      });
      try {
        const res = await fetch('/api/providers/zattoo/watch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(providerSessionToken
              ? {Authorization: `Bearer ${providerSessionToken}`}
              : {}),
          },
          body: JSON.stringify({cid: channel.cid}),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          streamUrl?: string;
          statusCode?: number;
          message?: string;
        };
        if (!res.ok || !data.ok || !data.streamUrl) {
          setExternalPlayback({
            show: tempShow,
            streamUrl: null,
            streamError:
              data.message ??
              `Zattoo-Stream nicht verfügbar (HTTP ${data.statusCode ?? res.status}).`,
          });
          return;
        }
        setExternalPlayback({
          show: tempShow,
          streamUrl: data.streamUrl,
          streamError: null,
        });
      } catch {
        setExternalPlayback({
          show: tempShow,
          streamUrl: null,
          streamError: 'Verbindung zum EntenTV-Server fehlgeschlagen (HTTP 502).',
        });
      }
      return;
    }

    setExternalPlayback({
      show: tempShow,
      streamUrl: channel.streamUrl ?? null,
      streamError: channel.streamUrl
        ? null
        : 'Für diesen Sender liegt keine Stream-URL vor.',
    });
  };

  const handleStepChannel = (delta: number) => {
    if (externalChannels.length === 0) return;
    const base = activeChannelIndex >= 0 ? activeChannelIndex : 0;
    const nextIdx = (base + delta + externalChannels.length) % externalChannels.length;
    setActiveChannelId(externalChannels[nextIdx].id);
  };

  const handleNavigate = (
    section: NavSection,
    focusProvider?: 'zattoo' | 'joyn' | 'fritzbox' | 'm3u'
  ) => {
    setActiveNav(section);
    if (section === 'anmeldung' && focusProvider) {
      window.setTimeout(() => {
        const el = document.getElementById(`provider-${focusProvider}`);
        if (el) {
          el.scrollIntoView({behavior: 'smooth', block: 'start'});
        } else {
          window.scrollTo({top: 0, behavior: 'smooth'});
        }
      }, 60);
      return;
    }
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  const isActiveFav = activeChannel ? channelFavorites.includes(activeChannel.id) : false;

  return (
    <div id="top" className="min-h-screen bg-[#0B0E11] text-[#E8EDF2]">
      <Header
        activeSection={activeNav}
        onNavigate={(section) => handleNavigate(section)}
        onWatchNow={() => {
          if (activeChannel) {
            handleOpenExternalChannel(activeChannel);
          } else {
            handleNavigate('anmeldung', 'zattoo');
          }
        }}
      />

      <main>
        {activeNav === 'anmeldung' ? (
          <LoginSettings
            sessionToken={providerSessionToken}
            onSessionToken={setProviderSessionToken}
            zattooStatus={zattooStatus}
            onZattooUpdate={(status, channels) => {
              setZattooStatus(status);
              setZattooChannels(channels);
            }}
            joynStatus={joynStatus}
            onJoynUpdate={(status, channels) => {
              setJoynStatus(status);
              setJoynChannels(channels);
            }}
            fritzEnabled={fritzEnabled}
            onFritzEnabledChange={setFritzEnabled}
            fritzStatus={fritzStatus}
            onFritzUpdate={(status, channels) => {
              setFritzStatus(status);
              setFritzChannels(channels);
            }}
            loadedChannels={externalChannels}
            m3uPlaylists={m3uPlaylists}
            onAddM3uPlaylist={(record) => setM3uPlaylists((prev) => [...prev, record])}
            onUpdateM3uPlaylist={(id, patch) =>
              setM3uPlaylists((prev) =>
                prev.map((pl) => (pl.id === id ? {...pl, ...patch} : pl))
              )
            }
            onDeleteM3uPlaylist={(id) =>
              setM3uPlaylists((prev) => prev.filter((pl) => pl.id !== id))
            }
            onApplyXmltvEpg={handleApplyXmltvEpg}
            onOpenChannel={handleOpenExternalChannel}
            onBack={() => handleNavigate('live')}
          />
        ) : (
          <section
            id="live"
            className="mx-auto max-w-[1360px] px-6 pt-8 pb-20 lg:px-10"
          >
            {/* Compact Real Live-TV Stage (replaces dummy Kanal 1 / Kanal 2) */}
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-sm font-medium text-[#F2B705]">Live-Fernsehen</p>
                <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[#E8EDF2] sm:text-4xl">
                  Jetzt auf EntenTV
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={externalChannels.length === 0}
                  onClick={() => handleStepChannel(-1)}
                  aria-label="Vorheriger Sender"
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-lg border border-white/12 px-3 py-2 text-xs font-medium text-[#E8EDF2] hover:bg-white/6 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Zurück</span>
                </button>
                <span className="px-2 font-mono text-xs text-[#98A4B3] tabular-nums">
                  {activeChannelIndex >= 0
                    ? `${activeChannelIndex + 1} / ${externalChannels.length}`
                    : '0 / 0'}
                </span>
                <button
                  type="button"
                  disabled={externalChannels.length === 0}
                  onClick={() => handleStepChannel(1)}
                  aria-label="Nächster Sender"
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-lg border border-white/12 px-3 py-2 text-xs font-medium text-[#E8EDF2] hover:bg-white/6 disabled:opacity-40"
                >
                  <span>Weiter</span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {activeChannel ? (
              <div className="mt-6 flex flex-col gap-6 rounded-2xl bg-[#13181E] p-5 sm:p-6 md:flex-row md:items-center md:justify-between">
                <div className="flex min-w-0 items-center gap-5">
                  <div className="flex h-20 w-28 shrink-0 items-center justify-center rounded-xl bg-[#0B0E11] p-2.5">
                    {activeChannel.logoUrl ? (
                      <img
                        src={activeChannel.logoUrl}
                        alt={activeChannel.title}
                        referrerPolicy="no-referrer"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <Radio className="h-7 w-7 text-[#F2B705]" aria-hidden="true" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#98A4B3]">
                      {activeChannel.sourceName || activeChannel.provider}
                      {activeChannel.group ? ` · ${activeChannel.group}` : ''}
                    </p>
                    <h2 className="mt-1 truncate font-display text-2xl font-semibold text-[#E8EDF2] sm:text-3xl">
                      {activeChannel.title}
                    </h2>
                    <p className="mt-1 truncate text-sm text-[#B2BCC8]">
                      {activeChannel.epgTitle || 'Live-Sender'}
                      {activeChannel.epgTimeRange ? ` · ${activeChannel.epgTimeRange}` : ''}
                      {activeChannelProgress ? ` · noch ${activeChannelProgress.remainingMin} Min.` : ''}
                    </p>
                    {activeChannelProgress && (
                      <div className="mt-2 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-[#F2B705]"
                          style={{width: `${activeChannelProgress.progress}%`}}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleOpenExternalChannel(activeChannel)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-[#F2B705] px-5 py-2.5 text-sm font-semibold text-[#0B0E11] whitespace-nowrap transition-colors hover:bg-[#F7C733]"
                  >
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>Live einschalten</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigate('anmeldung', 'zattoo')}
                    className="min-h-11 cursor-pointer rounded-lg border border-white/12 px-4 py-2.5 text-sm font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/6"
                  >
                    Zattoo / Quellen
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-6 rounded-2xl bg-[#13181E] p-6 text-sm text-[#B2BCC8]">
                {ardZdfLoading || zdfChannelsLoading || plutoLoading
                  ? 'Live-Sender werden geladen (ARD/ZDF, ZDF Channels, Pluto TV)...'
                  : 'Noch keine Live-Sender geladen. Klicke unten auf ARD/ZDF laden, Pluto TV laden oder richte Zattoo / Eigene M3U ein.'}
              </div>
            )}

            <ChannelDirectory
              channels={externalChannels}
              activeChannelId={activeChannel?.id ?? null}
              favorites={channelFavorites}
              hiddenIds={channelHidden}
              orderIds={channelOrder}
              decoderPrefs={decoderPrefs}
              zattooConnected={zattooStatus.connected}
              fritzEnabled={fritzEnabled}
              loadingArdZdf={ardZdfLoading}
              loadingZdfChannels={zdfChannelsLoading}
              loadingPluto={plutoLoading}
              ardZdfMessage={ardZdfMessage}
              zdfChannelsMessage={zdfChannelsMessage}
              plutoMessage={plutoMessage}
              epgMessage={epgMessage}
              onRefreshArdZdf={loadArdZdfChannels}
              onRefreshZdfChannels={loadZdfChannels}
              onRefreshPluto={loadPlutoChannels}
              onToggleFavorite={handleToggleChannelFavorite}
              onToggleHidden={handleToggleChannelHidden}
              onMoveChannel={handleMoveChannel}
              onUpdateDecoderPrefs={setDecoderPrefs}
              onOpenChannel={handleOpenExternalChannel}
              onOpenAnmeldung={(focus) => handleNavigate('anmeldung', focus)}
            />
          </section>
        )}
      </main>

      <footer className="border-t border-white/8">
        <div className="mx-auto flex max-w-[1360px] flex-col items-start justify-between gap-4 px-6 py-8 sm:flex-row sm:items-center lg:px-10">
          <div>
            <p className="font-display text-lg font-bold tracking-tight text-[#E8EDF2]">
              EntenTV
            </p>
            <p className="mt-1 text-xs text-[#98A4B3]">
              Live-TV · ARD &amp; ZDF, ZDF Channels, Pluto TV, Zattoo, FRITZ!Box, Eigene M3U
            </p>
          </div>

          <nav
            aria-label="Fußzeilen-Navigation"
            className="flex flex-wrap items-center gap-6 text-sm text-[#98A4B3]"
          >
            <button
              type="button"
              onClick={() => handleNavigate('live')}
              className="cursor-pointer transition-colors hover:text-[#E8EDF2]"
            >
              Live-TV
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('anmeldung', 'zattoo')}
              className="cursor-pointer transition-colors hover:text-[#E8EDF2]"
            >
              Zattoo &amp; Login
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('anmeldung', 'm3u')}
              className="cursor-pointer transition-colors hover:text-[#E8EDF2]"
            >
              Eigene M3U
            </button>
          </nav>
        </div>
      </footer>

      <VideoPlayerModal
        show={externalPlayback?.show ?? null}
        streamUrl={externalPlayback?.streamUrl ?? null}
        streamError={externalPlayback?.streamError ?? null}
        initialTimeSec={0}
        isBookmarked={isActiveFav}
        onToggleBookmark={(id) => handleToggleChannelFavorite(id)}
        onProgress={() => {}}
        onClose={() => setExternalPlayback(null)}
      />
    </div>
  );
}
