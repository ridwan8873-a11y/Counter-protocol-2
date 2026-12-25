import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { verifyFirebaseIdToken } from './src/server/firebaseTokenVerify.ts';
import {
  TURNIX_DEFAULT_TTL_SECONDS,
  TurnixUpstreamError,
  requestTurnixIceCredentials,
} from './src/server/turnixService.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Rate limiter per verified Firebase UID (max 25 requests per 60s)
const rateBucket = new Map<string, { count: number; resetAtMs: number }>();

function checkUidRateLimit(uid: string): boolean {
  const now = Date.now();
  const entry = rateBucket.get(uid);
  if (!entry || now >= entry.resetAtMs) {
    rateBucket.set(uid, { count: 1, resetAtMs: now + 60_000 });
    return true;
  }
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
}

function isAllowedApiOrigin(origin: string, reqHost: string | undefined): boolean {
  if (
    origin === 'https://localhost' ||
    origin === 'http://localhost' ||
    origin === 'capacitor://localhost' ||
    origin === 'http://localhost:3000' ||
    origin === 'https://localhost:3000'
  ) {
    return true;
  }

  try {
    const parsed = new URL(origin);
    if (reqHost && parsed.host === reqHost) {
      return true;
    }
    const appUrl = (process.env.APP_URL ?? '').trim();
    if (appUrl) {
      const appOrigin = new URL(appUrl).origin;
      if (parsed.origin === appOrigin) return true;
    }
    const extraOrigins = (process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const allowed of extraOrigins) {
      if (parsed.origin === allowed) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function sanitizeIdentifier(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > maxLen) return undefined;
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) return undefined;
  return trimmed;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));

  // Explicit origin-allowlisted CORS for Web + Capacitor Android APK origins
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    const reqHost = req.headers['x-forwarded-host']
      ? String(req.headers['x-forwarded-host'])
      : req.headers.host;

    if (origin) {
      if (!isAllowedApiOrigin(origin, reqHost)) {
        res.status(403).json({
          error: 'ORIGIN_NOT_ALLOWED',
          message: 'Origin tidak diizinkan mengakses endpoint API ini.',
        });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '86400');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const tokenConfigured = Boolean((process.env.TURNIX_API_TOKEN ?? '').trim());
    res.json({
      ok: true,
      service: 'counter-protocol-2-turn-broker',
      turnixConfigured: tokenConfigured,
      ttlSeconds: TURNIX_DEFAULT_TTL_SECONDS,
    });
  });

  app.post('/api/turn-credentials', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization ?? '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match || !match[1]) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Login Google (Firebase ID Token) diperlukan untuk mengambil ICE credentials.',
      });
      return;
    }

    let verifiedUid = '';
    try {
      const user = await verifyFirebaseIdToken(match[1].trim());
      verifiedUid = user.uid;
    } catch (err) {
      res.status(401).json({
        error: 'INVALID_FIREBASE_TOKEN',
        message: err instanceof Error ? err.message : 'Token autentikasi Firebase tidak valid.',
      });
      return;
    }

    if (!checkUidRateLimit(verifiedUid)) {
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: 'Terlalu banyak permintaan kredensial TURN. Coba lagi dalam 1 menit.',
      });
      return;
    }

    const turnixToken = (process.env.TURNIX_API_TOKEN ?? '').trim();
    if (!turnixToken) {
      res.status(503).json({
        error: 'TURNIX_API_TOKEN_NOT_CONFIGURED',
        message: 'Environment variable TURNIX_API_TOKEN belum diset di server backend.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const room = sanitizeIdentifier(body.room, 64);
    const receiverUid = sanitizeIdentifier(body.receiverUid, 128);
    const forwardedFor = req.headers['x-forwarded-for'];
    const clientIp =
      typeof forwardedFor === 'string'
        ? forwardedFor
        : Array.isArray(forwardedFor)
          ? forwardedFor[0]
          : req.ip;

    try {
      const creds = await requestTurnixIceCredentials({
        token: turnixToken,
        ttlSeconds: TURNIX_DEFAULT_TTL_SECONDS,
        room,
        initiatorClient: verifiedUid,
        receiverClient: receiverUid,
        clientIp,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(creds);
    } catch (err) {
      if (err instanceof TurnixUpstreamError) {
        res.status(err.statusCode).json({
          error: err.code,
          message: err.message,
        });
        return;
      }
      res.status(502).json({
        error: 'TURNIX_INTERNAL_ERROR',
        message: 'Terjadi kesalahan saat meminta ICE credentials dari Turnix.io.',
      });
    }
  });

  // HTTPS OAuth bridge for Android Capacitor APK (avoids WebView disallowed_useragent & invalid localhost redirect)
  app.get('/apk-auth', (_req: Request, res: Response) => {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    let publicFirebaseCfg: Record<string, string> = {};
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<string, string>;
      publicFirebaseCfg = {
        apiKey: String(parsed.apiKey ?? ''),
        authDomain: String(parsed.authDomain ?? ''),
        projectId: String(parsed.projectId ?? ''),
        appId: String(parsed.appId ?? ''),
      };
    } catch {
      res.status(500).send('Konfigurasi Firebase tidak ditemukan di server.');
      return;
    }

    const safeCfgJson = JSON.stringify(publicFirebaseCfg).replace(/</g, '\\u003c');
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Login Google — Counter Protocol 2 APK</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0B0E14; color: #F1F5F9; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 20px; }
    .card { max-width: 440px; width: 100%; background: #121722; border: 1px solid rgba(245,183,0,0.45); padding: 24px; box-sizing: border-box; }
    h1 { margin: 0 0 8px; font-size: 20px; color: #F5B700; text-transform: uppercase; letter-spacing: 0.04em; }
    p { margin: 0 0 16px; font-size: 13px; color: #CBD5E1; line-height: 1.5; }
    button, a.btn { display: inline-block; width: 100%; box-sizing: border-box; text-align: center; text-decoration: none; border: 0; padding: 13px 16px; background: #F5B700; color: #0B0E14; font-weight: 800; font-size: 15px; text-transform: uppercase; cursor: pointer; }
    button:disabled { opacity: 0.6; }
    .status { margin-top: 14px; font-size: 12px; color: #94A3B8; word-break: break-word; }
    .error { color: #FDA4AF; background: rgba(136,19,55,0.35); border: 1px solid rgba(244,63,94,0.5); padding: 10px; margin-top: 12px; font-size: 12px; display: none; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Counter Protocol 2</h1>
    <p>Login akun Google melalui browser untuk masuk ke Multiplayer APK Android Anda.</p>
    <button id="loginBtn" type="button">Masuk dengan Google</button>
    <a id="returnBtn" class="btn hidden" href="#">Kembali ke Game</a>
    <div id="status" class="status">Siap login.</div>
    <div id="errBox" class="error"></div>
  </div>
  <script type="module">
    import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
    import {
      getAuth,
      GoogleAuthProvider,
      signInWithPopup,
      signInWithRedirect,
      getRedirectResult
    } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';

    const cfg = ${safeCfgJson};
    const app = initializeApp(cfg);
    const auth = getAuth(app);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    const params = new URLSearchParams(window.location.search);
    const nonceParam = params.get('nonce') || '';
    if (nonceParam) {
      try { sessionStorage.setItem('cp2_apk_nonce', nonceParam); } catch {}
    }
    const getNonce = () => {
      try { return nonceParam || sessionStorage.getItem('cp2_apk_nonce') || ''; } catch { return nonceParam; }
    };

    const loginBtn = document.getElementById('loginBtn');
    const returnBtn = document.getElementById('returnBtn');
    const statusEl = document.getElementById('status');
    const errBox = document.getElementById('errBox');

    function showError(msg) {
      errBox.style.display = 'block';
      errBox.textContent = msg;
      statusEl.textContent = 'Login belum selesai.';
      loginBtn.disabled = false;
    }

    function redirectBackToApk(result) {
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const idToken = cred && cred.idToken ? cred.idToken : '';
      const accessToken = cred && cred.accessToken ? cred.accessToken : '';
      if (!idToken && !accessToken) {
        showError('Token Google tidak diterima dari Firebase. Coba login ulang.');
        return;
      }
      const hash = new URLSearchParams({
        id_token: idToken,
        access_token: accessToken,
        nonce: getNonce()
      }).toString();
      const deepLink = 'com.rafkastudios.counterprotocol2://auth#' + hash;
      statusEl.textContent = 'Berhasil! Mengembalikan ke aplikasi Counter Protocol 2...';
      returnBtn.href = deepLink;
      returnBtn.classList.remove('hidden');
      window.location.replace(deepLink);
    }

    getRedirectResult(auth)
      .then((res) => {
        if (res && res.user) redirectBackToApk(res);
      })
      .catch((err) => {
        showError(err && err.message ? err.message : 'Gagal memproses redirect Google.');
      });

    loginBtn.addEventListener('click', async () => {
      errBox.style.display = 'none';
      loginBtn.disabled = true;
      statusEl.textContent = 'Membuka halaman login Google...';
      try {
        const res = await signInWithPopup(auth, provider);
        redirectBackToApk(res);
      } catch (err) {
        const code = err && err.code ? err.code : '';
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          statusEl.textContent = 'Mengalihkan ke login Google...';
          await signInWithRedirect(auth, provider);
          return;
        }
        if (code === 'auth/unauthorized-domain') {
          showError(
            'Domain "' + window.location.hostname + '" belum ditambahkan ke Firebase Console -> Authentication -> Settings -> Authorized domains (project: ' + cfg.projectId + ').'
          );
          return;
        }
        showError(err && err.message ? err.message : 'Gagal login Google.');
      }
    });
  </script>
</body>
</html>`);
  });

  if (!IS_PROD) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build dist/index.html belum tersedia. Jalankan npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Counter Protocol 2 server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
