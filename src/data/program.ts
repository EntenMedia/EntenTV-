export type ShowCategory =
  | 'Alle'
  | 'Dokus'
  | 'Unterhaltung'
  | 'Ratgeber'
  | 'Kinder'
  | 'Live-Cams';

export interface Episode {
  id: string;
  number: number;
  title: string;
  durationSec: number;
  durationLabel: string;
  synopsis: string;
}

export type EditorialArtworkKind = 'waves' | 'compass' | 'acoustics';

export interface ShowItem {
  id: string;
  title: string;
  subtitle: string;
  category: Exclude<ShowCategory, 'Alle'>;
  year: number;
  ageRating: string;
  durationLabel: string;
  durationSec: number;
  image?: string;
  editorialArt?: EditorialArtworkKind;
  synopsis: string;
  location: string;
  director: string;
  featured?: boolean;
  isLive?: boolean;
  bentoSpan?: 'large' | 'standard';
  episodes: Episode[];
  audioProfile: 'pond' | 'stream' | 'night' | 'studio' | 'wind';
}

export interface LiveChannel {
  id: string;
  channelNumber: string;
  name: string;
  currentShowId: string;
  currentTitle: string;
  currentRange: string;
  nextTitle: string;
  nextStart: string;
  location: string;
  progressPercent: number;
  image: string;
  audioProfile: 'pond' | 'night' | 'wind';
  summary: string;
}

export type ScheduleDay = 'Heute' | 'Morgen' | 'Wochenende';

export interface ScheduleSlot {
  id: string;
  time: string;
  title: string;
  format: Exclude<ShowCategory, 'Alle'>;
  duration: string;
  showId: string;
  channel: string;
  description: string;
}

export type ChannelProviderId =
  | 'ardzdf'
  | 'zdfchannels'
  | 'pluto'
  | 'zattoo'
  | 'joyn'
  | 'xiaomi'
  | 'fritzbox'
  | 'm3u';

export interface ExternalChannel {
  id: string;
  cid: string;
  provider: ChannelProviderId;
  title: string;
  number?: number;
  group?: string;
  logoUrl?: string;
  streamUrl?: string;
  isMulticast?: boolean;
  sourceName?: string;
  epgTitle?: string;
  epgDescription?: string;
  epgTimeRange?: string;
  epgStartMs?: number;
  epgEndMs?: number;
  epgNextTitle?: string;
}

export interface M3uPlaylistRecord {
  id: string;
  name: string;
  sourceType: 'url' | 'file';
  url?: string;
  xmltvUrl?: string;
  enabled: boolean;
  refreshIntervalMinutes?: number;
  lastUpdated?: string;
  channels: ExternalChannel[];
}

export const HERO_SHOW_ID = 'morgennebel-am-stadtpark';

export const CATEGORIES: ShowCategory[] = [
  'Alle',
  'Dokus',
  'Unterhaltung',
  'Ratgeber',
  'Kinder',
  'Live-Cams',
];

