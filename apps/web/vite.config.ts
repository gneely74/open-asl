import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, statSync, cpSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scenariosLocalAliases } from '../../packages/content/scenariosLocal.mjs';

// The dev server fronts the Firebase emulators on its own origin, so the app works the same
// on localhost and behind an HTTPS reverse proxy without exposing emulator ports.
const emulator = (port: number, rewrite?: (p: string) => string) => ({
  target: `http://127.0.0.1:${port}`,
  changeOrigin: true,
  ws: true,
  ...(rewrite ? { rewrite } : {}),
});

// Local-only assets (scenario card photographs, audio overrides; see README) live in
// assets-local/ at the repo root, which is not in git. In development these directories of it
// are served at the same paths the app uses in production, ahead of the committed art in art/.
// Nothing else in assets-local/ (the rulebook, the video kit) is reachable.
const LOCAL_ASSETS = fileURLToPath(new URL('../../assets-local', import.meta.url));
const LOCAL_DIRS = ['scenarios', 'audio', 'boards', 'counters', 'markers'];
const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.webm': 'audio/webm',
};
const localAssets = (): Plugin => {
  const mw = (req: { url?: string }, res: { setHeader(k: string, v: string): void }, next: () => void) => {
    const url = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
    const file = normalize(join(LOCAL_ASSETS, url));
    const inside = LOCAL_DIRS.some((d) => file.startsWith(join(LOCAL_ASSETS, d) + sep));
    if (!inside || !existsSync(file) || !statSync(file).isFile()) return next();
    res.setHeader('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
    createReadStream(file).pipe(res as unknown as NodeJS.WritableStream);
  };
  return {
    name: 'local-assets',
    configureServer(server) { server.middlewares.use(mw); },
    configurePreviewServer(server) { server.middlewares.use(mw); },
  };
};

// Static pages shipped in art/ (e.g. art/sheets/ge/index.html): Firebase Hosting serves a folder's
// index.html for /sheets/ge and /sheets/ge/; the dev server would hand those to the app's router.
const ART = fileURLToPath(new URL('./art', import.meta.url));
const artPages = (): Plugin => {
  const mw = (req: { url?: string }, res: { statusCode: number; setHeader(k: string, v: string): void; end(): void }, next: () => void) => {
    const url = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
    if (extname(url)) return next();
    const file = normalize(join(ART, url, 'index.html'));
    if (!file.startsWith(ART + sep) || !existsSync(file)) return next();
    if (!url.endsWith('/')) {
      // As Firebase does: the trailing slash keeps the page's relative links right.
      res.statusCode = 301;
      res.setHeader('Location', url + '/');
      return res.end();
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    createReadStream(file).pipe(res as unknown as NodeJS.WritableStream);
  };
  return {
    name: 'art-pages',
    configureServer(server) { server.middlewares.use(mw); },
    configurePreviewServer(server) { server.middlewares.use(mw); },
  };
};

// Which computer opponent this build ships, if any: the commit, plus a hash of any uncommitted change
// to its source. Recorded on the computer's moves.
function botVersion(): string {
  try {
    const cwd = join(fileURLToPath(new URL('../../packages', import.meta.url)), 'ai');
    const git = (c: string) => execSync(`git ${c}`, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
    const commit = git('rev-parse --short HEAD').trim();
    const diff = git('diff HEAD -- src') + git('ls-files --others --exclude-standard -- src');
    return diff ? `${commit}+${createHash('sha1').update(diff).digest('hex').slice(0, 7)}` : commit;
  } catch {
    return 'unknown';
  }
}

// The commit this build was made from, marked when tracked code differs from it: the code a game was played with.
function appVersion(): string {
  try {
    const cwd = fileURLToPath(new URL('../..', import.meta.url));
    const commit = execSync('git rev-parse --short HEAD', { cwd, encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain --untracked-files=no -- apps packages', { cwd, encoding: 'utf8' }).trim();
    return dirty ? `${commit}+dirty` : commit;
  } catch {
    return 'unknown';
  }
}

// Dev-server settings from apps/web/.env*.local (see .env.example).
const DEV_ENV = loadEnv('development', fileURLToPath(new URL('.', import.meta.url)), 'VITE_DEV_');
const DEV_HOST = process.env['VITE_DEV_HOST'] || DEV_ENV['VITE_DEV_HOST'] || '127.0.0.1';
const ALLOWED_HOST_LIST = ['localhost', ...(DEV_ENV['VITE_DEV_ALLOWED_HOSTS'] ?? '').split(',').map((h) => h.trim()).filter(Boolean)];
const ALLOWED_HOSTS: true | string[] = ALLOWED_HOST_LIST.some((h) => /^\d+\.\d+\.\d+\.\d+$/.test(h)) ? true : ALLOWED_HOST_LIST;
const EMULATOR_PROXY = {
  // Auth emulator
  '/identitytoolkit.googleapis.com': emulator(9099),
  '/securetoken.googleapis.com': emulator(9099),
  '/emulator/': emulator(9099),
  // Firestore emulator (WebChannel + REST)
  '/google.firestore.v1.Firestore': emulator(8080),
  '/v1/projects': emulator(8080),
  // Functions emulator, addressed as a custom domain
  '/__fn': emulator(5001, (p) => p.replace(/^\/__fn/, '')),
  // Storage emulator
  '/v0/b': emulator(9199),
  // Realtime Database emulator (websocket and long-polling transports; the client sends ?ns=).
  // The Host header is kept: the emulator echoes it in its handshake and the SDK reconnects to
  // whatever host it is told, so rewriting it would send later connections straight to 9000.
  '/.ws': { ...emulator(9000), changeOrigin: false },
  '/.lp': { ...emulator(9000), changeOrigin: false },
};

/**
 * Local Antigravity (`agy`) CLI bridge for the computer opponent:
 *   GET  /__ai/health -> { ok, backend, bin, model }
 *   POST /__ai/move   -> runs `agy --print --output-format json --json-schema ...` on the host
 *                        using the host's signed-in Google One AI Ultra monthly plan (zero API credits).
 */
const antigravityAiBridge = (): Plugin => {
  const localAgy = join(process.env['HOME'] || '', '.local/bin/agy');
  const AGY_BIN = process.env['AGY_BIN'] || (existsSync(localAgy) ? localAgy : 'agy');
  const AGY_MODEL = process.env['AGY_MODEL'] || 'flash';
  const MOVE_SCHEMA = JSON.stringify({
    type: 'object',
    properties: {
      actionIndex: { type: 'integer' },
      reasoning: { type: 'string' },
    },
    required: ['actionIndex', 'reasoning'],
  });

  const extractMove = (raw: string): { actionIndex: number; reasoning: string } | null => {
    const tryParse = (s: string): unknown => {
      try { return JSON.parse(s); } catch { return null; }
    };
    const obj = tryParse(raw.trim());
    if (obj && typeof obj === 'object') {
      const rec = obj as Record<string, unknown>;
      if (typeof rec['actionIndex'] === 'number') {
        return { actionIndex: rec['actionIndex'], reasoning: String(rec['reasoning'] ?? '') };
      }
      for (const k of ['result', 'response', 'text', 'output', 'content']) {
        if (typeof rec[k] === 'string') {
          const inner = extractMove(rec[k] as string);
          if (inner) return inner;
        }
      }
    }
    const m = /\{[\s\S]*"actionIndex"\s*:\s*(\d+)[\s\S]*\}/.exec(raw);
    if (m) {
      const inner = tryParse(m[0]) as Record<string, unknown> | null;
      if (inner && typeof inner['actionIndex'] === 'number') {
        return { actionIndex: inner['actionIndex'], reasoning: String(inner['reasoning'] ?? '') };
      }
      return { actionIndex: Number(m[1]), reasoning: '' };
    }
    return null;
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mw = (req: any, res: any, next: () => void) => {
    const url = (req.url ?? '').split('?')[0] ?? '';
    if (url === '/__ai/health' && req.method === 'GET') {
      let available = false;
      try { execFileSync(AGY_BIN, ['--version'], { stdio: 'ignore', timeout: 3000 }); available = true; } catch { /* not installed */ }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: available, backend: 'agy', bin: AGY_BIN, model: AGY_MODEL }));
      return;
    }
    if (url !== '/__ai/move' || req.method !== 'POST') return next();

    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const send = (code: number, body: Record<string, unknown>) => {
        res.statusCode = code;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
      };
      let payload: { prompt?: string; actionCount?: number; model?: string };
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400, { ok: false, error: 'Invalid JSON' }); }
      if (!payload.prompt || typeof payload.actionCount !== 'number') return send(400, { ok: false, error: 'Missing prompt or actionCount' });

      const t0 = Date.now();
      const child = spawn(
        AGY_BIN,
        [
          '--print',
          '--output-format', 'json',
          '--json-schema', MOVE_SCHEMA,
          '--disable-slash-commands',
          '--effort', 'low',
          '--model', payload.model || AGY_MODEL,
          payload.prompt,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );

      let stdout = '';
      let stderr = '';
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        child.kill('SIGTERM');
        send(200, { ok: false, error: 'Antigravity timed out' });
      }, 25_000);

      child.stdout.on('data', (d: Buffer) => { stdout += d.toString('utf8'); });
      child.stderr.on('data', (d: Buffer) => { stderr += d.toString('utf8'); });
      child.on('error', (err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        send(200, { ok: false, error: err.message });
      });
      child.on('close', (code) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        const parsed = extractMove(stdout);
        if (parsed && parsed.actionIndex >= 0 && parsed.actionIndex < payload.actionCount!) {
          send(200, { ok: true, actionIndex: parsed.actionIndex, reasoning: parsed.reasoning, source: 'agy', ms: Date.now() - t0 });
        } else {
          send(200, { ok: false, error: `agy exit ${code}: ${(stderr || stdout).slice(0, 200)}` });
        }
      });
    });
  };

  return {
    name: 'antigravity-ai-bridge',
    configureServer(server) { server.middlewares.use(mw); },
    configurePreviewServer(server) { server.middlewares.use(mw); },
  };
};

