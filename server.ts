import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import zlib from 'node:zlib';
import express, {type Request, type Response} from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Strict outbound allowlist hosts — no arbitrary user-supplied URLs.
const ZATTOO_BASE = 'https://zattoo.com';
const JOYN_AUTH_BASE = 'https://auth.joyn.de';
const AVM_M3U_URL = 'http://download.avm.de/tv/1/m3u/zdf.m3u';
const REQUEST_TIMEOUT_MS = 8000;
const FRITZBOX_TIMEOUT_MS = 5000;

export interface ProviderChannel {
  id: string;
  cid: string;
  provider: 'ardzdf' | 'zdfchannels' | 'pluto' | 'zattoo' | 'joyn' | 'xiaomi' | 'fritzbox' | 'm3u';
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

interface ZattooSessionState {
  connected: boolean;
  emailMasked: string;
  cookies: Map<string, string>;
  powerGuideHash: string | null;
  channels: ProviderChannel[];
  updatedAt: string;
}

interface JoynSessionState {
  connected: boolean;
  emailMasked: string;
  updatedAt: string;
}

interface AppSession {
  id: string;
  createdAt: number;
  zattoo: ZattooSessionState | null;
  joyn: JoynSessionState | null;
}

// Volatile in-memory session store only.
// Credentials (passwords) are never persisted or cached.
const sessions = new Map<string, AppSession>();
const SESSION_TTL_MS = 1000 * 60 * 60 * 6;

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function sanitizeMessage(raw: string, secrets: string[]): string {
  let text = raw || '';
  for (const secret of secrets) {
    if (secret && secret.length >= 3) {
      text = text.split(secret).join('[entfernt]');
    }
  }
  return text.slice(0, 260);
}

function getBearerSessionId(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  return token;
}

function getOrCreateSession(req: Request): AppSession {
  const now = Date.now();
  // Prune expired sessions
  for (const [key, sess] of sessions.entries()) {
    if (now - sess.createdAt > SESSION_TTL_MS) {
      sessions.delete(key);
    }
  }

  const existingId = getBearerSessionId(req);
  if (existingId && sessions.has(existingId)) {
    return sessions.get(existingId)!;
  }

  const id = crypto.randomBytes(32).toString('hex');
  const created: AppSession = {
    id,
    createdAt: now,
    zattoo: null,
    joyn: null,
  };
  sessions.set(id, created);
  return created;
}

function storeResponseCookies(jar: Map<string, string>, res: globalThis.Response) {
  const headersObj = res.headers as unknown as {
    getSetCookie?: () => string[];
    get: (name: string) => string | null;
  };
  const setCookies =
    typeof headersObj.getSetCookie === 'function'
      ? headersObj.getSetCookie()
      : headersObj.get('set-cookie')
        ? [headersObj.get('set-cookie') as string]
        : [];

  for (const cookieStr of setCookies) {
    const firstPart = cookieStr.split(';')[0]?.trim();
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const val = firstPart.slice(eqIdx + 1).trim();
    if (name && val) {
      jar.set(name, val);
    }
  }
}

function formatCookieHeader(jar: Map<string, string>): string {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      redirect: 'follow',
    });
  } finally {
    clearTimeout(timer);
  }
}

function formatTimeRange(startSec?: number, endSec?: number): string | undefined {
  if (!startSec || !endSec) return undefined;
  const fmt = (sec: number) =>
    new Date(sec * 1000).toLocaleTimeString('de-DE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  return `${fmt(startSec)} – ${fmt(endSec)}`;
}

async function fetchZattooAppToken(jar: Map<string, string>): Promise<{
  token: string | null;
  status: number;
  error?: string;
}> {
  try {
    const tokenRes = await fetchWithTimeout(`${ZATTOO_BASE}/token/json`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) EntenTV/1.0',
      },
    });
    storeResponseCookies(jar, tokenRes);

    if (tokenRes.ok) {
      const json = (await tokenRes.json()) as {session_token?: string};
      if (json?.session_token) {
        return {token: json.session_token, status: tokenRes.status};
      }
    }

    // Fallback: inspect login page HTML for window.appConfig / app_tid (pvr.zattoo style)
    const htmlRes = await fetchWithTimeout(`${ZATTOO_BASE}/login`, {
      method: 'GET',
      headers: {
        Accept: 'text/html',
        Cookie: formatCookieHeader(jar),
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) EntenTV/1.0',
      },
    });
    storeResponseCookies(jar, htmlRes);
    if (!htmlRes.ok) {
      return {
        token: null,
        status: htmlRes.status,
        error: `Zattoo-Token-Abruf fehlgeschlagen (HTTP ${htmlRes.status}).`,
      };
    }
    const html = await htmlRes.text();
    const match =
      html.match(/window\.appToken\s*=\s*['"]([a-f0-9-]+)['"]/i) ??
      html.match(/"app_tid"\s*:\s*"([a-f0-9-]+)"/i);

    if (match?.[1]) {
      return {token: match[1], status: htmlRes.status};
    }

    return {
      token: null,
      status: htmlRes.status,
      error: `Zattoo-App-Token konnte nicht aus der Antwort ermittelt werden (HTTP ${htmlRes.status}).`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Netzwerkfehler';
    return {
      token: null,
      status: 502,
      error: `Zattoo nicht erreichbar: ${message}`,
    };
  }
}

async function fetchZattooChannelsAndEpg(
  jar: Map<string, string>,
  powerGuideHash: string
): Promise<ProviderChannel[]> {
  try {
    const channelsRes = await fetchWithTimeout(
      `${ZATTOO_BASE}/zapi/v2/cached/channels/${encodeURIComponent(powerGuideHash)}?details=False`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Cookie: formatCookieHeader(jar),
          'User-Agent': 'Mozilla/5.0 (Linux; Android 13) EntenTV/1.0',
        },
      }
    );
    if (!channelsRes.ok) return [];
    const data = (await channelsRes.json()) as {
      channel_groups?: Array<{
        channels?: Array<{
          cid?: string;
          id?: string;
          title?: string;
          qualities?: Array<{logo_white_84?: string; logo_black_84?: string}>;
        }>;
      }>;
    };

    const epgMap = new Map<string, {title: string; range?: string}>();
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const endSec = nowSec + 60 * 60 * 3;
      const epgRes = await fetchWithTimeout(
        `${ZATTOO_BASE}/zapi/v2/cached/program/power_guide/${encodeURIComponent(powerGuideHash)}?start=${nowSec}&end=${endSec}&complete=False`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Cookie: formatCookieHeader(jar),
            'User-Agent': 'Mozilla/5.0 (Linux; Android 13) EntenTV/1.0',
          },
        }
      );
      if (epgRes.ok) {
        const epgJson = (await epgRes.json()) as {
          channels?: Array<{
            cid?: string;
            programs?: Array<{t?: string; s?: number; e?: number}>;
          }>;
        };
        for (const ch of epgJson.channels ?? []) {
          const current = (ch.programs ?? []).find(
            (p) => (p.s ?? 0) <= nowSec && (p.e ?? 0) >= nowSec
          ) ?? ch.programs?.[0];
          if (ch.cid && current?.t) {
            epgMap.set(ch.cid, {
              title: current.t,
              range: formatTimeRange(current.s, current.e),
            });
          }
        }
      }
    } catch {
      // EPG is optional if channel list succeeded
    }

    const seen = new Set<string>();
    const list: ProviderChannel[] = [];
    for (const group of data.channel_groups ?? []) {
      for (const ch of group.channels ?? []) {
        const cid = ch.cid ?? ch.id;
        if (!cid || !ch.title || seen.has(cid)) continue;
        seen.add(cid);
        const logoPath = ch.qualities?.[0]?.logo_white_84;
        const logoUrl = logoPath
          ? logoPath.startsWith('http')
            ? logoPath
            : `https://images.zattic.com${logoPath}`
          : undefined;
        const epg = epgMap.get(cid);
        list.push({
          id: `zattoo-${cid}`,
          cid,
          provider: 'zattoo',
          title: ch.title,
          logoUrl,
          epgTitle: epg?.title,
          epgTimeRange: epg?.range,
        });
      }
    }
    return list;
  } catch {
    return [];
  }
}

