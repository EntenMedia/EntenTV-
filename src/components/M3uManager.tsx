import {CalendarClock, Check, Loader2, Pencil, Plus, RefreshCw, Trash2, Upload, X} from 'lucide-react';
import {useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import type {ExternalChannel, M3uPlaylistRecord} from '../data/program';

export interface XmltvEntry {
  title: string;
  description?: string;
  startMs: number;
  endMs: number;
  range?: string;
  nextTitle?: string;
}

interface M3uManagerProps {
  playlists: M3uPlaylistRecord[];
  onAddPlaylist: (record: M3uPlaylistRecord) => void;
  onUpdatePlaylist: (id: string, patch: Partial<M3uPlaylistRecord>) => void;
  onDeletePlaylist: (id: string) => void;
  onApplyXmltvEpg: (programsByKey: Record<string, XmltvEntry>, message: string) => void;
}

const REFRESH_OPTIONS = [
  {value: 0, label: 'Aus'},
  {value: 15, label: '15 Min.'},
  {value: 60, label: '60 Min.'},
  {value: 360, label: '6 Std.'},
];

function parseLocalM3uText(rawText: string, playlistName: string, playlistId: string): {
  xmltvUrl?: string;
  channels: ExternalChannel[];
} {
  const lines = rawText.split(/\r?\n/);
  const channels: ExternalChannel[] = [];
  const seen = new Set<string>();
  let xmltvUrl: string | undefined;
  let pendingName = '';
  let pendingLogo = '';
  let pendingGroup = '';
  let pendingTvgId = '';

  const parseAttrs = (line: string): Record<string, string> => {
    const out: Record<string, string> = {};
    const re = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) !== null) {
      out[m[1].toLowerCase()] = m[2];
    }
    return out;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTM3U')) {
      const attrs = parseAttrs(line);
      xmltvUrl = attrs['url-tvg'] || attrs['x-tvg-url'] || undefined;
    } else if (line.startsWith('#EXTINF')) {
      const attrs = parseAttrs(line);
      const comma = line.indexOf(',');
      pendingName = comma >= 0 ? line.slice(comma + 1).trim() : attrs['tvg-name'] || '';
      pendingLogo = attrs['tvg-logo'] || '';
      pendingGroup = attrs['group-title'] || '';
      pendingTvgId = attrs['tvg-id'] || '';
    } else if (line.startsWith('#')) {
      continue;
    } else if (/^(https?|rtp|udp|rtsp|rtmp):\/\//i.test(line)) {
      if (seen.add(line)) {
        const idx = channels.length + 1;
        const cleanTitle = pendingName || `Sender ${idx}`;
        const isMulticast = line.startsWith('rtp://') || line.startsWith('udp://');
        channels.push({
          id: `m3u-${playlistId}-${idx}`,
          cid: pendingTvgId || String(idx),
          provider: 'm3u',
          title: cleanTitle,
          number: idx,
          group: pendingGroup || playlistName,
          logoUrl: pendingLogo || undefined,
          streamUrl: line,
          isMulticast,
          sourceName: playlistName,
          epgTitle: isMulticast ? 'RTP/UDP-Stream (benötigt Android Media3)' : undefined,
        });
      }
      pendingName = '';
      pendingLogo = '';
      pendingGroup = '';
      pendingTvgId = '';
    }
  }

  return {xmltvUrl, channels};
}

