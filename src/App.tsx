import {
  Bookmark,
  BookmarkCheck,
  Play,
  Radio,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {BroadcastSchedule} from './components/BroadcastSchedule';
import {Header, type NavSection} from './components/Header';
import {
  LoginSettings,
  type ProviderConnectionStatus,
} from './components/LoginSettings';
import {MediaThumb} from './components/MediaThumb';
import {VideoPlayerModal} from './components/VideoPlayerModal';
import {
  CATEGORIES,
  HERO_SHOW_ID,
  LIVE_CHANNELS,
  SHOWS,
  type ExternalChannel,
  type ScheduleDay,
  type ShowCategory,
  type ShowItem,
} from './data/program';

const STORAGE_KEYS = {
  bookmarks: 'ententv_bookmarks_v1',
  reminders: 'ententv_reminders_v1',
  progress: 'ententv_progress_v1',
} as const;

type ProgressMap = Record<string, {timeSec: number; durationSec: number}>;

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
  const [activeChannelId, setActiveChannelId] = useState<string>(LIVE_CHANNELS[0].id);
  const [activeCategory, setActiveCategory] = useState<ShowCategory>('Alle');
  const [searchQuery, setSearchQuery] = useState('');
  const [scheduleDay, setScheduleDay] = useState<ScheduleDay>('Heute');
  const [playingShowId, setPlayingShowId] = useState<string | null>(null);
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

  const [bookmarks, setBookmarks] = useState<string[]>(() =>
    readStorage<string[]>(STORAGE_KEYS.bookmarks, ['spaten-abends-im-studio'])
  );
  const [reminders, setReminders] = useState<string[]>(() =>
    readStorage<string[]>(STORAGE_KEYS.reminders, [])
  );
  const [progressMap, setProgressMap] = useState<ProgressMap>(() =>
    readStorage<ProgressMap>(STORAGE_KEYS.progress, {
      'morgennebel-am-stadtpark': {timeSec: 540, durationSec: 2520},
    })
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(bookmarks));
    } catch {
      // Ignore storage quota errors
    }
  }, [bookmarks]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.reminders, JSON.stringify(reminders));
    } catch {
      // Ignore storage quota errors
    }
  }, [reminders]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.progress, JSON.stringify(progressMap));
    } catch {
      // Ignore storage quota errors
    }
  }, [progressMap]);

  // Track active nav link during scroll (paused while on Anmeldung page)
  useEffect(() => {
    if (activeNav === 'anmeldung') return;
    const sectionIds: NavSection[] = ['live', 'sendungen', 'programm', 'merkliste'];
    const handleScroll = () => {
      const offset = window.scrollY + 180;
      let current: NavSection = 'live';
      for (const id of sectionIds) {
        const el = document.getElementById(id);
        if (el && el.offsetTop <= offset) {
          current = id;
        }
      }
      setActiveNav(current);
    };
    window.addEventListener('scroll', handleScroll, {passive: true});
    return () => window.removeEventListener('scroll', handleScroll);
  }, [activeNav]);

  const heroShow = useMemo(
    () => SHOWS.find((item) => item.id === HERO_SHOW_ID) ?? SHOWS[0],
    []
  );

  const activeChannel = useMemo(
    () =>
      LIVE_CHANNELS.find((ch) => ch.id === activeChannelId) ?? LIVE_CHANNELS[0],
    [activeChannelId]
  );

  const playingShow: ShowItem | null = useMemo(
    () => SHOWS.find((item) => item.id === playingShowId) ?? null,
    [playingShowId]
  );

  const filteredShows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return SHOWS.filter((show) => {
      const matchesCategory =
        activeCategory === 'Alle' || show.category === activeCategory;
      const matchesQuery =
        q.length === 0 ||
        show.title.toLowerCase().includes(q) ||
        show.subtitle.toLowerCase().includes(q) ||
        show.category.toLowerCase().includes(q) ||
        show.location.toLowerCase().includes(q);
      return matchesCategory && matchesQuery;
    });
  }, [activeCategory, searchQuery]);

  const savedShows = useMemo(
    () => SHOWS.filter((show) => bookmarks.includes(show.id)),
    [bookmarks]
  );

  const externalChannels = useMemo(
    () => [...zattooChannels, ...joynChannels, ...fritzChannels],
    [zattooChannels, joynChannels, fritzChannels]
  );

  const handleOpenExternalChannel = async (channel: ExternalChannel) => {
    const providerLabel =
      channel.provider === 'zattoo'
        ? 'Zattoo'
        : channel.provider === 'joyn'
          ? 'Joyn'
          : 'FRITZ!Box Live TV';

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
      synopsis: channel.epgTitle
        ? `${channel.epgTitle}${channel.epgTimeRange ? ` (${channel.epgTimeRange})` : ''}`
        : `Sender über ${providerLabel}.`,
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
          synopsis: channel.epgTitle
            ? `${channel.epgTitle}${channel.epgTimeRange ? ` (${channel.epgTimeRange})` : ''}`
            : `Live-Kanal über ${providerLabel}.`,
        },
      ],
    };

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

  const handleNavigate = (section: NavSection) => {
    const wasAnmeldung = activeNav === 'anmeldung';
    setActiveNav(section);
    if (section === 'anmeldung') {
      window.scrollTo({top: 0, behavior: 'smooth'});
      return;
    }
    const scrollTarget = () => {
      const el = document.getElementById(section);
      if (el) {
        el.scrollIntoView({behavior: 'smooth', block: 'start'});
      }
    };
    if (wasAnmeldung) {
      window.setTimeout(scrollTarget, 40);
    } else {
      scrollTarget();
    }
  };

  const handleToggleBookmark = useCallback((showId: string) => {
    setBookmarks((prev) =>
      prev.includes(showId)
        ? prev.filter((id) => id !== showId)
        : [...prev, showId]
    );
  }, []);

  const handleToggleReminder = useCallback((slotId: string) => {
    setReminders((prev) =>
      prev.includes(slotId)
        ? prev.filter((id) => id !== slotId)
        : [...prev, slotId]
    );
  }, []);

  const handleSaveProgress = useCallback(
    (showId: string, timeSec: number, durationSec: number) => {
      setProgressMap((prev) => ({
        ...prev,
        [showId]: {timeSec, durationSec},
      }));
    },
    []
  );

  const getShowProgressPercent = (showId: string): number => {
    const entry = progressMap[showId];
    if (!entry || entry.durationSec <= 0) return 0;
    return Math.min(100, Math.round((entry.timeSec / entry.durationSec) * 100));
  };

  const heroBookmarked = bookmarks.includes(heroShow.id);
  const heroProgress = getShowProgressPercent(heroShow.id);

  return (
    <div id="top" className="min-h-screen bg-[#0B0E11] text-[#E8EDF2]">
      <Header
        activeSection={activeNav}
        onNavigate={handleNavigate}
        onWatchNow={() => setPlayingShowId(heroShow.id)}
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
            onOpenChannel={handleOpenExternalChannel}
            onBack={() => handleNavigate('live')}
          />
        ) : (
        <>
        {/* Hero Split */}
        <section className="mx-auto max-w-[1360px] px-6 pt-10 pb-14 lg:px-10 lg:pt-14 lg:pb-16">
          <div className="grid items-stretch gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.18fr)] lg:gap-12">
            {/* Left typographic column */}
            <div className="flex flex-col justify-between py-2">
              <div>
                <p className="text-sm font-medium text-[#F2B705]">
                  Empfehlung des Abends
                </p>
                <h1 className="mt-4 max-w-xl font-display text-4xl leading-[1.06] font-bold tracking-tight text-[#E8EDF2] sm:text-5xl lg:text-[3.6rem]">
                  {heroShow.title}
                </h1>
                <p className="mt-5 max-w-lg text-base leading-relaxed text-[#B2BCC8] sm:text-[1.05rem]">
                  {heroShow.synopsis}
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-2.5 text-sm text-[#98A4B3]">
                  <span>{heroShow.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{heroShow.year}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {heroShow.durationLabel}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{heroShow.ageRating}</span>
                </div>
              </div>

              <div className="mt-10 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPlayingShowId(heroShow.id)}
                  className="inline-flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg bg-[#F2B705] px-6 py-3 text-sm font-semibold text-[#0B0E11] whitespace-nowrap transition-colors duration-150 hover:bg-[#F7C733]"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>
                    {heroProgress > 5 ? 'Weiterschauen' : 'Folge abspielen'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleBookmark(heroShow.id)}
                  aria-pressed={heroBookmarked}
                  className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border border-white/14 px-5 py-3 text-sm font-medium text-[#E8EDF2] whitespace-nowrap transition-colors duration-150 hover:bg-white/6"
                >
                  {heroBookmarked ? (
                    <BookmarkCheck className="h-4 w-4 text-[#F2B705]" aria-hidden="true" />
                  ) : (
                    <Bookmark className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{heroBookmarked ? 'Auf Merkliste' : 'Merken'}</span>
                </button>
              </div>
            </div>

            {/* Right visual frame */}
            <button
              type="button"
              onClick={() => setPlayingShowId(heroShow.id)}
              aria-label={`${heroShow.title} abspielen`}
              className="group relative aspect-video w-full cursor-pointer overflow-hidden rounded-2xl bg-[#13181E] text-left lg:aspect-auto lg:h-full lg:min-h-[420px]"
            >
              <MediaThumb
                src={heroShow.image}
                alt="Zwei Stockenten gleiten im Morgennebel über einen stillen Stadtparkteich"
                title={heroShow.title}
                className="h-full w-full"
                imgClassName="transition-transform duration-500 ease-out group-hover:scale-[1.03]"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
              <div className="absolute right-6 bottom-5 left-6 flex items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[#F2B705]">
                    {heroShow.location}
                  </p>
                  <p className="mt-1 font-display text-lg font-semibold text-[#E8EDF2]">
                    Folge 1: {heroShow.episodes[0].title}
                  </p>
                </div>
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#F2B705] text-[#0B0E11] transition-transform duration-200 group-hover:scale-105">
                  <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                </span>
              </div>
              {heroProgress > 0 && (
                <div className="absolute right-0 bottom-0 left-0 h-1 bg-white/15">
                  <div
                    className="h-full bg-[#F2B705]"
                    style={{width: `${heroProgress}%`}}
                  />
                </div>
              )}
            </button>
          </div>

          {/* 4-column broadcast summary strip below hero */}
          <div className="mt-12 grid grid-cols-2 gap-x-8 gap-y-6 border-y border-white/10 py-6 lg:grid-cols-4">
            <div>
              <p className="text-xs text-[#98A4B3]">Aktuell auf Sendung</p>
              <p className="mt-1.5 font-display text-lg font-semibold text-[#E8EDF2]">
                Morgennebel am Stadtpark
              </p>
            </div>
            <div>
              <p className="text-xs text-[#98A4B3]">Nächste Sendung</p>
              <p className="mt-1.5 font-mono text-lg font-medium text-[#E8EDF2] tabular-nums">
                21:00 Uhr
              </p>
            </div>
            <div>
              <p className="text-xs text-[#98A4B3]">In der Mediathek</p>
              <p className="mt-1.5 font-mono text-lg font-medium text-[#E8EDF2] tabular-nums">
                {SHOWS.length} Sendungen
              </p>
            </div>
            <div>
              <p className="text-xs text-[#98A4B3]">Deine Merkliste</p>
              <p className="mt-1.5 font-mono text-lg font-medium text-[#E8EDF2] tabular-nums">
                {savedShows.length}{' '}
                {savedShows.length === 1 ? 'Eintrag' : 'Einträge'}
              </p>
            </div>
          </div>
        </section>

        {/* Live-Kanäle */}
        <section
          id="live"
          className="mx-auto max-w-[1360px] scroll-mt-20 px-6 py-16 lg:px-10"
        >
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-medium text-[#F2B705]">Live-Fernsehen</p>
              <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#E8EDF2] sm:text-4xl">
                Jetzt auf EntenTV
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Live-Kanal wählen"
              className="inline-flex w-fit items-center gap-1 rounded-lg bg-[#13181E] p-1"
            >
              {LIVE_CHANNELS.map((channel) => {
                const isSelected = channel.id === activeChannel.id;
                return (
                  <button
                    key={channel.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveChannelId(channel.id)}
                    className={`cursor-pointer rounded-md px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
                      isSelected
                        ? 'bg-[#E8EDF2] text-[#0B0E11]'
                        : 'text-[#98A4B3] hover:text-[#E8EDF2]'
                    }`}
                  >
                    {channel.channelNumber}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-8 grid items-stretch gap-8 rounded-2xl bg-[#13181E] p-5 sm:p-7 lg:grid-cols-[1.25fr_1fr] lg:gap-10">
            <button
              type="button"
              onClick={() => setPlayingShowId(activeChannel.currentShowId)}
              aria-label={`${activeChannel.name} live öffnen`}
              className="group relative aspect-video w-full cursor-pointer overflow-hidden rounded-xl bg-[#0B0E11]"
            >
              <MediaThumb
                src={activeChannel.image}
                alt={activeChannel.currentTitle}
                title={activeChannel.currentTitle}
                className="h-full w-full"
                imgClassName="transition-transform duration-500 ease-out group-hover:scale-[1.03]"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
              <div className="absolute right-5 bottom-4 left-5 flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-medium text-[#E8EDF2]">
                  <Radio className="h-4 w-4 text-[#F2B705]" aria-hidden="true" />
                  <span>{activeChannel.location}</span>
                </span>
                <span className="font-mono text-xs text-[#E8EDF2] tabular-nums">
                  {activeChannel.currentRange}
                </span>
              </div>
            </button>

            <div className="flex flex-col justify-between">
              <div>
                <p className="text-sm font-medium text-[#98A4B3]">
                  {activeChannel.channelNumber} · {activeChannel.name}
                </p>
                <h3 className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#E8EDF2] sm:text-3xl">
                  {activeChannel.currentTitle}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-[#B2BCC8] sm:text-base">
                  {activeChannel.summary}
                </p>

                <div className="mt-6">
                  <div className="flex items-center justify-between text-xs text-[#98A4B3]">
                    <span>Sendungsverlauf</span>
                    <span className="font-mono tabular-nums">
                      Danach {activeChannel.nextStart}: {activeChannel.nextTitle}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-[#F2B705]"
                      style={{width: `${activeChannel.progressPercent}%`}}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPlayingShowId(activeChannel.currentShowId)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-[#F2B705] px-5 py-2.5 text-sm font-semibold text-[#0B0E11] whitespace-nowrap transition-colors hover:bg-[#F7C733]"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Live einschalten</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const other = LIVE_CHANNELS.find(
                      (c) => c.id !== activeChannel.id
                    );
                    if (other) setActiveChannelId(other.id);
                  }}
                  className="min-h-11 cursor-pointer rounded-lg border border-white/12 px-4 py-2.5 text-sm font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/6"
                >
                  Kanal wechseln
                </button>
              </div>
            </div>
          </div>

          {externalChannels.length > 0 && (
            <div className="mt-10 border-t border-white/10 pt-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[#F2B705]">
                    Verbundene Anbieter
                  </p>
                  <h3 className="mt-1 font-display text-2xl font-semibold text-[#E8EDF2]">
                    Geladene Sender &amp; EPG
                  </h3>
                </div>
                <p className="font-mono text-xs text-[#98A4B3] tabular-nums">
                  {externalChannels.length}{' '}
                  {externalChannels.length === 1 ? 'Sender' : 'Sender'}
                </p>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {externalChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => handleOpenExternalChannel(ch)}
                    className="flex min-h-16 cursor-pointer items-center justify-between gap-4 rounded-xl bg-[#13181E] px-4 py-3.5 text-left transition-colors hover:bg-[#192028] focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:outline-none"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-display text-base font-semibold text-[#E8EDF2]">
                        {ch.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[#98A4B3]">
                        {ch.provider === 'zattoo'
                          ? 'Zattoo'
                          : ch.provider === 'joyn'
                            ? 'Joyn'
                            : 'FRITZ!Box Live TV'}
                        {ch.epgTitle ? ` · ${ch.epgTitle}` : ''}
                      </p>
                      {ch.epgTimeRange && (
                        <p className="mt-0.5 font-mono text-[11px] text-[#7F8C9B] tabular-nums">
                          {ch.epgTimeRange}
                        </p>
                      )}
                    </div>
                    <Play
                      className="h-4 w-4 shrink-0 text-[#F2B705]"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Mediathek / Sendungen */}
        <section
          id="sendungen"
          className="mx-auto max-w-[1360px] scroll-mt-20 px-6 py-20 lg:px-10"
        >
          <div className="flex flex-col gap-6 border-b border-white/10 pb-8">
            <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="text-sm font-medium text-[#F2B705]">Mediathek</p>
                <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#E8EDF2] sm:text-4xl">
                  Sendungen auf Abruf
                </h2>
              </div>

              <div className="relative w-full md:w-72">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#98A4B3]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Sendung oder Ort suchen"
                  aria-label="Sendung oder Ort suchen"
                  className="h-10 w-full rounded-lg border border-white/10 bg-[#13181E] pr-9 pl-10 text-sm text-[#E8EDF2] placeholder:text-[#7A8796] focus:border-[#F2B705]/60 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Suche zurücksetzen"
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer p-1 text-[#98A4B3] hover:text-[#E8EDF2]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Category filter tabs */}
            <div
              role="tablist"
              aria-label="Kategorien filtern"
              className="flex flex-wrap items-center gap-1.5"
            >
              {CATEGORIES.map((category) => {
                const isSelected = category === activeCategory;
                return (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveCategory(category)}
                    className={`cursor-pointer rounded-lg px-3.5 py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
                      isSelected
                        ? 'bg-[#E8EDF2] text-[#0B0E11]'
                        : 'bg-[#13181E] text-[#98A4B3] hover:bg-[#192028] hover:text-[#E8EDF2]'
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredShows.length === 0 ? (
            <div className="py-20 text-center">
              <p className="font-display text-xl font-semibold text-[#E8EDF2]">
                Keine Sendung gefunden
              </p>
              <p className="mt-2 text-sm text-[#98A4B3]">
                Versuche einen anderen Suchbegriff oder wähle eine andere Kategorie.
              </p>
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('Alle');
                  setSearchQuery('');
                }}
                className="mt-6 cursor-pointer rounded-lg border border-white/15 px-5 py-2.5 text-sm font-medium text-[#E8EDF2] transition-colors hover:bg-white/6"
              >
                Alle Sendungen anzeigen
              </button>
            </div>
          ) : (
            <div className="mt-10 grid grid-cols-1 gap-x-7 gap-y-11 md:grid-cols-2 lg:grid-cols-3">
              {filteredShows.map((show, index) => {
                const isWide =
                  activeCategory === 'Alle' &&
                  searchQuery.trim() === '' &&
                  (index === 0 || index === 5);
                const isSaved = bookmarks.includes(show.id);
                const progress = getShowProgressPercent(show.id);

                return (
                  <article
                    key={show.id}
                    className={`group flex flex-col ${
                      isWide ? 'lg:col-span-2' : 'lg:col-span-1'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setPlayingShowId(show.id)}
                      className="relative aspect-video w-full cursor-pointer overflow-hidden rounded-xl bg-[#13181E] text-left"
                    >
                      <MediaThumb
                        src={show.image}
                        alt={show.title}
                        title={show.title}
                        editorialArt={show.editorialArt}
                        className="h-full w-full"
                        imgClassName="transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-80 transition-opacity group-hover:opacity-100" />
                      <span className="absolute right-4 bottom-4 flex h-11 w-11 items-center justify-center rounded-full bg-[#0B0E11]/80 text-[#E8EDF2] backdrop-blur-sm transition-all duration-200 group-hover:bg-[#F2B705] group-hover:text-[#0B0E11]">
                        <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                      </span>
                      {progress > 0 && (
                        <div className="absolute right-0 bottom-0 left-0 h-1 bg-white/20">
                          <div
                            className="h-full bg-[#F2B705]"
                            style={{width: `${progress}%`}}
                          />
                        </div>
                      )}
                    </button>

                    <div className="mt-4 flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#98A4B3]">
                          <span>{show.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{show.year}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {show.durationLabel}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => setPlayingShowId(show.id)}
                          className="mt-1.5 block cursor-pointer text-left font-display text-xl font-semibold text-[#E8EDF2] transition-colors group-hover:text-[#F2B705]"
                        >
                          {show.title}
                        </button>
                        <p className="mt-1 text-sm leading-relaxed text-[#98A4B3]">
                          {show.subtitle}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleBookmark(show.id)}
                        aria-label={
                          isSaved
                            ? `${show.title} von der Merkliste entfernen`
                            : `${show.title} zur Merkliste hinzufügen`
                        }
                        aria-pressed={isSaved}
                        className={`mt-1 inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition-colors ${
                          isSaved
                            ? 'border-[#F2B705]/40 bg-[#F2B705]/12 text-[#F2B705]'
                            : 'border-white/10 text-[#98A4B3] hover:bg-white/6 hover:text-[#E8EDF2]'
                        }`}
                      >
                        {isSaved ? (
                          <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Bookmark className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Sendeplan */}
        <BroadcastSchedule
          activeDay={scheduleDay}
          onSelectDay={setScheduleDay}
          reminders={reminders}
          onToggleReminder={handleToggleReminder}
          onOpenShow={(showId) => setPlayingShowId(showId)}
        />

        {/* Merkliste */}
        <section
          id="merkliste"
          className="mx-auto max-w-[1360px] scroll-mt-20 px-6 pt-8 pb-24 lg:px-10"
        >
          <div className="border-t border-white/10 pt-16">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-sm font-medium text-[#F2B705]">Persönlich</p>
                <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#E8EDF2] sm:text-4xl">
                  Deine Merkliste
                </h2>
              </div>
              <p className="text-sm text-[#98A4B3]">
                {savedShows.length}{' '}
                {savedShows.length === 1 ? 'Sendung gespeichert' : 'Sendungen gespeichert'}
              </p>
            </div>

            {savedShows.length === 0 ? (
              <div className="mt-8 rounded-2xl bg-[#13181E] px-6 py-14 text-center">
                <p className="font-display text-xl font-semibold text-[#E8EDF2]">
                  Noch nichts gemerkt
                </p>
                <p className="mx-auto mt-2 max-w-md text-sm text-[#98A4B3]">
                  Speichere Naturdokus, Ratgeber oder Live-Kameras über das Lesezeichen-Symbol, um sie hier schnell wiederzufinden.
                </p>
                <button
                  type="button"
                  onClick={() => handleNavigate('sendungen')}
                  className="mt-6 cursor-pointer rounded-lg bg-[#F2B705] px-5 py-2.5 text-sm font-semibold text-[#0B0E11] transition-colors hover:bg-[#F7C733]"
                >
                  Sendungen entdecken
                </button>
              </div>
            ) : (
              <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {savedShows.map((show) => {
                  const progress = getShowProgressPercent(show.id);
                  return (
                    <div
                      key={show.id}
                      className="flex flex-col overflow-hidden rounded-xl bg-[#13181E]"
                    >
                      <button
                        type="button"
                        onClick={() => setPlayingShowId(show.id)}
                        className="group relative aspect-video w-full cursor-pointer overflow-hidden"
                      >
                        <MediaThumb
                          src={show.image}
                          alt={show.title}
                          title={show.title}
                          editorialArt={show.editorialArt}
                          className="h-full w-full"
                          imgClassName="transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                        />
                        {progress > 0 && (
                          <div className="absolute right-0 bottom-0 left-0 h-1 bg-white/20">
                            <div
                              className="h-full bg-[#F2B705]"
                              style={{width: `${progress}%`}}
                            />
                          </div>
                        )}
                      </button>

                      <div className="flex flex-1 flex-col justify-between p-5">
                        <div>
                          <div className="flex items-center gap-2 text-xs text-[#98A4B3]">
                            <span>{show.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {show.durationLabel}
                            </span>
                          </div>
                          <h3 className="mt-1.5 font-display text-lg font-semibold text-[#E8EDF2]">
                            {show.title}
                          </h3>
                        </div>

                        <div className="mt-5 flex items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => setPlayingShowId(show.id)}
                            className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#E8EDF2] px-4 py-2 text-sm font-semibold text-[#0B0E11] whitespace-nowrap transition-colors hover:bg-[#F2B705]"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            <span>{progress > 5 ? 'Weiterschauen' : 'Abspielen'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleBookmark(show.id)}
                            aria-label={`${show.title} entfernen`}
                            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#98A4B3] transition-colors hover:bg-white/6 hover:text-[#E8EDF2]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
        </>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-white/8">
        <div className="mx-auto flex max-w-[1360px] flex-col items-start justify-between gap-6 px-6 py-10 sm:flex-row sm:items-center lg:px-10">
          <div>
            <p className="font-display text-lg font-bold tracking-tight text-[#E8EDF2]">
              EntenTV
            </p>
            <p className="mt-1 text-xs text-[#98A4B3]">
              © 2026 EntenTV · Programm für Entenfreunde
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
              Live
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('sendungen')}
              className="cursor-pointer transition-colors hover:text-[#E8EDF2]"
            >
              Sendungen
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('programm')}
              className="cursor-pointer transition-colors hover:text-[#E8EDF2]"
            >
              Programm
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('merkliste')}
              className="cursor-pointer transition-colors hover:text-[#E8EDF2]"
            >
              Merkliste
            </button>
          </nav>
        </div>
      </footer>

      <VideoPlayerModal
        show={externalPlayback?.show ?? playingShow}
        streamUrl={externalPlayback?.streamUrl ?? null}
        streamError={externalPlayback?.streamError ?? null}
        initialTimeSec={
          externalPlayback
            ? 0
            : playingShow
              ? progressMap[playingShow.id]?.timeSec ?? 0
              : 0
        }
        isBookmarked={
          externalPlayback
            ? false
            : playingShow
              ? bookmarks.includes(playingShow.id)
              : false
        }
        onToggleBookmark={(id) => {
          if (!externalPlayback) handleToggleBookmark(id);
        }}
        onProgress={(id, t, d) => {
          if (!externalPlayback) handleSaveProgress(id, t, d);
        }}
        onClose={() => {
          setPlayingShowId(null);
          setExternalPlayback(null);
        }}
      />
    </div>
  );
}