export const SHOWS: ShowItem[] = [
  {
    id: 'morgennebel-am-stadtpark',
    title: 'Morgennebel am Stadtpark',
    subtitle: 'Vier Jahreszeiten zwischen Schilfgürtel und Parkbank',
    category: 'Dokus',
    year: 2026,
    ageRating: 'FSK 0',
    durationLabel: '42 Min',
    durationSec: 2520,
    image: '/src/assets/images/hero_morning_ducks_1798463850551.jpg',
    synopsis:
      'Kurz vor dem ersten Jogger gehört das Gewässer den Stockenten. Die Naturdokumentation begleitet ein Paar ein ganzes Jahr lang durch stilles Frühlicht, Revierkämpfe und die ruhigen Wintertage im Stadtpark.',
    location: 'Planten un Blomen, Hamburg',
    director: 'Klara Lindemann',
    featured: true,
    bentoSpan: 'large',
    audioProfile: 'pond',
    episodes: [
      {
        id: 'ms-1',
        number: 1,
        title: 'Wenn der Nebel sich hebt',
        durationSec: 2520,
        durationLabel: '42 Min',
        synopsis:
          'Im April spiegelt sich das junge Eichenlaub im glatten Teich. Die ersten Erpel ziehen ihre Kreise entlang der Uferkante.',
      },
      {
        id: 'ms-2',
        number: 2,
        title: 'Revier im Schatten der Brücke',
        durationSec: 2280,
        durationLabel: '38 Min',
        synopsis:
          'Unter der alten Steinbrücke treffen alteingesessene Stadtpark-Bewohner auf Zugvögel aus dem Norden.',
      },
      {
        id: 'ms-3',
        number: 3,
        title: 'Herbstwind und Eicheln',
        durationSec: 2400,
        durationLabel: '40 Min',
        synopsis:
          'Sobald die ersten Kastanien fallen, verändert sich das Nahrungsangebot und die Gruppe rückt enger zusammen.',
      },
    ],
  },
  {
    id: 'spaten-abends-im-studio',
    title: 'Spätabends am Teich',
    subtitle: 'Die ruhige Late-Night-Sendung mit Haltung und Quietschen',
    category: 'Unterhaltung',
    year: 2026,
    ageRating: 'FSK 6',
    durationLabel: '28 Min',
    durationSec: 1680,
    image: '/src/assets/images/show_rubber_duck_studio_1798463851523.jpg',
    synopsis:
      'Im abgedunkelten Walnuss-Studio blickt die beliebteste Quietscheente des Landes auf die Woche zurück: von kuriosen Teichmeldungen über Parkbank-Etikette bis zu ernsthaften Gesprächen über Brotverzicht.',
    location: 'Studio 2, Köln',
    director: 'Jonas Reuter',
    bentoSpan: 'standard',
    audioProfile: 'studio',
    episodes: [
      {
        id: 'sa-1',
        number: 1,
        title: 'Warum Weißbrot wirklich aus der Mode ist',
        durationSec: 1680,
        durationLabel: '28 Min',
        synopsis:
          'Ein Rückblick auf 20 Jahre Fütterungsmythen, Haferflocken-Trends und freundliche Parkschilder.',
      },
      {
        id: 'sa-2',
        number: 2,
        title: 'Gäste aus dem Nachbarteich',
        durationSec: 1800,
        durationLabel: '30 Min',
        synopsis:
          'Eine Runde über Nachbarschaftsstreit zwischen Schwänen, Teichhühnern und entspannten Laufenten.',
      },
    ],
  },
  {
    id: 'laufente-im-kuechengarten',
    title: 'Erbsen, Minze, Schnabelprobe',
    subtitle: 'Artgerecht füttern und Gärten naturnah gestalten',
    category: 'Ratgeber',
    year: 2026,
    ageRating: 'FSK 0',
    durationLabel: '24 Min',
    durationSec: 1440,
    image: '/src/assets/images/show_duck_chef_1798463851169.jpg',
    synopsis:
      'Laufente Frieda inspiziert jeden Morgen den Gartentisch. Tierärztin Dr. Nora Bergmann zeigt, welche Kräuter, Samen und Beeren Enten wirklich guttun und wie ein naturnaher Badeteich angelegt wird.',
    location: 'Münsterland',
    director: 'Timo Brenner',
    bentoSpan: 'standard',
    audioProfile: 'pond',
    episodes: [
      {
        id: 'ek-1',
        number: 1,
        title: 'Frühstück unter der Weide',
        durationSec: 1440,
        durationLabel: '24 Min',
        synopsis:
          'Frische Erbsen, Erdbeeren in Maßen und klare Wasserschalen für den perfekten Start in den Tag.',
      },
      {
        id: 'ek-2',
        number: 2,
        title: 'Schneckenhelfer im Gemüsebeet',
        durationSec: 1560,
        durationLabel: '26 Min',
        synopsis:
          'Wie Laufenten ganz ohne Chemie das Hochbeet schützen und dabei erstaunlich präzise vorgehen.',
      },
    ],
  },
  {
    id: 'ueber-den-mooren',
    title: 'Über den Mooren',
    subtitle: 'Auf den unsichtbaren Routen der Zugvögel',
    category: 'Dokus',
    year: 2025,
    ageRating: 'FSK 0',
    durationLabel: '52 Min',
    durationSec: 3120,
    image: '/src/assets/images/show_flight_migration_1798463850957.jpg',
    synopsis:
      'Luftaufnahmen über norddeutschen Flusslandschaften und weitläufigen Herbstmooren zeigen, wie Wildenten in präziser V-Formation Energie sparen und Tausende Kilometer bis ins Winterquartier zurücklegen.',
    location: 'Emsland & Ostseeküste',
    director: 'Henrik Vogt',
    bentoSpan: 'standard',
    audioProfile: 'wind',
    episodes: [
      {
        id: 'um-1',
        number: 1,
        title: 'Aufbruch bei Nordostwind',
        durationSec: 3120,
        durationLabel: '52 Min',
        synopsis:
          'Sobald die Temperaturen fallen, sammeln sich Tausende Krick- und Pfeifenten in den Flussniederungen.',
      },
      {
        id: 'um-2',
        number: 2,
        title: 'Navigation nach Sternenlicht',
        durationSec: 2880,
        durationLabel: '48 Min',
        synopsis:
          'Verhaltensbiologen erklären, wie das Magnetfeld und markante Flussläufe den Weg nach Süden weisen.',
      },
    ],
  },
  {
    id: 'die-ersten-vier-wochen',
    title: 'Die ersten vier Wochen',
    subtitle: 'Kleine Schritte am Waldbach',
    category: 'Kinder',
    year: 2026,
    ageRating: 'FSK 0',
    durationLabel: '18 Min',
    durationSec: 1080,
    image: '/src/assets/images/show_ducklings_adventure_1798463851091.jpg',
    synopsis:
      'Vier neugierige Küken erkunden gemeinsam mit ihrer Mutter zum ersten Mal die moosigen Steine am klaren Bachlauf. Ruhig erzählt, voller kleiner Entdeckungen und ideal für einen entspannten Nachmittag.',
    location: 'Schwarzwald',
    director: 'Miriam Hofstetter',
    bentoSpan: 'standard',
    audioProfile: 'stream',
    episodes: [
      {
        id: 'ev-1',
        number: 1,
        title: 'Der erste Sprung ins kühle Nass',
        durationSec: 1080,
        durationLabel: '18 Min',
        synopsis:
          'Noch wackelig auf den Schwimmhäuten, aber schon erstaunlich mutig bei der ersten Flussüberquerung.',
      },
      {
        id: 'ev-2',
        number: 2,
        title: 'Versteckspiel im Farn',
        durationSec: 1020,
        durationLabel: '17 Min',
        synopsis:
          'Wenn ein Schatten über den Bach gleitet, wissen selbst die Kleinsten sofort, was zu tun ist.',
      },
    ],
  },
  {
    id: 'nachtcam-chiemsee',
    title: 'Nachtwache am Steg',
    subtitle: 'Entschleunigtes Live-Fernsehen aus dem Voralpenland',
    category: 'Live-Cams',
    year: 2026,
    ageRating: 'FSK 0',
    durationLabel: 'Live · 24/7',
    durationSec: 3600,
    image: '/src/assets/images/show_lake_night_1798463851189.jpg',
    isLive: true,
    synopsis:
      'Ohne Schnitt, ohne Hektik: Unsere feste Uferkamera überträgt rund um die Uhr vom stillen Holzsteg. Abends versammeln sich die Enten im Schilf, während das letzte Restlicht über dem See verglüht.',
    location: 'Oberbayern',
    director: 'Außenübertragung EntenTV',
    bentoSpan: 'large',
    audioProfile: 'night',
    episodes: [
      {
        id: 'nc-1',
        number: 1,
        title: 'Live-Signal Holzsteg Ost',
        durationSec: 3600,
        durationLabel: 'Live',
        synopsis:
          'Direktübertragung mit originalem Umgebungston vom Schilfufer.',
      },
    ],
  },
  {
    id: 'akustik-des-teichs',
    title: 'Klangatlas der Gewässer',
    subtitle: 'Warum jede Entenart einen eigenen Dialekt pflegt',
    category: 'Dokus',
    year: 2025,
    ageRating: 'FSK 0',
    durationLabel: '34 Min',
    durationSec: 2040,
    editorialArt: 'acoustics',
    synopsis:
      'Eine Audio-visuelle Reise in die Lautsprache von Tafelente, Pfeifente und Eiderente. Akustiker zeichnen Unterwasser- und Schilfgeräusche zwischen Bodensee und Wattenmeer auf.',
    location: 'Bodensee & Nordsee',
    director: 'Pauline Gerber',
    bentoSpan: 'standard',
    audioProfile: 'pond',
    episodes: [
      {
        id: 'ak-1',
        number: 1,
        title: 'Pfeifen im Frühwind',
        durationSec: 2040,
        durationLabel: '34 Min',
        synopsis: 'Vom feinen Lockruf bis zum lebhaften Chorgesang im Morgenlicht.',
      },
    ],
  },
  {
    id: 'kompass-der-zugrouten',
    title: 'Nordostpassage im Herbst',
    subtitle: 'Karten, Winddaten und Rastplätze in Mitteleuropa',
    category: 'Ratgeber',
    year: 2025,
    ageRating: 'FSK 0',
    durationLabel: '22 Min',
    durationSec: 1320,
    editorialArt: 'compass',
    synopsis:
      'Wo legen Enten auf ihrem Weg über Deutschland die längsten Pausen ein? Diese Folge stellt ruhige Schutzgebiete und Beobachtungspunkte für naturbegeisterte Spaziergänger vor.',
    location: 'Elbe bis Rheinauen',
    director: 'Lukas Werner',
    bentoSpan: 'standard',
    audioProfile: 'wind',
    episodes: [
      {
        id: 'kz-1',
        number: 1,
        title: 'Rastplätze an der Mittelelbe',
        durationSec: 1320,
        durationLabel: '22 Min',
        synopsis: 'Fernglas-Tipps, beste Tageszeiten und respektvolles Abstandhalten.',
      },
    ],
  },
  {
    id: 'wellen-der-stille',
    title: 'Wellen der Stille',
    subtitle: 'Meditation am Wasser ohne Kommentar',
    category: 'Live-Cams',
    year: 2026,
    ageRating: 'FSK 0',
    durationLabel: '60 Min',
    durationSec: 3600,
    editorialArt: 'waves',
    isLive: true,
    synopsis:
      'Eine Stunde unverfälschte Wasseroberfläche, sanfte Ringe und gelegentliches Eintauchen. Perfekt zum Abschalten, Lesen oder als ruhiger Hintergrund am Abend.',
    location: 'Spreewald',
    director: 'EntenTV Ruhekanal',
    bentoSpan: 'standard',
    audioProfile: 'stream',
    episodes: [
      {
        id: 'ws-1',
        number: 1,
        title: 'Stille Schleife im Abendlicht',
        durationSec: 3600,
        durationLabel: '60 Min',
        synopsis: 'Ruhige Kameraführung über ein windstilles Fließ.',
      },
    ],
  },
];

