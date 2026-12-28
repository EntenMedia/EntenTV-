import {
  ArrowDown,
  ArrowUp,
  Cpu,
  Eye,
  EyeOff,
  Info,
  LayoutGrid,
  List,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {ExternalChannel} from '../data/program';

export interface DecoderPrefs {
  globalVideo: boolean;
  globalAudio: boolean;
  perChannel: Record<string, {video?: boolean; audio?: boolean}>;
}

interface ChannelDirectoryProps {
  channels: ExternalChannel[];
  activeChannelId?: string | null;
  favorites: string[];
  hiddenIds: string[];
  orderIds: string[];
  decoderPrefs: DecoderPrefs;
  zattooConnected?: boolean;
  fritzEnabled?: boolean;
  loadingArdZdf: boolean;
  loadingZdfChannels: boolean;
  loadingPluto: boolean;
  ardZdfMessage: string;
  zdfChannelsMessage: string;
  plutoMessage: string;
  epgMessage?: string;
  onRefreshArdZdf: () => void;
  onRefreshZdfChannels: () => void;
  onRefreshPluto: () => void;
  onToggleFavorite: (channelId: string) => void;
  onToggleHidden: (channelId: string) => void;
  onMoveChannel: (channelId: string, direction: 'up' | 'down', visibleOrderedIds: string[]) => void;
  onUpdateDecoderPrefs: (next: DecoderPrefs) => void;
  onOpenChannel: (channel: ExternalChannel) => void;
  onOpenAnmeldung: (focusSection?: 'zattoo' | 'joyn' | 'fritzbox' | 'm3u') => void;
}

export function ChannelDirectory({
  channels,
  activeChannelId = null,
  favorites,
  hiddenIds,
  orderIds,
  decoderPrefs,
  zattooConnected = false,
  fritzEnabled = false,
  loadingArdZdf,
  loadingZdfChannels,
  loadingPluto,
  ardZdfMessage,
  zdfChannelsMessage,
  plutoMessage,
  epgMessage,
  onRefreshArdZdf,
  onRefreshZdfChannels,
  onRefreshPluto,
  onToggleFavorite,
  onToggleHidden,
  onMoveChannel,
  onUpdateDecoderPrefs,
  onOpenChannel,
  onOpenAnmeldung,
}: ChannelDirectoryProps) {
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [selectedSource, setSelectedSource] = useState<string>('alle');
  const [selectedGroup, setSelectedGroup] = useState<string>('alle');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [showDecoderSettings, setShowDecoderSettings] = useState(false);
  const [expandedEpgId, setExpandedEpgId] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  // Stable custom sort order across all sources
  const orderedChannels = useMemo(() => {
    const rank = new Map<string, number>();
    orderIds.forEach((id, idx) => rank.set(id, idx));
    return [...channels].sort((a, b) => {
      const ra = rank.has(a.id) ? (rank.get(a.id) as number) : 100000;
      const rb = rank.has(b.id) ? (rank.get(b.id) as number) : 100000;
      if (ra !== rb) return ra - rb;
      if (a.provider !== b.provider) return a.provider.localeCompare(b.provider);
      return (a.number ?? 9999) - (b.number ?? 9999);
    });
  }, [channels, orderIds]);

  const sourceOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ch of channels) {
      counts.set(ch.provider, (counts.get(ch.provider) ?? 0) + 1);
    }
    return [
      {id: 'alle', label: `Alle (${channels.length})`},
      {id: 'ardzdf', label: `ARD & ZDF (${counts.get('ardzdf') ?? 0})`},
      {id: 'zdfchannels', label: `ZDF Channels (${counts.get('zdfchannels') ?? 0})`},
      {id: 'pluto', label: `Pluto TV (${counts.get('pluto') ?? 0})`},
      {id: 'zattoo', label: `Zattoo (${counts.get('zattoo') ?? 0})`},
      {id: 'joyn', label: `Joyn (${counts.get('joyn') ?? 0})`},
      {id: 'fritzbox', label: `FRITZ!Box (${counts.get('fritzbox') ?? 0})`},
      {id: 'm3u', label: `Eigene M3U (${counts.get('m3u') ?? 0})`},
      {id: 'xiaomi', label: 'Xiaomi TV+'},
    ];
  }, [channels]);

  const groupOptions = useMemo(() => {
    const set = new Set<string>();
    for (const ch of channels) {
      if (selectedSource !== 'alle' && ch.provider !== selectedSource) continue;
      if (ch.group) set.add(ch.group);
    }
    return ['alle', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'de'))];
  }, [channels, selectedSource]);

  const visibleChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orderedChannels.filter((ch) => {
      if (!showHidden && hiddenIds.includes(ch.id)) return false;
      if (onlyFavorites && !favorites.includes(ch.id)) return false;
      if (selectedSource !== 'alle' && ch.provider !== selectedSource) return false;
      if (selectedGroup !== 'alle' && (ch.group ?? '') !== selectedGroup) return false;
      if (
        q &&
        !ch.title.toLowerCase().includes(q) &&
        !(ch.group ?? '').toLowerCase().includes(q) &&
        !(ch.epgTitle ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [orderedChannels, showHidden, hiddenIds, onlyFavorites, favorites, selectedSource, selectedGroup, query]);

  const visibleOrderedIds = useMemo(
    () => visibleChannels.map((ch) => ch.id),
    [visibleChannels]
  );

  const getEpgStats = (ch: ExternalChannel): {progress: number; remainingMin: number} | null => {
    if (!ch.epgStartMs || !ch.epgEndMs || ch.epgEndMs <= ch.epgStartMs) return null;
    const now = Date.now();
    const progress = Math.max(0, Math.min(100, Math.round(((now - ch.epgStartMs) / (ch.epgEndMs - ch.epgStartMs)) * 100)));
    const remainingMin = Math.max(0, Math.round((ch.epgEndMs - now) / 60000));
    return {progress, remainingMin};
  };

  const toggleChannelDecoder = (channelId: string, kind: 'video' | 'audio') => {
    const cur = decoderPrefs.perChannel[channelId] ?? {};
    const fallback = kind === 'video' ? decoderPrefs.globalVideo : decoderPrefs.globalAudio;
    const nextVal = !(cur[kind] ?? fallback);
    onUpdateDecoderPrefs({
      ...decoderPrefs,
      perChannel: {
        ...decoderPrefs.perChannel,
        [channelId]: {...cur, [kind]: nextVal},
      },
    });
  };

  return (
    <div className="mt-8 border-t border-white/10 pt-8">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-medium text-[#F2B705]">Quellen &amp; Senderübersicht</p>
          <h3 className="mt-1 font-display text-2xl font-semibold text-[#E8EDF2] sm:text-3xl">
            Alle Live-Sender ({channels.length})
          </h3>
          <p className="mt-2 max-w-3xl text-xs leading-relaxed text-[#98A4B3]">
            {ardZdfMessage || 'ARD & ZDF bereit.'} · {zdfChannelsMessage || 'ZDF Channels bereit.'} · {plutoMessage || 'Pluto TV bereit.'} · Zattoo: {zattooConnected ? 'Verbunden' : 'Login nötig'} · FRITZ!Box: {fritzEnabled ? 'Ein' : 'Aus'}
            {epgMessage ? ` · ${epgMessage}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefreshArdZdf}
            disabled={loadingArdZdf}
            className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-white/14 px-3.5 py-2 text-xs font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/6 disabled:opacity-50"
          >
            {loadingArdZdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>ARD/ZDF laden</span>
          </button>

          <button
            type="button"
            onClick={onRefreshZdfChannels}
            disabled={loadingZdfChannels}
            className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-white/14 px-3.5 py-2 text-xs font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/6 disabled:opacity-50"
          >
            {loadingZdfChannels ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>ZDF Channels</span>
          </button>

          <button
            type="button"
            onClick={onRefreshPluto}
            disabled={loadingPluto}
            className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-white/14 px-3.5 py-2 text-xs font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/6 disabled:opacity-50"
          >
            {loadingPluto ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Pluto TV laden</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDecoderSettings((prev) => !prev)}
            className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              showDecoderSettings
                ? 'border-[#F2B705]/60 bg-[#F2B705]/15 text-[#F2B705]'
                : 'border-white/14 text-[#E8EDF2] hover:bg-white/6'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Decoder</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenAnmeldung('zattoo')}
            className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#F2B705] px-3.5 py-2 text-xs font-semibold text-[#0B0E11] whitespace-nowrap transition-colors hover:bg-[#F7C733]"
          >
            <span>Zattoo / M3U / Login</span>
          </button>
        </div>
      </div>

      {showDecoderSettings && (
        <div className="mt-5 rounded-xl border border-white/10 bg-[#13181E] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-semibold text-[#E8EDF2]">Software-Decoder (Global &amp; pro Sender)</p>
              <p className="mt-0.5 text-[#98A4B3]">
                Voreinstellung wird gespeichert. Im Webbrowser gelten Browser-Decoder; die native Android-App schaltet damit Media3/FFmpeg sofort um. Auf schwachen Geräten kann HD per Software ruckeln.
              </p>
            </div>
            <div className="flex items-center gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-[#E8EDF2]">
                <input
                  type="checkbox"
                  checked={decoderPrefs.globalVideo}
                  onChange={(e) =>
                    onUpdateDecoderPrefs({...decoderPrefs, globalVideo: e.target.checked})
                  }
                  className="accent-[#F2B705]"
                />
                <span>SW-Video</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[#E8EDF2]">
                <input
                  type="checkbox"
                  checked={decoderPrefs.globalAudio}
                  onChange={(e) =>
                    onUpdateDecoderPrefs({...decoderPrefs, globalAudio: e.target.checked})
                  }
                  className="accent-[#F2B705]"
                />
                <span>SW-Audio</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Controls: Source filter, Group filter, Favorites, Hidden, View Mode, Search */}
      <div className="mt-6 flex flex-col gap-4 border-b border-white/8 pb-5">
        <div className="flex flex-wrap items-center gap-1.5">
          {sourceOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setSelectedSource(opt.id);
                setSelectedGroup('alle');
              }}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                selectedSource === opt.id
                  ? 'bg-[#E8EDF2] text-[#0B0E11]'
                  : 'bg-[#13181E] text-[#98A4B3] hover:bg-[#192028] hover:text-[#E8EDF2]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Sendergruppe filtern"
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="h-9 rounded-lg border border-white/12 bg-[#13181E] px-2.5 text-xs text-[#E8EDF2] focus:border-[#F2B705]/60 focus:outline-none"
            >
              {groupOptions.map((grp) => (
                <option key={grp} value={grp}>
                  {grp === 'alle' ? 'Alle Gruppen' : grp}
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-pressed={onlyFavorites}
              onClick={() => setOnlyFavorites((prev) => !prev)}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                onlyFavorites
                  ? 'border-[#F2B705]/60 bg-[#F2B705]/15 text-[#F2B705]'
                  : 'border-white/12 text-[#98A4B3] hover:text-[#E8EDF2]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${onlyFavorites ? 'fill-current' : ''}`} aria-hidden="true" />
              <span>Favoriten ({favorites.length})</span>
            </button>

            <button
              type="button"
              aria-pressed={showHidden}
              onClick={() => setShowHidden((prev) => !prev)}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                showHidden
                  ? 'border-white/30 bg-white/10 text-[#E8EDF2]'
                  : 'border-white/12 text-[#98A4B3] hover:text-[#E8EDF2]'
              }`}
            >
              {showHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span>Ausgeblendete ({hiddenIds.length})</span>
            </button>

            <div className="inline-flex items-center rounded-lg bg-[#13181E] p-0.5">
              <button
                type="button"
                aria-label="Listenansicht"
                onClick={() => setViewMode('list')}
                className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md ${
                  viewMode === 'list' ? 'bg-[#E8EDF2] text-[#0B0E11]' : 'text-[#98A4B3]'
                }`}
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Rasteransicht"
                onClick={() => setViewMode('grid')}
                className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md ${
                  viewMode === 'grid' ? 'bg-[#E8EDF2] text-[#0B0E11]' : 'text-[#98A4B3]'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#98A4B3]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Sender oder Sendung suchen"
              aria-label="Sender oder Sendung suchen"
              className="h-9 w-full rounded-lg border border-white/10 bg-[#13181E] pr-8 pl-9 text-xs text-[#E8EDF2] placeholder:text-[#7A8796] focus:border-[#F2B705]/60 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Suche leeren"
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-[#98A4B3] hover:text-[#E8EDF2]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {visibleChannels.length === 0 ? (
        <div className="mt-6 rounded-xl border border-white/10 bg-[#13181E] px-6 py-10 text-center text-sm text-[#B2BCC8]">
          {selectedSource === 'zattoo' ? (
            <>
              <p className="font-display text-lg font-semibold text-[#E8EDF2]">
                {zattooConnected ? 'Keine passenden Zattoo-Sender gefunden' : 'Zattoo ist noch nicht angemeldet'}
              </p>
              <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[#98A4B3]">
                Melde dich mit deinem Zattoo-Konto an, um deine Zattoo-Senderliste und das EPG direkt hier in der Übersicht zu laden (Zattoo Free: max. 30 Std./Monat auf Smart-TV-Apps).
              </p>
              <button
                type="button"
                onClick={() => onOpenAnmeldung('zattoo')}
                className="mt-5 cursor-pointer rounded-lg bg-[#F2B705] px-5 py-2.5 text-xs font-semibold text-[#0B0E11] transition-colors hover:bg-[#F7C733]"
              >
                Bei Zattoo anmelden
              </button>
            </>
          ) : selectedSource === 'joyn' ? (
            <>
              <p className="font-display text-lg font-semibold text-[#E8EDF2]">
                Joyn-Konto-Login noch nicht verfügbar (HTTP 501)
              </p>
              <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[#98A4B3]">
                Die verlinkte Vorlage deckt nur anonyme Tokens ab. Der echte Login/Widevine-Ablauf erfordert einen Netzwerkmitschnitt der offiziellen Joyn-App.
              </p>
              <button
                type="button"
                onClick={() => onOpenAnmeldung('joyn')}
                className="mt-5 cursor-pointer rounded-lg border border-white/15 px-4 py-2 text-xs font-medium text-[#E8EDF2] hover:bg-white/6"
              >
                Status unter Quellen &amp; Login öffnen
              </button>
            </>
          ) : selectedSource === 'fritzbox' ? (
            <>
              <p className="font-display text-lg font-semibold text-[#E8EDF2]">
                {fritzEnabled ? 'Noch keine FRITZ!Box-Sender geladen' : 'FRITZ!Box Live TV ist ausgeschaltet'}
              </p>
              <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[#98A4B3]">
                Aktiviere FRITZ!Box Live TV und lade die offizielle AVM-Senderliste (download.avm.de/tv/1/m3u/zdf.m3u). RTP-Multicast läuft im Webbrowser nicht — dafür wird die native Android-App mit Heimnetz-Zugriff benötigt.
              </p>
              <button
                type="button"
                onClick={() => onOpenAnmeldung('fritzbox')}
                className="mt-5 cursor-pointer rounded-lg bg-[#F2B705] px-5 py-2.5 text-xs font-semibold text-[#0B0E11] transition-colors hover:bg-[#F7C733]"
              >
                FRITZ!Box Live TV öffnen
              </button>
            </>
          ) : selectedSource === 'm3u' ? (
            <>
              <p className="font-display text-lg font-semibold text-[#E8EDF2]">
                Keine eigene M3U-Playlist aktiv
              </p>
              <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[#98A4B3]">
                Füge beliebig viele M3U-Playlisten per URL oder lokaler Datei (inkl. optionaler XMLTV-EPG-Adresse) hinzu.
              </p>
              <button
                type="button"
                onClick={() => onOpenAnmeldung('m3u')}
                className="mt-5 cursor-pointer rounded-lg bg-[#F2B705] px-5 py-2.5 text-xs font-semibold text-[#0B0E11] transition-colors hover:bg-[#F7C733]"
              >
                Eigene M3U hinzufügen
              </button>
            </>
          ) : selectedSource === 'xiaomi' ? (
            <>
              <p className="font-display text-lg font-semibold text-[#E8EDF2]">
                Xiaomi TV+ — keine öffentliche API
              </p>
              <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[#98A4B3]">
                Beide Links aus Abschnitt 10 (broadbandtvnews.com und mi.com/uk/support/article/KA-124775) sind Presse-/Support-Artikel ohne API oder Stream-Adressen. Für eine echte Anbindung ist ein Netzwerkmitschnitt der Xiaomi-TV+-App nötig (HTTP 501).
              </p>
            </>
          ) : (
            <p className="py-2 text-xs text-[#98A4B3]">
              Keine Sender in dieser Auswahl. Prüfe deine Filter oder lade ARD/ZDF bzw. Pluto TV neu.
            </p>
          )}
        </div>
      ) : (
        <div
          className={`mt-6 ${
            viewMode === 'grid'
              ? 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'
              : 'divide-y divide-white/8'
          }`}
        >
          {visibleChannels.map((ch, idx) => {
            const isFav = favorites.includes(ch.id);
            const isHid = hiddenIds.includes(ch.id);
            const isActive = ch.id === activeChannelId;
            const epgStats = getEpgStats(ch);
            const isExpanded = expandedEpgId === ch.id;
            const chDec = decoderPrefs.perChannel[ch.id];
            const effVideo = chDec?.video ?? decoderPrefs.globalVideo;
            const effAudio = chDec?.audio ?? decoderPrefs.globalAudio;

            return (
              <div
                key={ch.id}
                className={`flex flex-col transition-colors ${
                  viewMode === 'grid'
                    ? `rounded-xl p-4 ${isActive ? 'bg-[#1B222B] ring-1 ring-[#F2B705]/60' : 'bg-[#13181E] hover:bg-[#192028]'}`
                    : `py-3.5 sm:px-2 ${isActive ? 'bg-[#F2B705]/[0.06]' : 'hover:bg-white/[0.02]'}`
                } ${isHid ? 'opacity-50' : ''}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenChannel(ch)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 text-left"
                  >
                    <span className="w-7 shrink-0 font-mono text-xs text-[#7A8796] tabular-nums">
                      {idx + 1}
                    </span>

                    {ch.logoUrl ? (
                      <img
                        src={ch.logoUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-8 w-12 shrink-0 rounded bg-white/5 object-contain p-0.5"
                      />
                    ) : (
                      <span className="flex h-8 w-12 shrink-0 items-center justify-center rounded bg-white/6 text-[10px] font-medium text-[#98A4B3]">
                        TV
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-sm font-semibold text-[#E8EDF2] sm:text-base">
                        {ch.title}
                      </p>
                      <p className="truncate text-xs text-[#98A4B3]">
                        {ch.sourceName || ch.provider}
                        {ch.group ? ` · ${ch.group}` : ''}
                        {ch.epgTitle ? ` · ${ch.epgTitle}` : ''}
                      </p>
                      {ch.epgTimeRange && (
                        <p className="font-mono text-[11px] text-[#7A8796] tabular-nums">
                          {ch.epgTimeRange}
                          {epgStats ? ` · noch ${epgStats.remainingMin} Min.` : ''}
                          {ch.epgNextTitle ? ` · Danach: ${ch.epgNextTitle}` : ''}
                        </p>
                      )}
                      {epgStats && (
                        <div className="mt-1.5 h-1 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
                          <div className="h-full bg-[#F2B705]" style={{width: `${epgStats.progress}%`}} />
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`EPG und Optionen für ${ch.title}`}
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedEpgId(isExpanded ? null : ch.id)}
                      className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md hover:bg-white/8 ${
                        isExpanded ? 'text-[#F2B705]' : 'text-[#98A4B3]'
                      }`}
                    >
                      <Info className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`${ch.title} nach oben`}
                      disabled={idx === 0}
                      onClick={() => onMoveChannel(ch.id, 'up', visibleOrderedIds)}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[#98A4B3] hover:bg-white/8 hover:text-[#E8EDF2] disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`${ch.title} nach unten`}
                      disabled={idx === visibleChannels.length - 1}
                      onClick={() => onMoveChannel(ch.id, 'down', visibleOrderedIds)}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[#98A4B3] hover:bg-white/8 hover:text-[#E8EDF2] disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={isFav ? `${ch.title} aus Favoriten entfernen` : `${ch.title} als Favorit markieren`}
                      aria-pressed={isFav}
                      onClick={() => onToggleFavorite(ch.id)}
                      className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md hover:bg-white/8 ${
                        isFav ? 'text-[#F2B705]' : 'text-[#98A4B3]'
                      }`}
                    >
                      <Star className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      aria-label={isHid ? `${ch.title} wieder einblenden` : `${ch.title} ausblenden`}
                      aria-pressed={isHid}
                      onClick={() => onToggleHidden(ch.id)}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[#98A4B3] hover:bg-white/8 hover:text-[#E8EDF2]"
                    >
                      {isHid ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      aria-label={`${ch.title} abspielen`}
                      onClick={() => onOpenChannel(ch)}
                      className="ml-1 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-[#F2B705]/15 text-[#F2B705] hover:bg-[#F2B705] hover:text-[#0B0E11]"
                    >
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-3 ml-10 rounded-lg border border-white/8 bg-[#0B0E11] p-3 text-xs text-[#B2BCC8]">
                    <p className="font-semibold text-[#E8EDF2]">
                      {ch.epgTitle || 'Kein EPG-Eintrag vorhanden'}
                    </p>
                    {ch.epgDescription && (
                      <p className="mt-1 leading-relaxed text-[#98A4B3]">{ch.epgDescription}</p>
                    )}
                    {ch.epgNextTitle && (
                      <p className="mt-1 text-[#98A4B3]">Danach: {ch.epgNextTitle}</p>
                    )}
                    <div className="mt-2.5 flex flex-wrap items-center gap-4 border-t border-white/8 pt-2.5">
                      <span className="text-[#7A8796]">Sender-Decoder (gespeichert):</span>
                      <label className="flex cursor-pointer items-center gap-1.5 text-[#E8EDF2]">
                        <input
                          type="checkbox"
                          checked={effVideo}
                          onChange={() => toggleChannelDecoder(ch.id, 'video')}
                          className="accent-[#F2B705]"
                        />
                        <span>SW-Video</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-1.5 text-[#E8EDF2]">
                        <input
                          type="checkbox"
                          checked={effAudio}
                          onChange={() => toggleChannelDecoder(ch.id, 'audio')}
                          className="accent-[#F2B705]"
                        />
                        <span>SW-Audio</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