function parseM3uPlaylist(
  rawText: string,
  provider: 'fritzbox' | 'm3u' = 'fritzbox',
  sourceName?: string
): {xmltvUrl?: string; channels: ProviderChannel[]} {
  const lines = rawText.split(/\r?\n/);
  const results: ProviderChannel[] = [];
  const seenUrls = new Set<string>();
  let xmltvUrl: string | undefined;
  let pendingTitle = '';
  let pendingLogo = '';
  let pendingGroup = '';
  let pendingTvgId = '';

  const attrRegex = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
  const parseAttrs = (input: string): Record<string, string> => {
    const out: Record<string, string> = {};
    let m: RegExpExecArray | null;
    attrRegex.lastIndex = 0;
    while ((m = attrRegex.exec(input)) !== null) {
      out[m[1].toLowerCase()] = m[2];
    }
    return out;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTM3U')) {
      const attrs = parseAttrs(line);
      xmltvUrl = attrs['url-tvg'] || attrs['x-tvg-url'] || undefined;
      continue;
    }

    if (line.startsWith('#EXTINF')) {
      const attrs = parseAttrs(line);
      const commaIdx = line.indexOf(',');
      pendingTitle = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : attrs['tvg-name'] || '';
      pendingLogo = attrs['tvg-logo'] || '';
      pendingGroup = attrs['group-title'] || '';
      pendingTvgId = attrs['tvg-id'] || '';
      continue;
    }

    if (line.startsWith('#')) continue;

    if (
      line.startsWith('rtp://') ||
      line.startsWith('http://') ||
      line.startsWith('https://') ||
      line.startsWith('udp://') ||
      line.startsWith('rtsp://') ||
      line.startsWith('rtmp://')
    ) {
      if (seenUrls.has(line)) {
        pendingTitle = '';
        pendingLogo = '';
        pendingGroup = '';
        pendingTvgId = '';
        continue;
      }
      seenUrls.add(line);

      const isMulticast = line.startsWith('rtp://') || line.startsWith('udp://');
      const idx = results.length + 1;
      const rawTitle = pendingTitle || `Sender ${idx}`;

      let number: number | undefined = idx;
      let cleanTitle = rawTitle;
      if (provider === 'fritzbox') {
        const numMatch = rawTitle.match(/^\((\d+)\)\s*(.+)$/);
        if (numMatch) {
          number = Number(numMatch[1]);
          cleanTitle = numMatch[2].trim();
        }
      }

      results.push({
        id: `${provider}-${pendingTvgId || number || idx}-${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        cid: String(pendingTvgId || number || idx),
        provider,
        title: cleanTitle,
        number,
        group:
          pendingGroup ||
          (provider === 'fritzbox'
            ? cleanTitle.toUpperCase().includes('HD')
              ? 'FRITZ!Box HD'
              : 'FRITZ!Box SD'
            : sourceName || 'Eigene Playlist'),
        logoUrl: pendingLogo || undefined,
        streamUrl: line,
        isMulticast,
        sourceName: sourceName || (provider === 'fritzbox' ? 'FRITZ!Box Live TV' : 'Eigene M3U'),
        epgTitle: isMulticast
          ? 'RTP-Multicast (benötigt Android Media3 & Heimnetz)'
          : undefined,
      });

      pendingTitle = '';
      pendingLogo = '';
      pendingGroup = '';
      pendingTvgId = '';
    }
  }

  if (provider === 'fritzbox') {
    results.sort((a, b) => (a.number ?? 9999) - (b.number ?? 9999));
  }

  return {xmltvUrl, channels: results};
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^0\./.test(host)) return true;
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({limit: '16kb'}));

// Validate same-origin / non-empty content safely for API mutations
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

app.get('/api/providers/status', (req: Request, res: Response) => {
  const sid = getBearerSessionId(req);
  const sess = sid ? sessions.get(sid) : undefined;
  res.json({
    sessionActive: Boolean(sess),
    runtime: 'web-cloud',
    keystoreAvailable: false,
    media3MulticastAvailable: false,
    zattoo: sess?.zattoo
      ? {
          connected: sess.zattoo.connected,
          emailMasked: sess.zattoo.emailMasked,
          channelCount: sess.zattoo.channels.length,
          channels: sess.zattoo.channels,
          updatedAt: sess.zattoo.updatedAt,
        }
      : {connected: false, channelCount: 0, channels: []},
    joyn: sess?.joyn
      ? {
          connected: sess.joyn.connected,
          emailMasked: sess.joyn.emailMasked,
          updatedAt: sess.joyn.updatedAt,
        }
      : {connected: false},
  });
});

// 1. Zattoo Login (follows pvr.zattoo flow: token -> session/hello -> account/login -> channels/EPG)
app.post('/api/providers/zattoo/login', async (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({
      ok: false,
      statusCode: 400,
      message: 'Bitte E-Mail und Passwort für Zattoo eingeben.',
    });
    return;
  }

  const jar = new Map<string, string>();
  const secrets = [password];

  try {
    // Step 1: Retrieve app_tid / client_app_token
    const appTokenResult = await fetchZattooAppToken(jar);
    if (!appTokenResult.token) {
      res.status(appTokenResult.status >= 400 ? appTokenResult.status : 502).json({
        ok: false,
        statusCode: appTokenResult.status,
        message: sanitizeMessage(
          appTokenResult.error ?? 'Zattoo-App-Token nicht erhalten.',
          secrets
        ),
      });
      return;
    }

    // Step 2: /zapi/v2/session/hello
    const helloBody = new URLSearchParams({
      client_app_token: appTokenResult.token,
      uuid: crypto.randomUUID(),
      lang: 'de',
      format: 'json',
    });

    const helloRes = await fetchWithTimeout(`${ZATTOO_BASE}/zapi/v2/session/hello`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        Cookie: formatCookieHeader(jar),
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) EntenTV/1.0',
      },
      body: helloBody.toString(),
    });
    storeResponseCookies(jar, helloRes);

    if (!helloRes.ok) {
      res.status(helloRes.status).json({
        ok: false,
        statusCode: helloRes.status,
        message: `Zattoo session/hello abgelehnt (HTTP ${helloRes.status}).`,
      });
      return;
    }

    // Step 3: /zapi/v2/account/login
    const loginBody = new URLSearchParams({
      login: email,
      password,
      remember: 'true',
      format: 'json',
    });

    const loginRes = await fetchWithTimeout(`${ZATTOO_BASE}/zapi/v2/account/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        Cookie: formatCookieHeader(jar),
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) EntenTV/1.0',
      },
      body: loginBody.toString(),
    });
    storeResponseCookies(jar, loginRes);

    const loginJson = (await loginRes.json().catch(() => ({}))) as {
      active?: boolean;
      success?: boolean;
      message?: string;
      session?: {power_guide_hash?: string};
      account?: {login?: string};
    };

    if (!loginRes.ok || loginJson.success === false || loginJson.active === false) {
      res.status(loginRes.status >= 400 ? loginRes.status : 401).json({
        ok: false,
        statusCode: loginRes.status >= 400 ? loginRes.status : 401,
        message: sanitizeMessage(
          `Zattoo-Anmeldung abgelehnt (HTTP ${loginRes.status})${
            loginJson.message ? `: ${loginJson.message}` : '.'
          }`,
          secrets
        ),
      });
      return;
    }

    const powerGuideHash = loginJson.session?.power_guide_hash ?? null;
    const channels = powerGuideHash
      ? await fetchZattooChannelsAndEpg(jar, powerGuideHash)
      : [];

    const session = getOrCreateSession(req);
    session.zattoo = {
      connected: true,
      emailMasked: maskEmail(email),
      cookies: jar,
      powerGuideHash,
      channels,
      updatedAt: new Date().toISOString(),
    };

    res.json({
      ok: true,
      statusCode: loginRes.status,
      sessionToken: session.id,
      emailMasked: session.zattoo.emailMasked,
      channelCount: channels.length,
      channels,
      message: `Mit Zattoo verbunden. ${channels.length} Sender geladen.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Verbindungsfehler';
    res.status(502).json({
      ok: false,
      statusCode: 502,
      message: sanitizeMessage(`Zattoo nicht erreichbar: ${msg}`, secrets),
    });
  }
});

app.post('/api/providers/zattoo/logout', async (req: Request, res: Response) => {
  const sid = getBearerSessionId(req);
  const sess = sid ? sessions.get(sid) : undefined;
  if (sess?.zattoo) {
    try {
      await fetchWithTimeout(`${ZATTOO_BASE}/zapi/v2/account/logout`, {
        method: 'POST',
        headers: {
          Cookie: formatCookieHeader(sess.zattoo.cookies),
          Accept: 'application/json',
        },
      });
    } catch {
      // Clear local session regardless of upstream reachability
    }
    sess.zattoo = null;
  }
  res.json({ok: true, message: 'Bei Zattoo abgemeldet.'});
});

app.post('/api/providers/zattoo/watch', async (req: Request, res: Response) => {
  const sid = getBearerSessionId(req);
  const sess = sid ? sessions.get(sid) : undefined;
  const cid = typeof req.body?.cid === 'string' ? req.body.cid.trim() : '';

  if (!sess?.zattoo?.connected) {
    res.status(401).json({
      ok: false,
      statusCode: 401,
      message: 'Nicht bei Zattoo angemeldet (HTTP 401).',
    });
    return;
  }
  if (!cid || !/^[a-zA-Z0-9._-]+$/.test(cid)) {
    res.status(400).json({
      ok: false,
      statusCode: 400,
      message: 'Ungültige Senderkennung (HTTP 400).',
    });
    return;
  }

  try {
    const body = new URLSearchParams({
      cid,
      stream_type: 'hls',
      https_watch_urls: 'True',
    });
    const watchRes = await fetchWithTimeout(`${ZATTOO_BASE}/zapi/watch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        Cookie: formatCookieHeader(sess.zattoo.cookies),
      },
      body: body.toString(),
    });
    const data = (await watchRes.json().catch(() => ({}))) as {
      success?: boolean;
      stream?: {url?: string; watch_urls?: Array<{url?: string}>};
    };

    if (!watchRes.ok || data.success === false) {
      res.status(watchRes.status >= 400 ? watchRes.status : 403).json({
        ok: false,
        statusCode: watchRes.status >= 400 ? watchRes.status : 403,
        message: `Zattoo-Stream nicht freigegeben (HTTP ${watchRes.status}).`,
      });
      return;
    }

    const url = data.stream?.watch_urls?.[0]?.url ?? data.stream?.url;
    if (!url || !/^https?:\/\//.test(url)) {
      res.status(502).json({
        ok: false,
        statusCode: 502,
        message: 'Zattoo lieferte keine abspielbare Stream-URL.',
      });
      return;
    }

    res.json({ok: true, streamUrl: url});
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Verbindungsfehler';
    res.status(502).json({
      ok: false,
      statusCode: 502,
      message: `Stream-Abruf fehlgeschlagen: ${msg}`,
    });
  }
});