export const LIVE_CHANNELS: LiveChannel[] = [
  {
    id: 'hauptprogramm',
    channelNumber: 'Kanal 1',
    name: 'EntenTV Hauptprogramm',
    currentShowId: 'morgennebel-am-stadtpark',
    currentTitle: 'Morgennebel am Stadtpark',
    currentRange: '20:15 – 20:57',
    nextTitle: 'Spätabends am Teich',
    nextStart: '21:00',
    location: 'Hamburg · HD',
    progressPercent: 42,
    image: '/src/assets/images/hero_morning_ducks_1798463850551.jpg',
    audioProfile: 'pond',
    summary:
      'Unsere Abenddoku läuft gerade in voller Länge. Schalte live ein oder springe direkt in die Mediathek.',
  },
  {
    id: 'teichcam',
    channelNumber: 'Kanal 2',
    name: 'Teich-Cam 24/7',
    currentShowId: 'nachtcam-chiemsee',
    currentTitle: 'Nachtwache am Steg',
    currentRange: 'Durchgehend',
    nextTitle: 'Sonnenaufgang über dem Schilf',
    nextStart: '06:12',
    location: 'Oberbayern · Live',
    progressPercent: 68,
    image: '/src/assets/images/show_lake_night_1798463851189.jpg',
    audioProfile: 'night',
    summary:
      'Ungekürztes Live-Bild vom hölzernen Bootssteg mit zuschaltbarem Gewässerklang.',
  },
];