export default defineConfig({
  define: { __BOT_VERSION__: JSON.stringify(botVersion()), __APP_VERSION__: JSON.stringify(appVersion()) },
  resolve: {
    alias: scenariosLocalAliases(),
  },
  plugins: [react(), localAssets(), artPages(), antigravityAiBridge(), {
    name: 'recording-runtimes',
    configResolved(config) {
      if (config.command === 'build') execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/runtime/check.mjs', import.meta.url)), '--artifacts-only'], { cwd: fileURLToPath(new URL('../..', import.meta.url)), stdio: 'inherit' });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const id = /^\/runtimes\/([a-f0-9]{64})\.mjs$/.exec((req.url ?? '').split('?')[0] ?? '')?.[1];
        if (!id) return next();
        const file = fileURLToPath(new URL(`../../runtime-archive/${id}.mjs`, import.meta.url));
        if (!existsSync(file)) { res.statusCode = 404; res.end(); return; }
        res.setHeader('Content-Type', 'text/javascript');
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      const out = fileURLToPath(new URL('./dist/runtimes', import.meta.url));
      mkdirSync(out, { recursive: true });
      cpSync(fileURLToPath(new URL('../../runtime-archive', import.meta.url)), out, { recursive: true });
    },
  }],
  // VASL-derived boards, counters and markers (LGPL-2.1, see NOTICE.md). Copied into dist/ by the build.
  publicDir: 'art',
  server: {
    port: 5173,
    host: DEV_HOST,
    // Extra host names the dev server answers to, e.g. behind a reverse proxy: VITE_DEV_ALLOWED_HOSTS=.example.net,dev.example.org
    allowedHosts: ALLOWED_HOSTS,
    proxy: EMULATOR_PROXY,
  },
  preview: {
    port: 5173,
    strictPort: true,
    host: DEV_HOST,
    allowedHosts: ALLOWED_HOSTS,
    proxy: EMULATOR_PROXY,
  },
  build: { target: 'es2022' },
  // Module workers (created with `type: 'module'`) may split: the bot's worker fetches one scenario's LOS table, not all.
  worker: { format: 'es' },
});