// 2. Joyn Login (honest status: grayjay-source-joyn only covers anonymous tokens;
// official email/password login requires network capture from the native Joyn client.)
app.post('/api/providers/joyn/login', async (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({
      ok: false,
      statusCode: 400,
      message: 'Bitte E-Mail und Passwort für Joyn eingeben.',
    });
    return;
  }

  // Probe reachability of auth.joyn.de without sending credentials to an unverified endpoint
  let probeStatus: number | null = null;
  try {
    const probe = await fetchWithTimeout(
      JOYN_AUTH_BASE,
      {
        method: 'GET',
        headers: {Accept: 'application/json'},
      },
      4500
    );
    probeStatus = probe.status;
  } catch {
    probeStatus = null;
  }

  const probeInfo =
    probeStatus !== null ? ` auth.joyn.de antwortete mit HTTP ${probeStatus}.` : ' auth.joyn.de war von diesem Server nicht erreichbar.';

  res.status(501).json({
    ok: false,
    statusCode: 501,
    message: `Joyn-Konto-Login nicht implementiert (HTTP 501): Die Vorlage grayjay-source-joyn deckt nur anonyme Tokens ab. Der echte E-Mail/Passwort-Ablauf erfordert einen Netzwerkmitschnitt des offiziellen Joyn-Clients. Zugangsdaten wurden nicht gesendet und nicht gespeichert.${probeInfo}`,
  });
});