export function M3uManager({
  playlists,
  onAddPlaylist,
  onUpdatePlaylist,
  onDeletePlaylist,
  onApplyXmltvEpg,
}: M3uManagerProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [xmltvUrl, setXmltvUrl] = useState('');
  const [refreshInterval, setRefreshInterval] = useState(0);
  const [busy, setBusy] = useState(false);
  const [epgBusy, setEpgBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [globalXmltvUrl, setGlobalXmltvUrl] = useState('');

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const fetchXmltv = async (targetUrl: string) => {
    const clean = targetUrl.trim();
    if (!clean) return;
    setEpgBusy(true);
    setStatus('XMLTV-EPG wird geladen...');
    try {
      const res = await fetch('/api/providers/epg/xmltv', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({url: clean}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        programsByKey?: Record<string, XmltvEntry>;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        setStatus(data.message || `XMLTV-Abruf fehlgeschlagen (HTTP ${res.status}).`);
        return;
      }
      const map = data.programsByKey ?? {};
      const msg = data.message || 'XMLTV-EPG aktualisiert.';
      onApplyXmltvEpg(map, msg);
      setStatus(msg);
    } catch {
      setStatus('XMLTV-Server nicht erreichbar.');
    } finally {
      setEpgBusy(false);
    }
  };

  const handleAddByUrl = async (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setStatus('');
    const label = name.trim() || 'Eigene M3U';
    try {
      const res = await fetch('/api/providers/m3u/fetch', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name: label, url: url.trim()}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        xmltvUrl?: string;
        channels?: ExternalChannel[];
        message?: string;
      };
      if (!res.ok || !data.ok) {
        setStatus(data.message || `Playlist konnte nicht geladen werden (HTTP ${res.status}).`);
        return;
      }
      const playlistId = `pl-${Date.now()}`;
      const channels = (data.channels ?? []).map((ch, idx) => ({
        ...ch,
        id: `m3u-${playlistId}-${idx + 1}`,
        sourceName: label,
      }));
      const effectiveXmltv = xmltvUrl.trim() || data.xmltvUrl;
      onAddPlaylist({
        id: playlistId,
        name: label,
        sourceType: 'url',
        url: url.trim(),
        xmltvUrl: effectiveXmltv,
        enabled: true,
        refreshIntervalMinutes: refreshInterval,
        lastUpdated: new Date().toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'}),
        channels,
      });
      setStatus(`${channels.length} Sender aus „${label}“ hinzugefügt.`);
      setName('');
      setUrl('');
      setXmltvUrl('');
      if (effectiveXmltv) {
        void fetchXmltv(effectiveXmltv);
      }
    } catch {
      setStatus('Server nicht erreichbar.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const raw = await file.text();
      const playlistId = `pl-${Date.now()}`;
      const label = name.trim() || file.name.replace(/\.(m3u8?|txt)$/i, '');
      const parsed = parseLocalM3uText(raw, label, playlistId);
      const effectiveXmltv = xmltvUrl.trim() || parsed.xmltvUrl;
      onAddPlaylist({
        id: playlistId,
        name: label,
        sourceType: 'file',
        xmltvUrl: effectiveXmltv,
        enabled: true,
        refreshIntervalMinutes: 0,
        lastUpdated: new Date().toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'}),
        channels: parsed.channels,
      });
      setStatus(`${parsed.channels.length} Sender aus Datei „${file.name}“ geladen.`);
      setName('');
      setXmltvUrl('');
      if (effectiveXmltv) {
        void fetchXmltv(effectiveXmltv);
      }
    } catch {
      setStatus('M3U-Datei konnte nicht gelesen werden.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleReload = async (pl: M3uPlaylistRecord) => {
    if (pl.sourceType !== 'url' || !pl.url) return;
    setBusy(true);
    setStatus('');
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
        message?: string;
      };
      if (!res.ok || !data.ok) {
        setStatus(data.message || 'Aktualisierung fehlgeschlagen.');
        return;
      }
      const channels = (data.channels ?? []).map((ch, idx) => ({
        ...ch,
        id: `m3u-${pl.id}-${idx + 1}`,
        sourceName: pl.name,
      }));
      onUpdatePlaylist(pl.id, {
        channels,
        xmltvUrl: pl.xmltvUrl || data.xmltvUrl,
        lastUpdated: new Date().toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'}),
      });
      setStatus(`${channels.length} Sender in „${pl.name}“ aktualisiert.`);
    } catch {
      setStatus('Aktualisierung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-10 rounded-2xl bg-[#13181E] p-6">
      <div className="border-b border-white/8 pb-4">
        <h3 className="font-display text-2xl font-semibold text-[#E8EDF2]">
          4. Eigene M3U-Playlisten &amp; XMLTV-EPG
        </h3>
        <p className="mt-1 text-sm text-[#98A4B3]">
          Beliebig viele Playlisten per URL oder lokaler .m3u/.m3u8-Datei einbinden (inkl. tvg-id, tvg-logo, group-title, Umbenennen, Intervall und XMLTV-Abruf).
        </p>
      </div>

      <form onSubmit={handleAddByUrl} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-4">
        <div>
          <label htmlFor="m3u-name" className="mb-1.5 block text-xs font-medium text-[#98A4B3]">
            Name der Playlist
          </label>
          <input
            id="m3u-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="z. B. Meine Sender"
            className="min-h-11 w-full rounded-lg border border-white/12 bg-[#0B0E11] px-3.5 text-sm text-[#E8EDF2] placeholder:text-[#667382] focus-visible:border-[#F2B705] focus-visible:outline-none"
          />
        </div>

        <div>
          <label htmlFor="m3u-url" className="mb-1.5 block text-xs font-medium text-[#98A4B3]">
            M3U-Adresse (URL)
          </label>
          <input
            id="m3u-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://beispiel.de/liste.m3u"
            className="min-h-11 w-full rounded-lg border border-white/12 bg-[#0B0E11] px-3.5 text-sm text-[#E8EDF2] placeholder:text-[#667382] focus-visible:border-[#F2B705] focus-visible:outline-none"
          />
        </div>

        <div>
          <label htmlFor="m3u-xmltv" className="mb-1.5 block text-xs font-medium text-[#98A4B3]">
            XMLTV-Adresse (optional)
          </label>
          <input
            id="m3u-xmltv"
            type="url"
            value={xmltvUrl}
            onChange={(e) => setXmltvUrl(e.target.value)}
            placeholder="https://beispiel.de/epg.xml.gz"
            className="min-h-11 w-full rounded-lg border border-white/12 bg-[#0B0E11] px-3.5 text-sm text-[#E8EDF2] placeholder:text-[#667382] focus-visible:border-[#F2B705] focus-visible:outline-none"
          />
        </div>

        <div>
          <label htmlFor="m3u-interval" className="mb-1.5 block text-xs font-medium text-[#98A4B3]">
            Auto-Aktualisierung
          </label>
          <select
            id="m3u-interval"
            value={refreshInterval}
            onChange={(e) => setRefreshInterval(Number(e.target.value))}
            className="min-h-11 w-full rounded-lg border border-white/12 bg-[#0B0E11] px-3.5 text-sm text-[#E8EDF2] focus-visible:border-[#F2B705] focus-visible:outline-none"
          >
            {REFRESH_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 md:col-span-4">
          <button
            type="submit"
            disabled={busy || !url.trim()}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-[#F2B705] px-5 py-2.5 text-sm font-semibold text-[#0B0E11] transition-colors hover:bg-[#F7C733] disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span>URL hinzufügen</span>
          </button>

          <input
            ref={fileRef}
            type="file"
            accept=".m3u,.m3u8,.txt,audio/x-mpegurl"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-white/14 px-4 py-2.5 text-sm font-medium text-[#E8EDF2] transition-colors hover:bg-white/6"
          >
            <Upload className="h-4 w-4" />
            <span>Lokale Datei wählen</span>
          </button>

          {status && <p className="text-xs text-[#B2BCC8]">{status}</p>}
        </div>
      </form>

      {/* Standalone XMLTV EPG loader (for FRITZ!Box & playlists lacking url-tvg) */}
      <div className="mt-6 flex flex-col gap-3 border-t border-white/8 pt-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="global-xmltv" className="mb-1.5 block text-xs font-medium text-[#98A4B3]">
            XMLTV-EPG für FRITZ!Box &amp; Playlisten laden (.xml / .xml.gz)
          </label>
          <input
            id="global-xmltv"
            type="url"
            value={globalXmltvUrl}
            onChange={(e) => setGlobalXmltvUrl(e.target.value)}
            placeholder="https://beispiel.de/rytecDE_Basic.gz"
            className="min-h-10 w-full rounded-lg border border-white/12 bg-[#0B0E11] px-3.5 text-sm text-[#E8EDF2] placeholder:text-[#667382] focus-visible:border-[#F2B705] focus-visible:outline-none"
          />
        </div>
        <button
          type="button"
          disabled={epgBusy || !globalXmltvUrl.trim()}
          onClick={() => fetchXmltv(globalXmltvUrl)}
          className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-white/14 px-4 py-2 text-xs font-medium text-[#E8EDF2] hover:bg-white/6 disabled:opacity-50"
        >
          {epgBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarClock className="h-3.5 w-3.5" />}
          <span>XMLTV EPG laden</span>
        </button>
      </div>

      {playlists.length > 0 && (
        <div className="mt-6 divide-y divide-white/8 border-t border-white/8">
          {playlists.map((pl) => (
            <div key={pl.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div className="min-w-0 flex-1">
                {renamingId === pl.id ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      aria-label="Neuer Playlist-Name"
                      className="h-9 rounded-lg border border-[#F2B705]/60 bg-[#0B0E11] px-3 text-sm text-[#E8EDF2] focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label="Umbenennung speichern"
                      onClick={() => {
                        if (renameDraft.trim()) {
                          onUpdatePlaylist(pl.id, {name: renameDraft.trim()});
                        }
                        setRenamingId(null);
                      }}
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg bg-[#F2B705] text-[#0B0E11]"
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Abbrechen"
                      onClick={() => setRenamingId(null)}
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/12 text-[#98A4B3]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <p className="font-display text-base font-semibold text-[#E8EDF2]">
                    {pl.name}
                  </p>
                )}
                <p className="mt-0.5 truncate text-xs text-[#98A4B3]">
                  {pl.channels.length} Sender · {pl.sourceType === 'url' ? pl.url : 'Lokale Datei'}
                  {pl.lastUpdated ? ` · Aktualisiert ${pl.lastUpdated}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {pl.sourceType === 'url' && (
                  <select
                    aria-label={`Intervall für ${pl.name}`}
                    value={pl.refreshIntervalMinutes ?? 0}
                    onChange={(e) =>
                      onUpdatePlaylist(pl.id, {refreshIntervalMinutes: Number(e.target.value)})
                    }
                    className="h-9 rounded-lg border border-white/12 bg-[#0B0E11] px-2 text-xs text-[#E8EDF2]"
                  >
                    {REFRESH_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}
                {pl.xmltvUrl && (
                  <button
                    type="button"
                    disabled={epgBusy}
                    onClick={() => fetchXmltv(pl.xmltvUrl!)}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-white/12 px-2.5 text-xs text-[#E8EDF2] hover:bg-white/8"
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    <span>EPG</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`${pl.name} umbenennen`}
                  onClick={() => {
                    setRenamingId(pl.id);
                    setRenameDraft(pl.name);
                  }}
                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/12 text-[#E8EDF2] hover:bg-white/8"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={pl.enabled}
                  onClick={() => onUpdatePlaylist(pl.id, {enabled: !pl.enabled})}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium ${
                    pl.enabled
                      ? 'bg-[#F2B705]/15 text-[#F2B705]'
                      : 'bg-white/8 text-[#98A4B3]'
                  }`}
                >
                  {pl.enabled ? 'Ein' : 'Aus'}
                </button>
                {pl.sourceType === 'url' && (
                  <button
                    type="button"
                    aria-label={`${pl.name} neu laden`}
                    onClick={() => handleReload(pl)}
                    className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/12 text-[#E8EDF2] hover:bg-white/8"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`${pl.name} löschen`}
                  onClick={() => onDeletePlaylist(pl.id)}
                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/12 text-[#98A4B3] hover:bg-white/8 hover:text-[#E8EDF2]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
