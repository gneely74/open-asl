import { t } from '../i18n';

/** A locked game is a safe point to replace stale website code and reopen the saved position. */
const KEY = 'openasl.gameRecoveryReload';
const UPDATE_PARAM = '__asl_update';

export interface GameRecoveryEnv {
  currentEntry: string | null;
  latestEntry(): Promise<string | null>;
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined;
  /** A URL guard survives navigation even when sessionStorage is unavailable. Undefined means unsupported. */
  attemptedEntry?: string | null;
  reload(latestEntry: string): void;
  active(): boolean;
}

/** One automatic refresh per target build, guarded across navigation by storage or the URL. */
export async function recoverGameBuild(env: GameRecoveryEnv, rulesUpdated = false): Promise<boolean> {
  try {
    const latest = await env.latestEntry();
    if (!env.active() || !latest || !env.currentEntry) return false;
    if (!rulesUpdated && latest === env.currentEntry) return false;
    if (env.attemptedEntry === latest) return false;
    let saved = false;
    try {
      if (env.storage?.getItem(KEY) === latest) return false;
      if (env.storage) { env.storage.setItem(KEY, latest); saved = true; }
    } catch { /* The URL guard also works with blocked storage. */ }
    if (!saved && env.attemptedEntry === undefined) return false;
    env.reload(latest);
    return true;
  } catch {
    // A network failure is not evidence of an old build. Leave manual recovery available.
    return false;
  }
}

/** Keep the match route, query and fragment; a new URL bypasses the old document's browser cache. */
export function gameUpdateUrl(href: string, latestEntry: string): string {
  const url = new URL(href);
  url.searchParams.set(UPDATE_PARAM, latestEntry);
  return url.href;
}

/** Stay on the loading screen while navigation starts; never turn successful recovery into a load error. */
export async function loadGameUpdate(refresh = () => refreshStaleGame(true)): Promise<never> {
  if (await refresh()) return new Promise<never>(() => {});
  throw new Error(t('diagnostics.gameRecovery.updateFailed'));
}

let navigating = false;

/** Compare hashed entry scripts: successive deployments can share the same Git version label. */
export function refreshStaleGame(rulesUpdated = false, active = () => true): Promise<boolean> {
  if (navigating) return Promise.resolve(true);
  let storage: Storage | undefined;
  try { storage = window.sessionStorage; } catch { /* The URL supplies the reload guard. */ }
  return recoverGameBuild({
    currentEntry: document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src ?? null,
    latestEntry: async () => {
      const response = await fetch(`/index.html?game-update=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) return null;
      const html = new DOMParser().parseFromString(await response.text(), 'text/html');
      const src = html.querySelector('script[type="module"][src]')?.getAttribute('src');
      return src ? new URL(src, window.location.origin).href : null;
    },
    storage,
    attemptedEntry: new URL(window.location.href).searchParams.get(UPDATE_PARAM),
    reload: (latest) => {
      if (navigating) return;
      window.location.replace(gameUpdateUrl(window.location.href, latest));
      navigating = true;
    },
    active,
  }, rulesUpdated).then((refreshed) => refreshed || navigating);
}