export const SCHEDULE_BY_DAY: Record<ScheduleDay, ScheduleSlot[]> = {
  Heute: [
    {
      id: 'h-1',
      time: '18:30',
      title: 'Die ersten vier Wochen',
      format: 'Kinder',
      duration: '18 Min',
      showId: 'die-ersten-vier-wochen',
      channel: 'Kanal 1',
      description: 'Kleine Schritte am Waldbach mit der ganzen Kükenfamilie.',
    },
    {
      id: 'h-2',
      time: '19:15',
      title: 'Erbsen, Minze, Schnabelprobe',
      format: 'Ratgeber',
      duration: '24 Min',
      showId: 'laufente-im-kuechengarten',
      channel: 'Kanal 1',
      description: 'Gesunde Küche unter der Trauerweide und Gartentipps.',
    },
    {
      id: 'h-3',
      time: '20:15',
      title: 'Morgennebel am Stadtpark',
      format: 'Dokus',
      duration: '42 Min',
      showId: 'morgennebel-am-stadtpark',
      channel: 'Kanal 1',
      description: 'Hauptfilm des Abends über das ruhige Jahr der Stockenten.',
    },
    {
      id: 'h-4',
      time: '21:00',
      title: 'Spätabends am Teich',
      format: 'Unterhaltung',
      duration: '28 Min',
      showId: 'spaten-abends-im-studio',
      channel: 'Kanal 1',
      description: 'Wochenrückblick aus dem Walnuss-Studio in Köln.',
    },
    {
      id: 'h-5',
      time: '22:00',
      title: 'Nachtwache am Steg',
      format: 'Live-Cams',
      duration: 'Live',
      showId: 'nachtcam-chiemsee',
      channel: 'Kanal 2',
      description: 'Ruhige Uferübertragung in die Nacht hinein.',
    },
  ],
  Morgen: [
    {
      id: 'm-1',
      time: '08:00',
      title: 'Wellen der Stille',
      format: 'Live-Cams',
      duration: '60 Min',
      showId: 'wellen-der-stille',
      channel: 'Kanal 2',
      description: 'Ruhiger Start in den Morgen am Spreewald-Fließ.',
    },
    {
      id: 'm-2',
      time: '11:30',
      title: 'Nordostpassage im Herbst',
      format: 'Ratgeber',
      duration: '22 Min',
      showId: 'kompass-der-zugrouten',
      channel: 'Kanal 1',
      description: 'Die schönsten Rastplätze für eine herbstliche Beobachtungstour.',
    },
    {
      id: 'm-3',
      time: '15:00',
      title: 'Die ersten vier Wochen',
      format: 'Kinder',
      duration: '18 Min',
      showId: 'die-ersten-vier-wochen',
      channel: 'Kanal 1',
      description: 'Wiederholung der beliebten Nachmittagsfolge.',
    },
    {
      id: 'm-4',
      time: '20:15',
      title: 'Über den Mooren',
      format: 'Dokus',
      duration: '52 Min',
      showId: 'ueber-den-mooren',
      channel: 'Kanal 1',
      description: 'Spektakuläre Luftaufnahmen vom Herbstzug über Norddeutschland.',
    },
  ],
  Wochenende: [
    {
      id: 'w-1',
      time: '09:00',
      title: 'Erbsen, Minze, Schnabelprobe',
      format: 'Ratgeber',
      duration: '24 Min',
      showId: 'laufente-im-kuechengarten',
      channel: 'Kanal 1',
      description: 'Samstags-Ausgabe rund um den naturnahen Entengarten.',
    },
    {
      id: 'w-2',
      time: '14:00',
      title: 'Klangatlas der Gewässer',
      format: 'Dokus',
      duration: '34 Min',
      showId: 'akustik-des-teichs',
      channel: 'Kanal 1',
      description: 'Die feine Akustik unserer heimischen Entenarten.',
    },
    {
      id: 'w-3',
      time: '20:15',
      title: 'Über den Mooren',
      format: 'Dokus',
      duration: '52 Min',
      showId: 'ueber-den-mooren',
      channel: 'Kanal 1',
      description: 'Wochenend-Doku in voller Länge.',
    },
    {
      id: 'w-4',
      time: '21:15',
      title: 'Spätabends am Teich',
      format: 'Unterhaltung',
      duration: '28 Min',
      showId: 'spaten-abends-im-studio',
      channel: 'Kanal 1',
      description: 'Die Sonntagsrunde mit den kuriosesten Teichgeschichten.',
    },
  ],
};

export function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