app.post('/api/providers/joyn/logout', (req: Request, res: Response) => {
  const sid = getBearerSessionId(req);
  const sess = sid ? sessions.get(sid) : undefined;
  if (sess) {
    sess.joyn = null;
  }
  res.json({ok: true, message: 'Bei Joyn abgemeldet.'});
});

// 3. FRITZ!Box Live TV scan (official AVM M3U playlist; no password required)
app.post('/api/providers/fritzbox/scan', async (_req: Request, res: Response) => {
  try {
    const m3uRes = await fetchWithTimeout(
      AVM_M3U_URL,
      {
        method: 'GET',
        headers: {Accept: 'audio/x-mpegurl, text/plain, */*'},
      },
      FRITZBOX_TIMEOUT_MS
    );

    if (!m3uRes.ok) {
      res.status(m3uRes.status).json({
        ok: false,
        statusCode: m3uRes.status,
        channels: [],
        message: `AVM-Senderliste nicht abrufbar (HTTP ${m3uRes.status}).`,
      });
      return;
    }

    const rawText = await m3uRes.text();
    const {channels} = parseM3uPlaylist(rawText, 'fritzbox', 'FRITZ!Box Live TV');

    res.json({
      ok: true,
      statusCode: m3uRes.status,
      sourceUrl: AVM_M3U_URL,
      channels,
      multicastSupported: false,
      homeNetworkReachable: false,
      message: `${channels.length} Sender aus der AVM-Liste geladen. Hinweis: Der RTP-Multicast-Teststream (rtp://QUELLE@GRUPPE:PORT mit MulticastLock/Media3) und die Heimnetz-Prüfung können im Browser bzw. Cloud-Server nicht ausgeführt werden — dafür ist die native Android-App im lokalen FRITZ!Box-WLAN nötig.`,
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    res.status(isAbort ? 504 : 502).json({
      ok: false,
      statusCode: isAbort ? 504 : 502,
      channels: [],
      multicastSupported: false,
      homeNetworkReachable: false,
      message: isAbort
        ? 'Zeitüberschreitung (5 Sek.): AVM-Senderliste hat nicht rechtzeitig geantwortet.'
        : 'AVM-Senderliste konnte von diesem Server nicht geladen werden.',
    });
  }
});

// 4. ARD & ZDF open HLS streams (via MediathekView live-streams.json referenced by Axel-Erfurt gist + mediathekviewweb.de/api/query)
app.get('/api/providers/ardzdf/channels', async (_req: Request, res: Response) => {
  try {
    const collected = new Map<string, ProviderChannel>();
    const priorityOrder = [
      'Das Erste',
      'ARD',
      'ZDF',
      'ZDFneo',
      'ZDF.neo',
      'ZDFinfo',
      'ZDF.info',
      '3Sat',
      '3sat',
      'ARTE',
      'arte',
      'Phoenix',
      'phoenix',
      'KiKA',
      'ONE',
      'ARD-alpha',
      'tagesschau24',
      'BR',
      'NDR',
      'WDR',
      'SWR',
      'MDR',
      'rbb',
      'HR',
      'SR',
      'DW',
    ];

    const seenUrls = new Set<string>();
    const addStream = (rawName: string, streamUrl: string, desc?: string, tvgId?: string) => {
      const cleanName = rawName.trim().replace(/\s*Livestream$/i, '');
      if (!cleanName || !streamUrl || !/^https?:\/\//.test(streamUrl)) return;
      const safeUrl = streamUrl.startsWith('http://')
        ? streamUrl.replace('http://', 'https://')
        : streamUrl;
      if (!safeUrl.includes('.m3u8')) return;
      const slug = cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (!slug || collected.has(slug) || seenUrls.has(safeUrl)) return;
      seenUrls.add(safeUrl);
      collected.set(slug, {
        id: `ardzdf-${slug}`,
        cid: tvgId || slug,
        provider: 'ardzdf',
        title: cleanName,
        group: 'ARD & ZDF',
        streamUrl: safeUrl,
        sourceName: 'ARD & ZDF (HLS)',
        epgTitle: desc || 'Offener Livestream',
      });
    };

    // Source 0: DigiH M3U gist from Section 10 (provides tvg-ID for XMLTV matching)
    try {
      const digiRes = await fetchWithTimeout(
        'https://gist.githubusercontent.com/DigiH/0203e9fc9175ea1b891177b9492701b8/raw',
        {method: 'GET', headers: {Accept: 'text/plain'}},
        REQUEST_TIMEOUT_MS
      );
      if (digiRes.ok) {
        const text = await digiRes.text();
        const lines = text.split(/\r?\n/);
        let pName = '';
        let pTvgId = '';
        let pLogo = '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (line.startsWith('#EXTINF')) {
            const idMatch = line.match(/tvg-ID="([^"]*)"/i);
            const logoMatch = line.match(/tvg-logo="([^"]*)"/i);
            pTvgId = idMatch?.[1] || '';
            pLogo = logoMatch?.[1] || '';
            const comma = line.indexOf(',');
            pName = comma >= 0 ? line.slice(comma + 1).trim() : '';
          } else if (line.startsWith('http') && line.includes('.m3u8')) {
            if (pName) {
              addStream(pName, line, 'Offener Livestream', pTvgId);
              const pSlug = pName
                .trim()
                .replace(/\s*Livestream$/i, '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '');
              const existing = collected.get(pSlug);
              if (existing && pLogo && !existing.logoUrl) existing.logoUrl = pLogo;
            }
            pName = '';
            pTvgId = '';
            pLogo = '';
          }
        }
      }
    } catch {
      // Continue with MediathekView sources below
    }

    // Source A: MediathekView live-streams.json (referenced directly by Axel-Erfurt Gist in Section 10)
    try {
      const liveRes = await fetchWithTimeout(
        'https://raw.githubusercontent.com/mediathekview/MServer/master/dist/live-streams.json',
        {method: 'GET', headers: {Accept: 'text/plain'}},
        REQUEST_TIMEOUT_MS
      );
      if (liveRes.ok) {
        const text = await liveRes.text();
        // File has repeated "X": [...] entries; parse every "X" array line safely
        const rowRegex = /"X"\s*:\s*\[\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"(?:[^[]*?)(https?:\/\/[^"]+\.m3u8[^"]*)/g;
        let match: RegExpExecArray | null;
        while ((match = rowRegex.exec(text)) !== null) {
          const sender = match[1] || '';
          const title = match[3] || sender;
          const url = match[4];
          addStream(title || sender, url, `${sender} Livestream`);
        }
      }
    } catch {
      // Fallback to Source B below
    }

    // Source B: mediathekviewweb.de/api/query (from Section 10)
    try {
      const mvwRes = await fetchWithTimeout(
        'https://mediathekviewweb.de/api/query',
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json', Accept: 'application/json'},
          body: JSON.stringify({
            queries: [{fields: ['topic'], query: 'Livestream'}],
            size: 40,
            sortBy: 'timestamp',
            sortOrder: 'desc',
          }),
        },
        REQUEST_TIMEOUT_MS
      );
      if (mvwRes.ok) {
        const data = (await mvwRes.json()) as {
          result?: {
            results?: Array<{
              channel?: string;
              title?: string;
              url_video_hd?: string;
              url_video?: string;
            }>;
          };
        };
        for (const item of data.result?.results ?? []) {
          const url = item.url_video_hd || item.url_video || '';
          if (url.includes('.m3u8')) {
            addStream(item.title || item.channel || '', url, item.channel);
          }
        }
      }
    } catch {
      // Keep whatever Source A yielded
    }

    const channels = Array.from(collected.values()).sort((a, b) => {
      const ia = priorityOrder.findIndex((p) => a.title.toLowerCase().includes(p.toLowerCase()));
      const ib = priorityOrder.findIndex((p) => b.title.toLowerCase().includes(p.toLowerCase()));
      const ra = ia === -1 ? 999 : ia;
      const rb = ib === -1 ? 999 : ib;
      if (ra !== rb) return ra - rb;
      return a.title.localeCompare(b.title, 'de');
    }).map((ch, idx) => ({...ch, number: idx + 1}));

    res.json({
      ok: channels.length > 0,
      statusCode: channels.length > 0 ? 200 : 502,
      channels,
      message:
        channels.length > 0
          ? `${channels.length} offene ARD/ZDF-Livestreams geladen.`
          : 'Keine ARD/ZDF-Livestreams erreichbar.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Verbindungsfehler';
    res.status(502).json({
      ok: false,
      statusCode: 502,
      channels: [],
      message: `ARD/ZDF-Abruf fehlgeschlagen: ${msg}`,
    });
  }
});

// 5. Pluto TV Deutschland (real boot.pluto.tv/v4/start + guide/channels + timelines EPG)
app.get('/api/providers/pluto/channels', async (_req: Request, res: Response) => {
  try {
    const clientId = crypto.randomUUID();
    const bootUrl =
      'https://boot.pluto.tv/v4/start' +
      `?appName=web&appVersion=8.0.0&deviceVersion=120.0.0&deviceModel=web&deviceMake=chrome&deviceType=web&clientID=${clientId}&clientModelNumber=1.0.0&serverSideAds=false`;

    const bootRes = await fetchWithTimeout(bootUrl, {
      method: 'GET',
      headers: {Accept: 'application/json'},
    });
    if (!bootRes.ok) {
      res.status(bootRes.status).json({
        ok: false,
        statusCode: bootRes.status,
        channels: [],
        message: `Pluto TV Session fehlgeschlagen (HTTP ${bootRes.status}).`,
      });
      return;
    }

    const bootJson = (await bootRes.json()) as {
      sessionToken?: string;
      servers?: {stitcher?: string};
    };
    const token = bootJson.sessionToken;
    const stitcher =
      bootJson.servers?.stitcher ||
      'https://cfd-v4-service-channel-stitcher-use1-1.prd.pluto.tv';

    if (!token) {
      res.status(502).json({
        ok: false,
        statusCode: 502,
        channels: [],
        message: 'Pluto TV lieferte kein Session-Token.',
      });
      return;
    }

    const chRes = await fetchWithTimeout(
      'https://service-channels.clusters.pluto.tv/v2/guide/channels?limit=200',
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      }
    );

    if (!chRes.ok) {
      res.status(chRes.status).json({
        ok: false,
        statusCode: chRes.status,
        channels: [],
        message: `Pluto TV Kanalliste fehlgeschlagen (HTTP ${chRes.status}).`,
      });
      return;
    }

    const chJson = (await chRes.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        number?: number;
        category?: string;
      }>;
    };

    // Fetch current + next EPG timelines
    const epgMap = new Map<
      string,
      {
        title: string;
        description?: string;
        range?: string;
        startMs?: number;
        endMs?: number;
        nextTitle?: string;
      }
    >();

    try {
      const startIso = new Date().toISOString();
      const tlRes = await fetchWithTimeout(
        `https://service-channels.clusters.pluto.tv/v2/guide/timelines?start=${encodeURIComponent(startIso)}&duration=240&limit=200`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        }
      );
      if (tlRes.ok) {
        const tlJson = (await tlRes.json()) as {
          data?: Array<{
            channelId?: string;
            timelines?: Array<{
              title?: string;
              start?: string;
              stop?: string;
              episode?: {description?: string};
            }>;
          }>;
        };
        for (const item of tlJson.data ?? []) {
          const cur = item.timelines?.[0];
          const next = item.timelines?.[1];
          if (!item.channelId || !cur?.title) continue;
          const startMs = cur.start ? Date.parse(cur.start) : undefined;
          const endMs = cur.stop ? Date.parse(cur.stop) : undefined;
          epgMap.set(item.channelId, {
            title: cur.title,
            description: cur.episode?.description,
            startMs,
            endMs,
            range:
              startMs && endMs
                ? formatTimeRange(Math.floor(startMs / 1000), Math.floor(endMs / 1000))
                : undefined,
            nextTitle: next?.title,
          });
        }
      }
    } catch {
      // EPG optional
    }

    const channels: ProviderChannel[] = (chJson.data ?? [])
      .filter((ch) => ch.id && ch.name)
      .map((ch, idx) => {
        const cid = ch.id as string;
        const epg = epgMap.get(cid);
        return {
          id: `pluto-${cid}`,
          cid,
          provider: 'pluto',
          title: ch.name as string,
          number: ch.number ?? idx + 1,
          group: ch.category || 'Pluto TV',
          logoUrl: `https://images.pluto.tv/channels/${cid}/colorLogoPNG.png`,
          streamUrl: `${stitcher}/v2/stitch/hls/channel/${cid}/master.m3u8?jwt=${encodeURIComponent(token)}`,
          sourceName: 'Pluto TV',
          epgTitle: epg?.title,
          epgDescription: epg?.description,
          epgTimeRange: epg?.range,
          epgStartMs: epg?.startMs,
          epgEndMs: epg?.endMs,
          epgNextTitle: epg?.nextTitle,
        };
      });

    res.json({
      ok: true,
      statusCode: 200,
      channels,
      message: `${channels.length} Pluto TV Sender mit EPG geladen.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Verbindungsfehler';
    res.status(502).json({
      ok: false,
      statusCode: 502,
      channels: [],
      message: `Pluto TV nicht erreichbar: ${msg}`,
    });
  }
});

// 6. Custom M3U playlist URL loader (SSRF-safe: http/https only, blocks private/loopback/metadata IPs)
app.post('/api/providers/m3u/fetch', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const playlistName =
    typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim().slice(0, 80)
      : 'Eigene M3U';

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    res.status(400).json({
      ok: false,
      statusCode: 400,
      channels: [],
      message: 'Bitte eine gültige http:// oder https:// Playlist-URL eingeben.',
    });
    return;
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    res.status(400).json({
      ok: false,
      statusCode: 400,
      channels: [],
      message: 'Nur http:// und https:// Adressen sind erlaubt.',
    });
    return;
  }

  if (isBlockedHost(parsedUrl.hostname)) {
    res.status(403).json({
      ok: false,
      statusCode: 403,
      channels: [],
      message: 'Lokale oder private Netzwerk-Adressen können vom Server nicht abgerufen werden. Nutze stattdessen den Datei-Upload.',
    });
    return;
  }

  try {
    const m3uRes = await fetchWithTimeout(
      parsedUrl.toString(),
      {
        method: 'GET',
        headers: {Accept: 'audio/x-mpegurl, text/plain, */*'},
      },
      10000
    );

    if (!m3uRes.ok) {
      res.status(m3uRes.status).json({
        ok: false,
        statusCode: m3uRes.status,
        channels: [],
        message: `Playlist konnte nicht geladen werden (HTTP ${m3uRes.status}).`,
      });
      return;
    }

    const rawText = await m3uRes.text();
    const {xmltvUrl, channels} = parseM3uPlaylist(rawText, 'm3u', playlistName);

    res.json({
      ok: true,
      statusCode: m3uRes.status,
      xmltvUrl,
      channels,
      message: `${channels.length} Sender aus „${playlistName}“ geladen.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Verbindungsfehler';
    res.status(502).json({
      ok: false,
      statusCode: 502,
      channels: [],
      message: `M3U-Playlist nicht erreichbar: ${msg}`,
    });
  }
});

// 7. XMLTV EPG loader (.xml and .xml.gz) with SSRF & decompression-bomb protection
function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

function normalizeEpgName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(hd|sd|uhd|de|germany|austria|swiss)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function parseXmltvTimestamp(raw: string): number {
  const m = raw.trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-]\d{2})(\d{2}))?/);
  if (!m) return 0;
  const [, y, mo, d, h, mi, s, tzH, tzM] = m;
  const utcMs = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  if (!tzH) return utcMs;
  const sign = tzH.startsWith('-') ? -1 : 1;
  const offsetMs = sign * (Math.abs(Number(tzH)) * 60 + Number(tzM ?? '0')) * 60_000;
  return utcMs - offsetMs;
}

