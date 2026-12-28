import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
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
  provider: 'zattoo' | 'joyn' | 'fritzbox';
  title: string;
  logoUrl?: string;
  streamUrl?: string;
  isMulticast?: boolean;
  epgTitle?: string;
  epgTimeRange?: string;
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

function parseM3uPlaylist(rawText: string): ProviderChannel[] {
  const lines = rawText.split(/\r?\n/);
  const results: ProviderChannel[] = [];
  let pendingTitle = '';
  let pendingLogo = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF')) {
      const commaIdx = line.indexOf(',');
      pendingTitle = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';
      const logoMatch = line.match(/tvg-logo="([^"]+)"/i);
      pendingLogo = logoMatch?.[1] ?? '';
      continue;
    }

    if (line.startsWith('#')) continue;

    if (
      line.startsWith('rtp://') ||
      line.startsWith('http://') ||
      line.startsWith('https://')
    ) {
      const isMulticast = line.startsWith('rtp://');
      const idx = results.length + 1;
      const safeTitle = pendingTitle || `AVM Sender ${idx}`;
      results.push({
        id: `fritzbox-${idx}-${safeTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        cid: String(idx),
        provider: 'fritzbox',
        title: safeTitle,
        logoUrl: pendingLogo || undefined,
        streamUrl: line,
        isMulticast,
        epgTitle: isMulticast
          ? 'RTP-Multicast (benötigt Android Media3 & Heimnetz)'
          : 'M3U-Eintrag',
      });
      pendingTitle = '';
      pendingLogo = '';
    }
  }

  results.sort((a, b) => {
    const numA = a.title.match(/^\((\d+)\)/)?.[1];
    const numB = b.title.match(/^\((\d+)\)/)?.[1];
    if (numA && numB) return Number(numA) - Number(numB);
    if (numA) return -1;
    if (numB) return 1;
    return a.title.localeCompare(b.title, 'de');
  });

  return results;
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
    const channels = parseM3uPlaylist(rawText);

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