interface ParsedXmltvEntry {
  title: string;
  description?: string;
  startMs: number;
  endMs: number;
  range?: string;
  nextTitle?: string;
}

app.post('/api/providers/epg/xmltv', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    res.status(400).json({
      ok: false,
      statusCode: 400,
      programsByKey: {},
      message: 'Bitte eine gültige http:// oder https:// XMLTV-Adresse eingeben.',
    });
    return;
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    res.status(400).json({
      ok: false,
      statusCode: 400,
      programsByKey: {},
      message: 'Nur http:// und https:// XMLTV-Adressen sind erlaubt.',
    });
    return;
  }

  if (isBlockedHost(parsedUrl.hostname)) {
    res.status(403).json({
      ok: false,
      statusCode: 403,
      programsByKey: {},
      message: 'Lokale oder private Netzwerk-Adressen sind für den Server-Abruf gesperrt.',
    });
    return;
  }

  try {
    const epgRes = await fetchWithTimeout(
      parsedUrl.toString(),
      {
        method: 'GET',
        headers: {Accept: 'application/xml, text/xml, application/gzip, */*'},
      },
      15000
    );

    if (!epgRes.ok) {
      res.status(epgRes.status).json({
        ok: false,
        statusCode: epgRes.status,
        programsByKey: {},
        message: `XMLTV konnte nicht geladen werden (HTTP ${epgRes.status}).`,
      });
      return;
    }

    const MAX_COMPRESSED = 8 * 1024 * 1024;
    const MAX_DECOMPRESSED = 40 * 1024 * 1024;
    const ab = await epgRes.arrayBuffer();
    if (ab.byteLength > MAX_COMPRESSED) {
      res.status(413).json({
        ok: false,
        statusCode: 413,
        programsByKey: {},
        message: 'XMLTV-Datei ist zu groß (max. 8 MB komprimiert).',
      });
      return;
    }

    const buf = Buffer.from(ab);
    const isGzip =
      parsedUrl.pathname.toLowerCase().endsWith('.gz') ||
      (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b);

    const xmlText = isGzip
      ? zlib.gunzipSync(buf, {maxOutputLength: MAX_DECOMPRESSED}).toString('utf8')
      : buf.toString('utf8');

    const nowMs = Date.now();
    const windowEndMs = nowMs + 6 * 3600_000;

    // Map channel XML id -> display-name
    const displayNames = new Map<string, string>();
    const chRegex = /<channel[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/channel>/gi;
    let chMatch: RegExpExecArray | null;
    while ((chMatch = chRegex.exec(xmlText)) !== null) {
      const id = decodeXmlEntities(chMatch[1]);
      const nameMatch = chMatch[2].match(/<display-name[^>]*>([\s\S]*?)<\/display-name>/i);
      if (nameMatch?.[1]) {
        displayNames.set(id.toLowerCase(), decodeXmlEntities(nameMatch[1]));
      }
    }

    // Collect programs inside active + next 6h window
    const grouped = new Map<string, Array<{title: string; desc?: string; startMs: number; endMs: number}>>();
    const progRegex = /<programme[^>]*\bstart="([^"]+)"[^>]*\bstop="([^"]+)"[^>]*\bchannel="([^"]+)"[^>]*>([\s\S]*?)<\/programme>/gi;
    let pMatch: RegExpExecArray | null;
    while ((pMatch = progRegex.exec(xmlText)) !== null) {
      const startMs = parseXmltvTimestamp(pMatch[1]);
      const endMs = parseXmltvTimestamp(pMatch[2]);
      if (!startMs || !endMs || endMs < nowMs || startMs > windowEndMs) continue;
      const chId = decodeXmlEntities(pMatch[3]).toLowerCase();
      const body = pMatch[4];
      const titleMatch = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (!titleMatch?.[1]) continue;
      const descMatch = body.match(/<desc[^>]*>([\s\S]*?)<\/desc>/i);
      const list = grouped.get(chId) ?? [];
      list.push({
        title: decodeXmlEntities(titleMatch[1]),
        desc: descMatch?.[1] ? decodeXmlEntities(descMatch[1]).slice(0, 320) : undefined,
        startMs,
        endMs,
      });
      grouped.set(chId, list);
    }

    const programsByKey: Record<string, ParsedXmltvEntry> = {};
    let count = 0;
    for (const [chId, list] of grouped.entries()) {
      list.sort((a, b) => a.startMs - b.startMs);
      const current = list.find((p) => p.startMs <= nowMs && p.endMs >= nowMs) ?? list[0];
      if (!current) continue;
      const next = list.find((p) => p.startMs >= current.endMs);
      const entry: ParsedXmltvEntry = {
        title: current.title,
        description: current.desc,
        startMs: current.startMs,
        endMs: current.endMs,
        range: formatTimeRange(Math.floor(current.startMs / 1000), Math.floor(current.endMs / 1000)),
        nextTitle: next?.title,
      };
      programsByKey[chId] = entry;
      const normId = normalizeEpgName(chId);
      if (normId) programsByKey[`n:${normId}`] = entry;
      const disp = displayNames.get(chId);
      if (disp) {
        const normDisp = normalizeEpgName(disp);
        if (normDisp) programsByKey[`n:${normDisp}`] = entry;
      }
      count++;
    }

    res.json({
      ok: true,
      statusCode: 200,
      count,
      programsByKey,
      message: `XMLTV geladen: EPG für ${count} Sender aktualisiert.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Fehler beim XMLTV-Abruf';
    res.status(502).json({
      ok: false,
      statusCode: 502,
      programsByKey: {},
      message: `XMLTV nicht ladbar: ${msg}`,
    });
  }
});

// 8. ZDF Channels (from https://www.zdf.de/live-tv & api.zdf.de/graphql + PTMD)
// Extracts public apiToken and ZappingChannel catalog dynamically at runtime (never hardcoded).
async function fetchZdfLivePageData(): Promise<{
  apiToken: string | null;
  channels: ProviderChannel[];
}> {
  const res = await fetchWithTimeout(
    'https://www.zdf.de/live-tv',
    {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) EntenTV/1.0',
        Accept: 'text/html',
      },
    },
    REQUEST_TIMEOUT_MS
  );
  if (!res.ok) {
    throw new Error(`zdf.de/live-tv antwortete mit HTTP ${res.status}.`);
  }
  const rawHtml = await res.text();
  const html = rawHtml.replace(/\\"/g, '"');
  const tokenMatch = html.match(/"apiToken":"([^"]+)"/);
  const apiToken = tokenMatch?.[1] ?? null;

  const channelRegex =
    /"channelId":"([a-f0-9-]+)","title":"([^"]+)","teaser":\{"title":"([^"]+)","imageWithoutLogo":\{"layouts":\{[^}]*"dim384X216":"([^"]+)"/g;
  const seen = new Set<string>();
  const channels: ProviderChannel[] = [];
  let m: RegExpExecArray | null;
  while ((m = channelRegex.exec(html)) !== null) {
    const channelId = m[1];
    if (seen.has(channelId)) continue;
    seen.add(channelId);
    const shortTitle = m[3]
      .replace(/\\u0026/g, '&')
      .trim();
    const logoUrl = m[4].replace(/\\u0026/g, '&');
    channels.push({
      id: `zdfch-${channelId}`,
      cid: channelId,
      provider: 'zdfchannels',
      title: shortTitle || m[2].replace(/\\u0026/g, '&').trim(),
      number: channels.length + 1,
      group: 'ZDF Channels',
      logoUrl,
      sourceName: 'ZDF Channels',
      epgTitle: 'Virtueller 24/7-Kanal (Stream-Abruf über ZDF GraphQL/PTMD)',
    });
  }

  return {apiToken, channels};
}

async function resolveZdfChannelStream(
  apiToken: string,
  channelId: string
): Promise<{streamUrl: string | null; reason?: string}> {
  const gqlCall = async (
    operationName: string,
    query: string,
    variables: Record<string, unknown>
  ) => {
    const r = await fetchWithTimeout(
      'https://api.zdf.de/graphql',
      {
        method: 'POST',
        headers: {
          'Api-Auth': `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: 'https://www.zdf.de',
          Referer: 'https://www.zdf.de/live-tv',
        },
        body: JSON.stringify({operationName, query, variables}),
      },
      REQUEST_TIMEOUT_MS
    );
    if (!r.ok) return null;
    return (await r.json().catch(() => null)) as Record<string, unknown> | null;
  };

  const useCaseQuery = `query SortedUseCaseConfigurations($configuration: String!, $collectionId: String!, $input: RecommendationInput!) {
    sortedUseCaseConfigurations(configuration: $configuration, collectionId: $collectionId, input: $input) {
      useCases { resolver configuration isPersonalized maxClusters }
    }
  }`;

  const ucJson = await gqlCall('SortedUseCaseConfigurations', useCaseQuery, {
    configuration: 'channel-zapping',
    collectionId: '',
    input: {
      appId: 'zdf-web-9c2466fe',
      filters: {},
      pagination: {},
      user: {abGroup: '', userSegment: ''},
    },
  });

  const useCases =
    (
      (ucJson?.data as {
        sortedUseCaseConfigurations?: {
          useCases?: Array<{resolver?: string; configuration?: string}>;
        };
      } | null)?.sortedUseCaseConfigurations?.useCases
    ) ?? [];

  if (useCases.length === 0) {
    return {
      streamUrl: null,
      reason:
        'ZDF GraphQL (sortedUseCaseConfigurations) lieferte von diesem Server keine aktiven Cluster zurück (useCases: []). Die 18 ZDF Channels sind aus zdf.de/live-tv geladen, ihre Playlists erfordern jedoch eine echte ZDF-Client-Sitzung/Geo-Kontext.',
    };
  }

  const clusterQuery = `query Clusterlist($configuration: String!, $collectionId: String!, $input: RecommendationInput!) {
    clusterlist(configuration: $configuration, collectionId: $collectionId, input: $input) {
      clusters {
        clusterId
        clusterLabel
        items {
          ... on Video {
            canonical
            title
            currentMedia {
              nodes {
                ptmdTemplate
                ... on VodMedia { duration }
              }
            }
          }
        }
      }
    }
  }`;

  for (const uc of useCases) {
    if (uc.resolver !== 'clusterlist' || !uc.configuration) continue;
    const clJson = await gqlCall('Clusterlist', clusterQuery, {
      configuration: uc.configuration,
      collectionId: '',
      input: {
        appId: 'zdf-web-9c2466fe',
        filters: {},
        pagination: {first: 30},
        user: {abGroup: '', userSegment: ''},
      },
    });
    const clusters =
      (
        (clJson?.data as {
          clusterlist?: {
            clusters?: Array<{
              clusterId?: string;
              items?: Array<{
                currentMedia?: {nodes?: Array<{ptmdTemplate?: string}>};
              }>;
            }>;
          };
        } | null)?.clusterlist?.clusters
      ) ?? [];
    const match = clusters.find((c) => c.clusterId === channelId) ?? clusters[0];
    const ptmdTemplate = match?.items?.[0]?.currentMedia?.nodes?.[0]?.ptmdTemplate;
    if (!ptmdTemplate) continue;

    const ptmdUrl = `https://api.zdf.de${ptmdTemplate.replace('{playerId}', 'ngplayer_2_5')}`;
    const ptmdRes = await fetchWithTimeout(
      ptmdUrl,
      {
        method: 'GET',
        headers: {
          'Api-Auth': `Bearer ${apiToken}`,
          Accept: 'application/json',
        },
      },
      REQUEST_TIMEOUT_MS
    );
    if (!ptmdRes.ok) continue;
    const ptmd = (await ptmdRes.json().catch(() => null)) as {
      priorityList?: Array<{
        formitaeten?: Array<{
          type?: string;
          qualities?: Array<{
            audio?: {tracks?: Array<{uri?: string}>};
          }>;
        }>;
      }>;
    } | null;

    for (const pl of ptmd?.priorityList ?? []) {
      for (const f of pl.formitaeten ?? []) {
        if (f.type?.includes('m3u8')) {
          const uri = f.qualities?.[0]?.audio?.tracks?.[0]?.uri;
          if (uri?.startsWith('https://')) {
            return {streamUrl: uri};
          }
        }
      }
    }
  }

  return {
    streamUrl: null,
    reason: 'Kein passender HLS-Stream im ZDF-PTMD-Ergebnis für diesen Kanal gefunden.',
  };
}

app.get('/api/providers/zdfchannels/channels', async (_req: Request, res: Response) => {
  try {
    const {apiToken, channels} = await fetchZdfLivePageData();
    res.json({
      ok: channels.length > 0,
      statusCode: channels.length > 0 ? 200 : 502,
      tokenAvailable: Boolean(apiToken),
      channels,
      message: `${channels.length} ZDF Channels aus zdf.de/live-tv geladen.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Verbindungsfehler';
    res.status(502).json({
      ok: false,
      statusCode: 502,
      channels: [],
      message: `ZDF Channels nicht erreichbar: ${msg}`,
    });
  }
});

app.post('/api/providers/zdfchannels/watch', async (req: Request, res: Response) => {
  const channelId = typeof req.body?.channelId === 'string' ? req.body.channelId.trim() : '';
  if (!channelId || !/^[a-f0-9-]+$/i.test(channelId)) {
    res.status(400).json({
      ok: false,
      statusCode: 400,
      message: 'Ungültige ZDF-Channel-ID.',
    });
    return;
  }

  try {
    const {apiToken} = await fetchZdfLivePageData();
    if (!apiToken) {
      res.status(502).json({
        ok: false,
        statusCode: 502,
        message: 'Öffentliches ZDF-API-Token konnte nicht aus zdf.de/live-tv gelesen werden.',
      });
      return;
    }
    const result = await resolveZdfChannelStream(apiToken, channelId);
    if (!result.streamUrl) {
      res.status(502).json({
        ok: false,
        statusCode: 502,
        message: result.reason || 'ZDF Channels lieferte keine Stream-URL.',
      });
      return;
    }
    res.json({ok: true, streamUrl: result.streamUrl});
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Verbindungsfehler';
    res.status(502).json({
      ok: false,
      statusCode: 502,
      message: `ZDF-Channels-Stream-Abruf fehlgeschlagen: ${msg}`,
    });
  }
});

// 9. Xiaomi TV+ status (honest: both links in Section 10 are informational articles, not APIs)
app.get('/api/providers/xiaomi/status', (_req: Request, res: Response) => {
  res.status(501).json({
    ok: false,
    statusCode: 501,
    references: [
      'https://www.broadbandtvnews.com/2024/01/22/stingray-launches-fast-channels-in-europe-on-xiaomi-tv-with-thema/',
      'https://www.mi.com/uk/support/article/KA-124775',
    ],
    channels: [],
    message:
      'Xiaomi TV+ nicht implementiert (HTTP 501): Die beiden Links aus Abschnitt 10 sind ein Presseartikel und eine Support-Hilfeseite, keine API-Endpunkte. Wie in Abschnitt 9 vermerkt, gibt es keine öffentliche API — Kanalliste und Stream-URLs müssen per Netzwerkmitschnitt der echten Xiaomi-TV+-App ermittelt werden.',
  });
});

async function startServer() {
  if (!isProduction) {
    const {createServer} = await import('vite');
    const vite = await createServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EntenTV server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start EntenTV server:', err);
  process.exit(1);
});
